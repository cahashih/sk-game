import { RHYTHM_PERFECT_MULT } from '../config/balance';
import { START } from '../config/raceRules';
import type {
  LaneId,
  RaceInitParams,
  RaceInputState,
  RacePhase,
  RaceSimEvent,
  RaceSimulationState,
  RaceSkaterState,
  TrackGeometry,
} from '../types/domain';
import {
  AUTO_START_DELAY_SEC,
  computeHoldDurationSec,
  evaluateStartAction,
  getPreGunPhaseDurationSec,
  resolveFalseStartConsequence,
  stepSeededRng,
} from './isuRules';
import {
  computeEffectiveModifiers,
  EffectiveAthleteModifiers,
  PASSIVE_RHYTHM_MULT,
} from './physics';
import {
  roundToCentisecond,
  type InternalRaceSimulationState,
  type RaceStep,
  type SkaterRuntimeMeta,
} from './raceRuntime';
import { createInitialSkaterRuntime } from './raceSetup';
import { normalizePower, readControl } from './powerControl';
import { getLaneLateralOffsetM, normalizeS } from './trackGeometry';

function resetSkatersForFalseStart(
  skaters: RaceSkaterState[],
  runtime: Record<string, SkaterRuntimeMeta>,
  geometry: TrackGeometry,
  distanceId: RaceInitParams['distanceId']
): { skaters: RaceSkaterState[]; runtime: Record<string, SkaterRuntimeMeta> } {
  const nextRuntime: Record<string, SkaterRuntimeMeta> = {};
  const nextSkaters = skaters.map((s) => {
    const rt = runtime[s.id];
    const startLane =
      distanceId === 'mass_start' || distanceId === 'team_pursuit'
        ? 'inner'
        : s.armband === 'white'
          ? 'inner'
          : 'outer';
    const freshRt = createInitialSkaterRuntime(
      geometry,
      distanceId,
      rt.startS,
      rt.canonicalTotalS,
      startLane,
      rt.initialZoneOverride,
      rt.finishLineS
    );
    freshRt.targetLaneBaseM = rt.targetLaneBaseM;
    freshRt.obstructionWarnings = rt.obstructionWarnings;
    nextRuntime[s.id] = freshRt;
    return {
      ...s,
      lane: startLane as LaneId,
      distanceM: 0,
      lapProgress: normalizeS(rt.startS, geometry.lapLengthM) / geometry.lapLengthM,
      currentLap: 1,
      sAlongOval: normalizeS(rt.startS, geometry.lapLengthM),
      lateralOffsetM:
        distanceId === 'mass_start'
          ? rt.targetLaneBaseM
          : getLaneLateralOffsetM(geometry, startLane),
      speedMs: 0,
      cadenceRpm: 0,
      lactatePct: 0,
      heartRateBpm: 72,
      inDraft: false,
      isBonked: false,
      stumbleTimerSec: 0,
      splitsSec: [],
      finishTimeSec: null,
    };
  });

  return { skaters: nextSkaters, runtime: nextRuntime };
}

export function advanceCountdown(
  state: InternalRaceSimulationState,
  player: RaceSkaterState,
  events: RaceSimEvent[],
  dtSec: number,
  input: RaceInputState
): RaceSimulationState | null {
  const meta = state._internal;
  // 1. Pre-Gun Phases: countdown -> marks -> ready -> hold -> running
  if (
    state.phase === 'countdown' ||
    state.phase === 'marks' ||
    state.phase === 'ready' ||
    state.phase === 'hold'
  ) {
    let workingState = state;
    if (
      input.pushTriggered &&
      (state.phase === 'marks' || state.phase === 'ready' || state.phase === 'hold')
    ) {
      const fsRes = resolveFalseStartConsequence(player.falseStarts, player.warnings);
      const isLiveOnline = Boolean(state.hasLiveHumanPeer);
      events.push({
        type: 'false_start',
        skaterId: player.id,
        timeSec: 0,
        detail: fsRes.isDq ? 'dq' : isLiveOnline ? 'live_warning' : 'warning',
      });

      if (fsRes.isDq) {
        events.push({
          type: 'dq',
          skaterId: player.id,
          timeSec: 0,
          detail: 'race.dqFalseStart',
        });
        const nextSkaters = state.skaters.map((s) =>
          s.isPlayer
            ? {
                ...s,
                falseStarts: fsRes.falseStarts,
                warnings: fsRes.warnings,
                disqualReason: fsRes.disqualReason,
              }
            : s
        );
        return {
          ...state,
          phase: 'dq' as const,
          skaters: nextSkaters,
          events,
        };
      }

      if (isLiveOnline) {
        // Keep shared online race clock running; penalize local skater's launch instead of resetting track
        const nextRuntime = { ...meta.skaterRuntime };
        const prevRt = nextRuntime[player.id];
        if (prevRt) {
          nextRuntime[player.id] = {
            ...prevRt,
            liveFalseStartLockSec: 0.35,
          };
        }
        const nextSkaters = state.skaters.map((s) =>
          s.isPlayer ? { ...s, falseStarts: fsRes.falseStarts, warnings: fsRes.warnings } : s
        );
        workingState = {
          ...state,
          skaters: nextSkaters,
          events,
          _internal: {
            ...meta,
            skaterRuntime: nextRuntime,
          },
        } as InternalRaceSimulationState;
      } else {
        // 1st false start warning: reset to marks with fresh hold duration
        const rngStep = stepSeededRng(meta.rngState);
        const nextHold = computeHoldDurationSec(() => rngStep.value);
        const reset = resetSkatersForFalseStart(
          state.skaters.map((s) =>
            s.isPlayer ? { ...s, falseStarts: fsRes.falseStarts, warnings: fsRes.warnings } : s
          ),
          meta.skaterRuntime,
          state.geometry,
          state.distanceId
        );
        events.push({ type: 'marks', skaterId: 'race', timeSec: 0 });
        return {
          ...state,
          phase: 'marks',
          control: undefined,
          raceClockSec: 0,
          holdElapsedSec: 0,
          holdTargetSec: nextHold,
          timeScale: 1,
          tacticalReason: 'normal',
          skaters: reset.skaters,
          events,
          _internal: {
            ...meta,
            rngState: rngStep.nextState,
            exactClockSec: 0,
            skaterRuntime: reset.runtime,
          },
        } as InternalRaceSimulationState;
      }
    }

    const activeMeta = workingState._internal;
    const activePlayer = workingState.skaters.find((s) => s.isPlayer) ?? player;
    const nextElapsed = workingState.holdElapsedSec + dtSec;
    if (workingState.phase === 'hold') {
      if (nextElapsed >= workingState.holdTargetSec) {
        const overshoot = roundToCentisecond(Math.max(0, nextElapsed - workingState.holdTargetSec));
        events.push({ type: 'gun', skaterId: 'race', timeSec: 0 });
        return {
          ...workingState,
          phase: 'running',
          control:
            input.powerPct === undefined
              ? undefined
              : readControl(
                  workingState.geometry,
                  activePlayer,
                  activeMeta.skaterRuntime[activePlayer.id],
                  overshoot,
                  0,
                  normalizePower(input.powerPct)
                ),
          holdElapsedSec: workingState.holdTargetSec,
          raceClockSec: overshoot,
          events,
          _internal: {
            ...activeMeta,
            exactClockSec: overshoot,
          },
        } as InternalRaceSimulationState;
      }
      return {
        ...workingState,
        holdElapsedSec: nextElapsed,
        events,
      };
    }

    const dur = getPreGunPhaseDurationSec(workingState.phase);
    if (nextElapsed >= dur) {
      let nextPhase: RacePhase = 'marks';
      if (workingState.phase === 'countdown') {
        nextPhase = 'marks';
        events.push({ type: 'marks', skaterId: 'race', timeSec: 0 });
      } else if (workingState.phase === 'marks') {
        nextPhase = 'ready';
        events.push({ type: 'ready', skaterId: 'race', timeSec: 0 });
      } else if (workingState.phase === 'ready') {
        nextPhase = 'hold';
      }
      return {
        ...workingState,
        phase: nextPhase,
        holdElapsedSec: 0,
        events,
      };
    }

    return {
      ...workingState,
      holdElapsedSec: nextElapsed,
      events,
    };
  }

  return null;
}
export function launchSkaters(
  step: RaceStep,
  dtSec: number,
  playerModifiers: EffectiveAthleteModifiers
) {
  const { state, skaters, playerIdx, input, exactClockSec, runtime, events } = step;
  const player = state.skaters[playerIdx];
  const meta = state._internal;
  const rngState = meta.rngState;
  let lastReactionSec = state.lastReactionSec;
  const playerRt = runtime[player.id];
  let justLaunchedThisStep = false;

  // Check post-gun reaction (including < 0.100s false start check)
  // Reaction timestamp includes the current step duration dtSec when push is pressed during this step.
  const isLiveOnline = Boolean(state.hasLiveHumanPeer);
  if (!playerRt.hasLaunched) {
    const lockSec = playerRt.liveFalseStartLockSec ?? 0;
    const reactionClockSec = exactClockSec + dtSec;
    if (lockSec > 0) {
      if (input.pushTriggered && reactionClockSec < lockSec) {
        const fsRes = resolveFalseStartConsequence(
          skaters[playerIdx].falseStarts,
          skaters[playerIdx].warnings
        );
        events.push({
          type: 'false_start',
          skaterId: player.id,
          timeSec: roundToCentisecond(reactionClockSec),
          detail: 'dq',
        });
        events.push({
          type: 'dq',
          skaterId: player.id,
          timeSec: roundToCentisecond(reactionClockSec),
          detail: 'race.dqFalseStart',
        });
        skaters[playerIdx] = {
          ...skaters[playerIdx],
          falseStarts: fsRes.falseStarts,
          warnings: fsRes.warnings,
          disqualReason: fsRes.disqualReason ?? 'race.dqFalseStart',
        };
        return {
          ...state,
          phase: 'dq' as const,
          lastReactionSec: roundToCentisecond(reactionClockSec),
          skaters,
          events,
        };
      }
      if (input.pushTriggered) {
        const startEval = evaluateStartAction(
          'running',
          reactionClockSec,
          playerModifiers.startWindowBonusSec,
          playerModifiers.effectiveStats.composure
        );
        const launchQuality = Math.min(startEval.launchQuality, 0.72);
        playerRt.liveFalseStartLockSec = 0;
        playerRt.hasLaunched = true;
        playerRt.launchQuality = launchQuality;
        if (input.powerPct !== undefined) playerRt.launchTaps = 1;
        lastReactionSec = roundToCentisecond(startEval.reactionSec ?? reactionClockSec);
        const catMult = state.category === 'women' ? START.womenMultiplier : 1.0;
        skaters[playerIdx].speedMs =
          (START.speed + playerModifiers.statBonuses.explosiveStart * START.explosive) *
          launchQuality *
          catMult;
        playerRt.lastPushClockSec = reactionClockSec;
        playerRt.lastPushImpulseMult = RHYTHM_PERFECT_MULT;
        playerRt.lastPushImpulseTimerSec = START.impulseSec;
        justLaunchedThisStep = true;
      } else if (reactionClockSec >= Math.max(lockSec, AUTO_START_DELAY_SEC)) {
        const launchQuality = Math.min(START.autoQuality, 0.72);
        playerRt.liveFalseStartLockSec = 0;
        playerRt.hasLaunched = true;
        playerRt.launchQuality = launchQuality;
        lastReactionSec = roundToCentisecond(reactionClockSec);
        const catMult = state.category === 'women' ? START.womenMultiplier : 1.0;
        skaters[playerIdx].speedMs =
          (START.speed + playerModifiers.statBonuses.explosiveStart * START.explosive) *
          launchQuality *
          catMult;
        playerRt.lastPushClockSec = reactionClockSec;
        playerRt.lastPushImpulseMult = PASSIVE_RHYTHM_MULT;
        playerRt.lastPushImpulseTimerSec = START.autoImpulseSec;
      }
    } else if (input.pushTriggered) {
      const startEval = evaluateStartAction(
        'running',
        reactionClockSec,
        playerModifiers.startWindowBonusSec,
        playerModifiers.effectiveStats.composure
      );
      if (startEval.isFalseStart) {
        const fsRes = resolveFalseStartConsequence(
          skaters[playerIdx].falseStarts,
          skaters[playerIdx].warnings
        );
        events.push({
          type: 'false_start',
          skaterId: player.id,
          timeSec: roundToCentisecond(reactionClockSec),
          detail: fsRes.isDq ? 'dq' : isLiveOnline ? 'live_warning' : 'warning',
        });

        if (fsRes.isDq) {
          events.push({
            type: 'dq',
            skaterId: player.id,
            timeSec: roundToCentisecond(reactionClockSec),
            detail: 'race.dqFalseStart',
          });
          skaters[playerIdx] = {
            ...skaters[playerIdx],
            falseStarts: fsRes.falseStarts,
            warnings: fsRes.warnings,
            disqualReason: fsRes.disqualReason,
          };
          return {
            ...state,
            phase: 'dq' as const,
            lastReactionSec: roundToCentisecond(reactionClockSec),
            skaters,
            events,
          };
        }

        if (isLiveOnline) {
          skaters[playerIdx] = {
            ...skaters[playerIdx],
            falseStarts: fsRes.falseStarts,
            warnings: fsRes.warnings,
          };
          playerRt.liveFalseStartLockSec = 0.35;
          lastReactionSec = roundToCentisecond(reactionClockSec);
        } else {
          const rngStep = stepSeededRng(rngState);
          const nextHold = computeHoldDurationSec(() => rngStep.value);
          const reset = resetSkatersForFalseStart(
            skaters.map((s) =>
              s.isPlayer ? { ...s, falseStarts: fsRes.falseStarts, warnings: fsRes.warnings } : s
            ),
            runtime,
            state.geometry,
            state.distanceId
          );
          events.push({ type: 'marks', skaterId: 'race', timeSec: 0 });
          return {
            ...state,
            phase: 'marks',
            control: undefined,
            raceClockSec: 0,
            holdElapsedSec: 0,
            holdTargetSec: nextHold,
            timeScale: 1,
            tacticalReason: 'normal',
            lastReactionSec: roundToCentisecond(reactionClockSec),
            skaters: reset.skaters,
            events,
            _internal: {
              ...meta,
              rngState: rngStep.nextState,
              exactClockSec: 0,
              skaterRuntime: reset.runtime,
            },
          } as InternalRaceSimulationState;
        }
      } else {
        // Legal launch!
        playerRt.hasLaunched = true;
        playerRt.launchQuality = startEval.launchQuality;
        if (input.powerPct !== undefined) playerRt.launchTaps = 1;
        lastReactionSec = roundToCentisecond(startEval.reactionSec ?? reactionClockSec);
        const catMult = state.category === 'women' ? START.womenMultiplier : 1.0;
        skaters[playerIdx].speedMs =
          (START.speed + playerModifiers.statBonuses.explosiveStart * START.explosive) *
          startEval.launchQuality *
          catMult;
        playerRt.lastPushClockSec = reactionClockSec;
        playerRt.lastPushImpulseMult = RHYTHM_PERFECT_MULT;
        playerRt.lastPushImpulseTimerSec = START.impulseSec;
        justLaunchedThisStep = true;
      }
    } else if (reactionClockSec >= AUTO_START_DELAY_SEC) {
      playerRt.hasLaunched = true;
      playerRt.launchQuality = START.autoQuality;
      lastReactionSec = roundToCentisecond(reactionClockSec);
      const catMult = state.category === 'women' ? START.womenMultiplier : 1.0;
      skaters[playerIdx].speedMs =
        (START.speed + playerModifiers.statBonuses.explosiveStart * START.explosive) *
        START.autoQuality *
        catMult;
      playerRt.lastPushClockSec = reactionClockSec;
      playerRt.lastPushImpulseMult = PASSIVE_RHYTHM_MULT;
      playerRt.lastPushImpulseTimerSec = START.autoImpulseSec;
    }
  }

  // AI immediate reaction at 0.14s..0.22s post-gun
  for (let i = 0; i < skaters.length; i += 1) {
    const sk = skaters[i];
    if (sk.isPlayer || sk.isGhost || sk.isRemoteHuman) continue;
    const rt = runtime[sk.id];
    if (!rt.hasLaunched && exactClockSec >= START.aiDelay + (i % 3) * START.aiStep) {
      rt.hasLaunched = true;
      rt.launchQuality = START.aiQuality;
      const prof = meta.skaterProfiles[sk.id];
      const mods = computeEffectiveModifiers(prof, meta.stadium, 'veteran_mentor', null);
      const catMult = state.category === 'women' ? START.womenMultiplier : 1.0;
      sk.speedMs =
        (START.speed + mods.statBonuses.explosiveStart * START.explosive) *
        START.aiQuality *
        catMult;
    }
  }

  return { justLaunchedThisStep, lastReactionSec };
}
