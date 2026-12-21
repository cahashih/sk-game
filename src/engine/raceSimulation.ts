import { MAX_SUBSTEP_SEC } from '../config/raceRules';
import { TURN } from '../config/raceControl';
import {
  powerMode,
  powerOutput,
  readControl,
  normalizePower,
  triggerEpicFall,
} from './powerControl';
import { cyclicSDistance } from './trackGeometry';
import type { RaceInputState, RacePhase, RaceSimEvent, RaceSimulationState } from '../types/domain';
import { advanceGhost, applyCrossover } from './crossoverLogic';
import { checkFinish, rotateTeams, scoreCrossings } from './modeRules';
import {
  computeEffectiveModifiers,
  computeRhythmWindowHalfWidths,
  EffectiveAthleteModifiers,
  getRhythmCycleHz,
} from './physics';
import {
  roundToCentisecond,
  type InternalRaceSimulationState,
  type RaceStep,
  type SkaterRuntimeMeta,
} from './raceRuntime';
import { computeTacticalCompression, getEffectiveCoachSplitDelta } from './raceTelemetry';
import { advanceSkater } from './skaterStep';
import { advanceCountdown, launchSkaters } from './startProcedure';

export { roundToCentisecond } from './raceRuntime';
export { createRaceSimulation } from './raceSetup';
export function stepRaceSimulation(
  rawState: RaceSimulationState,
  dtSec: number,
  input: RaceInputState
): RaceSimulationState {
  if (
    rawState.phase === 'finished' ||
    rawState.phase === 'dq' ||
    dtSec <= 0 ||
    !Number.isFinite(dtSec)
  ) {
    return rawState;
  }

  const state = rawState as InternalRaceSimulationState;
  const meta = state._internal;
  const events: RaceSimEvent[] = [...state.events];
  const playerIdx = state.skaters.findIndex((s) => s.isPlayer);
  if (playerIdx < 0) return rawState;

  const player = state.skaters[playerIdx];
  const power = input.powerPct === undefined ? undefined : normalizePower(input.powerPct);
  const output = power === undefined ? undefined : powerOutput(power);
  if (power !== undefined) input = { ...input, paceMode: powerMode(power) };
  const playerProfile = meta.skaterProfiles[player.id];
  const playerModifiers = computeEffectiveModifiers(
    playerProfile,
    meta.stadium,
    state.activeCoachId,
    state.assistantCoachId
  );

  const countdown = advanceCountdown(state, player, events, dtSec, input);
  if (countdown) return countdown;
  // 2. Running / Photofinish phase
  const skaters = state.skaters.map((s) => ({
    ...s,
    splitsSec: [...s.splitsSec],
  }));
  const runtime: Record<string, SkaterRuntimeMeta> = {};
  for (const [id, rt] of Object.entries(meta.skaterRuntime)) {
    runtime[id] = { ...rt };
  }

  let exactClockSec = meta.exactClockSec;
  let rhythmPhase = meta.rhythmPhase;
  let rhythmCursor = state.rhythmCursor;

  const score = {
    bellLapEmitted: meta.bellLapEmitted,
    photofinishEmitted: meta.photofinishEmitted,
    sprintRankCounterByLap: { ...meta.sprintRankCounterByLap },
    finishRankCounter: meta.finishRankCounter,
  };
  let phase: RacePhase = state.phase;
  const playerRt = runtime[player.id];
  const step: RaceStep = {
    state,
    skaters,
    runtime,
    input,
    playerIdx,
    events,
    exactClockSec,
    rngState: meta.rngState,
  };
  const launch = launchSkaters(step, dtSec, playerModifiers);
  if ('phase' in launch) return launch;
  const { justLaunchedThisStep, lastReactionSec } = launch;
  const livePeer = Boolean(state.hasLiveHumanPeer && state.skaters.some((s) => s.isRemoteHuman));
  const rawCompression = computeTacticalCompression(state, skaters[playerIdx], playerRt, input);
  const compression = livePeer
    ? { timeScale: 1, tacticalReason: 'normal' as const }
    : rawCompression;
  const effectiveDt = dtSec * compression.timeScale;
  const subSteps = Math.max(1, Math.ceil(effectiveDt / MAX_SUBSTEP_SEC));
  const subDt = effectiveDt / subSteps;

  const { perfectHalf, goodHalf } = computeRhythmWindowHalfWidths(playerModifiers);
  const modifiersCache: Record<string, EffectiveAthleteModifiers> = {
    [player.id]: playerModifiers,
  };

  for (let sub = 0; sub < subSteps; sub += 1) {
    if (phase === 'dq' || phase === 'finished') break;

    exactClockSec += subDt;

    // Advance rhythm oscillator
    const rider = skaters[playerIdx];
    const cycleHz = rider.deliveredPower === undefined
      ? getRhythmCycleHz(input.paceMode) : rider.cadenceRpm / 60;
    rhythmPhase = (rhythmPhase + subDt * cycleHz) % 1;
    rhythmCursor = rhythmPhase < 0.5 ? rhythmPhase * 2 : (1 - rhythmPhase) * 2;

    const consumePush = sub === 0 && input.pushTriggered && !justLaunchedThisStep;
    const consumeSwap = sub === 0 && input.swapLaneRequested;

    step.exactClockSec = exactClockSec;
    if (state.distanceId === 'team_pursuit') rotateTeams(step, consumeSwap);
    const forces = {
      output,
      timeScale: compression.timeScale,
      modifiersCache,
      perfectHalf,
      goodHalf,
      subDt,
      consumePush,
      rhythmCursor,
    };
    for (const sk of skaters) {
      if (
        sk.isGhost ||
        sk.isRemoteHuman ||
        sk.disqualReason !== null ||
        sk.finishTimeSec !== null ||
        !runtime[sk.id].hasLaunched
      )
        continue;
      const position = advanceSkater(step, sk, forces);
      if (!applyCrossover(step, sk, position.nextS, consumeSwap)) {
        if (sk.isPlayer) phase = 'dq';
        continue;
      }
      scoreCrossings(step, sk, position, subDt, score);
    }
    resolveDominoKnockdowns(step);
    if (meta.ghostRun) advanceGhost(step, subDt);
    phase = checkFinish(step, phase, score);
  }
  const nextPlayer = skaters[playerIdx];
  const nextPlayerRt = runtime[nextPlayer.id];
  const finalCompression =
    phase === 'finished' || phase === 'dq' || livePeer
      ? { timeScale: 1, tacticalReason: 'normal' as const }
      : computeTacticalCompression({ ...state, phase }, nextPlayer, nextPlayerRt, input);

  const coachSplitDeltaSec = getEffectiveCoachSplitDelta(
    state.activeCoachId,
    state.assistantCoachId,
    nextPlayer,
    skaters,
    meta.ghostRun,
    playerModifiers
  );

  return {
    ...state,
    phase,
    control:
      power !== undefined
        ? readControl(
            state.geometry,
            nextPlayer,
            nextPlayerRt,
            exactClockSec,
            playerModifiers.rhythmForgivenessBonus,
            power
          )
        : undefined,
    raceClockSec: roundToCentisecond(exactClockSec),
    timeScale: finalCompression.timeScale,
    tacticalReason: finalCompression.tacticalReason,
    rhythmCursor,
    mustSwapThisStraight: nextPlayerRt.mustSwapPass,
    crossoverCompletedForLap: nextPlayerRt.completedPassIndex,
    coachSplitDeltaSec,
    skaters,
    events,
    lastReactionSec,
    _internal: {
      ...meta,
      rngState: step.rngState,
      exactClockSec,
      skaterRuntime: runtime,
      rhythmPhase,

      ...score,
    },
  } as InternalRaceSimulationState;
}

/** A sliding fallen skater who flies through any upright skater knocks them down too. */
function resolveDominoKnockdowns(step: RaceStep) {
  const { skaters, runtime, state } = step;
  const lapM = state.geometry.lapLengthM;
  const maxLat = state.geometry.laneWidthM + 1.85;
  for (const slider of skaters) {
    if (slider.isGhost || slider.disqualReason !== null || slider.finishTimeSec !== null) continue;
    const rtA = runtime[slider.id];
    if (!rtA || rtA.fallRemaining <= TURN.riseSec || slider.speedMs < 3.2) continue;

    for (const target of skaters) {
      if (
        target === slider ||
        target.isGhost ||
        target.disqualReason !== null ||
        target.finishTimeSec !== null
      ) {
        continue;
      }
      const rtB = runtime[target.id];
      if (!rtB || !rtB.hasLaunched || rtB.fallRemaining > 0) continue;

      const dS = cyclicSDistance(slider.sAlongOval, target.sAlongOval, lapM);
      const dLat = Math.abs(slider.lateralOffsetM - target.lateralOffsetM);
      if (dS <= TURN.dominoRadiusS && dLat <= TURN.dominoRadiusLat) {
        triggerEpicFall(
          step,
          target,
          rtB,
          'knockdown',
          slider.speedMs * TURN.dominoTransferSpeed
        );
        target.lateralOffsetM = Math.min(maxLat, target.lateralOffsetM + 0.32);
      }
    }
  }
}
