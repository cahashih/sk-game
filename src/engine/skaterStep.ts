import { STEADY } from '../config/endurance';
import { distanceEffort } from './endurance';
import { DISTANCES_CONFIG } from '../config/distances';
import { SKATING } from '../config/raceRules';
import { POWER, TURN, WIND } from '../config/raceControl';
import { crossTurn, pressAction, type powerOutput } from './powerControl';
import type { RaceSkaterState } from '../types/domain';
import { chooseAiPaceMode } from './aiPacing';
import {
  computeCanonicalDs,
  computeWindHeadMs,
  computeEffectiveModifiers,
  computeSkaterTargetMaxSpeedMs,
  computeSlipstreamState,
  EffectiveAthleteModifiers,
  evaluatePushInput,
  getRhythmCycleHz,
  PASSIVE_RHYTHM_MULT,
  stepCurveDynamics,
  stepSkaterPhysiology,
  stepSkaterSpeed,
} from './physics';
import { roundToCentisecond, type RaceStep } from './raceRuntime';
import { normalizeS, projectOvalPosition } from './trackGeometry';

export interface StepForces {
  output?: ReturnType<typeof powerOutput>;
  timeScale: number;
  modifiersCache: Record<string, EffectiveAthleteModifiers>;
  perfectHalf: number;
  goodHalf: number;
  subDt: number;
  consumePush: boolean;
  rhythmCursor: number;
}
export function advanceSkater(step: RaceStep, sk: RaceSkaterState, forces: StepForces) {
  const { state, skaters, runtime, events, exactClockSec, input } = step;
  const { modifiersCache, perfectHalf, goodHalf, subDt, consumePush, rhythmCursor } = forces;
  const meta = state._internal;
  const distCfg = DISTANCES_CONFIG[state.distanceId];
  const rt = runtime[sk.id];
  const prof = meta.skaterProfiles[sk.id];
  const mods =
    modifiersCache[sk.id] ??
    (modifiersCache[sk.id] = computeEffectiveModifiers(
      prof,
      meta.stadium,
      sk.isPlayer ? state.activeCoachId : 'veteran_mentor',
      sk.isPlayer ? state.assistantCoachId : null
    ));

  if (rt.rotationDropTimerSec > 0) {
    rt.rotationDropTimerSec = Math.max(0, rt.rotationDropTimerSec - subDt);
  }
  if (rt.rotationSurgeTimerSec > 0) {
    rt.rotationSurgeTimerSec = Math.max(0, rt.rotationSurgeTimerSec - subDt);
  }
  if (rt.lastPushImpulseTimerSec > 0) {
    rt.lastPushImpulseTimerSec = Math.max(0, rt.lastPushImpulseTimerSec - subDt);
  }

  sk.inDraft = computeSlipstreamState(sk, skaters, state.geometry, distCfg.hasCrossovers);

  let pushMissLactate = 0;
  let spamBlockedSpeedGain = false;
  let output = sk.isPlayer ? forces.output : undefined;

  if (sk.isPlayer) {
    sk.paceMode = input.paceMode;
    if (consumePush && output) {
      pushMissLactate = pressAction(step, sk);
    } else if (consumePush) {
      const timeSinceLast = exactClockSec - rt.lastPushClockSec;
      const pushEval = evaluatePushInput(
        rhythmCursor,
        state.rhythmWindow.center,
        goodHalf,
        perfectHalf,
        timeSinceLast
      );
      rt.lastPushClockSec = exactClockSec;
      if (pushEval.isSpam) {
        spamBlockedSpeedGain = true;
        pushMissLactate = pushEval.lactateDeltaPct;
        events.push({
          type: 'push_miss',
          skaterId: sk.id,
          timeSec: roundToCentisecond(exactClockSec),
          detail: 'spam',
        });
      } else {
        events.push({
          type:
            pushEval.rating === 'perfect'
              ? 'push_perfect'
              : pushEval.rating === 'good'
                ? 'push_good'
                : 'push_miss',
          skaterId: sk.id,
          timeSec: roundToCentisecond(exactClockSec),
        });
        rt.lastPushImpulseMult = pushEval.rhythmMult;
        rt.lastPushImpulseTimerSec = pushEval.rating === 'miss' ? SKATING.missSec : SKATING.pushSec;
        pushMissLactate = pushEval.lactateDeltaPct;
      }
    }
  } else {
    sk.paceMode = chooseAiPaceMode(
      sk,
      skaters,
      runtime,
      state.distanceId,
      meta.intermediateSprintLaps,
      state.geometry.lapLengthM,
      rt.rotationDropTimerSec > 0,
      rt.rotationSurgeTimerSec > 0
    );
  }

  const passivePlayerMult = forces.timeScale > 1.5 ? 1.0 : PASSIVE_RHYTHM_MULT;
  const rhythmMult = output
    ? 1 +
      POWER.launchBonus *
        rt.launchTaps *
        Math.max(
          0,
          Math.min(1, (POWER.launchSec + POWER.launchHoldSec - exactClockSec) / POWER.launchHoldSec)
        )
    : rt.lastPushImpulseTimerSec > 0
      ? rt.lastPushImpulseMult
      : sk.isPlayer
        ? passivePlayerMult
        : 1.0;

  const proj = projectOvalPosition(state.geometry, sk.sAlongOval, sk.lateralOffsetM);
  const wind = forces.output
    ? Math.max(
        -WIND.limit,
        Math.min(
          WIND.limit,
          computeWindHeadMs(meta.stadium, proj.headingRad, exactClockSec, meta.seed)
        )
      )
    : 0;
  const steady = STEADY[state.distanceId];
  const effort = forces.output && steady
    ? distanceEffort(sk, sk.isPlayer ? input.powerPct : undefined, steady, wind, mods, subDt)
    : undefined;
  if (effort) output = effort.output;
  if (sk.isPlayer && output) {
    sk.windHeadMs = wind;
    sk.turnFeedbackSec = Math.max(0, (sk.turnFeedbackSec ?? 0) - subDt);
    if (!proj.isCurve && !rt.turnLocked) sk.turnLine = undefined;
  }

  let targetSpeed = computeSkaterTargetMaxSpeedMs(
    prof,
    meta.stadium,
    sk.paceMode,
    proj.isCurve,
    sk.inDraft,
    sk.isBonked,
    {
      modifiers: mods,
      rhythmMult,
      powerMult: output?.powerMult,
      distanceM: sk.distanceM,
      headingRad: proj.headingRad,
      timeSec: exactClockSec,
      seed: meta.seed,
      stumbleTimerSec: sk.stumbleTimerSec,
      hasEmergencySharpen: sk.isPlayer && meta.hasEmergencySharpen,
    }
  );

  if (effort) targetSpeed *= effort.speed;
  if (!sk.isBonked && sk.stumbleTimerSec <= 0) targetSpeed *= 1 - WIND.speedPerMs * wind;
  if (rt.rotationDropTimerSec > 0) {
    targetSpeed *= SKATING.rotationDrop;
  } else if (rt.rotationSurgeTimerSec > 0) {
    targetSpeed *= SKATING.rotationSurge;
  }

  const effectiveTargetSpeed = spamBlockedSpeedGain
    ? Math.min(targetSpeed, sk.speedMs)
    : targetSpeed;
  const sliding = rt.fallRemaining > 0;
  if (sliding) {
    sk.speedMs *= Math.exp(-TURN.slideDecel * subDt);
    rt.fallRemaining = Math.max(0, rt.fallRemaining - subDt);
  } else {
    sk.speedMs = stepSkaterSpeed(
      sk.speedMs,
      effectiveTargetSpeed,
      mods.statBonuses.explosiveStart,
      effectiveTargetSpeed < sk.speedMs && wind < 0 && !sk.isBonked && sk.stumbleTimerSec <= 0
        ? subDt / (1 - wind * WIND.glidePerMs)
        : subDt
    );
  }

  sk.cadenceRpm = sliding
    ? 0
    : Math.round(
        (effort?.cadence ?? getRhythmCycleHz(sk.paceMode)) * 60 * (sk.stumbleTimerSec > 0 ? SKATING.stumble : 1)
      );

  // Curve dynamics, marker block hits & lane swap lateral interpolation
  const steer = sk.isPlayer
    ? output && proj.isCurve
      ? 0
      : input.steerLateral
    : proj.isCurve
      ? SKATING.aiTurn
      : 0;
  const effectiveTargetLat = rt.rotationDropTimerSec > 0 ? 1.6 : rt.targetLaneBaseM;
  const curveRes = stepCurveDynamics(
    sk,
    state.geometry,
    prof,
    mods,
    steer,
    rt.isSwappingLanes || rt.rotationDropTimerSec > 0,
    effectiveTargetLat,
    distCfg.hasCrossovers,
    subDt
  );
  sk.lateralOffsetM = curveRes.lateralOffsetM;
  if (
    output &&
    sk.turnLine &&
    sk.turnLine !== 'clean' &&
    !rt.isSwappingLanes &&
    !rt.rotationDropTimerSec
  ) {
    const offset = sk.turnLine === 'wide' ? TURN.wideM : sk.turnLine === 'cut' ? TURN.cutM : 0;
    const target =
      rt.targetLaneBaseM +
      (sk.turnLine === 'cut' && proj.isCurve && sk.stumbleTimerSec <= 0 ? 0 : offset);
    sk.lateralOffsetM += (target - sk.lateralOffsetM) * (1 - Math.exp(-TURN.lineResponse * subDt));
  }
  sk.speedMs = curveRes.speedMs;
  sk.stumbleTimerSec = curveRes.stumbleTimerSec;

  if (rt.isSwappingLanes && Math.abs(sk.lateralOffsetM - rt.targetLaneBaseM) < SKATING.laneSnapM) {
    sk.lateralOffsetM = rt.targetLaneBaseM;
    rt.isSwappingLanes = false;
  }
  if (curveRes.hitBlock) {
    events.push({
      type: 'block_hit',
      skaterId: sk.id,
      timeSec: roundToCentisecond(exactClockSec),
    });
  }

  // Physiology (lactate, HR, bonk hysteresis)
  const load =
    !effort && output && wind
      ? { ...output, lactateRatePerSec: output.lactateRatePerSec + wind * WIND.fatiguePerMs }
      : output;
  const physRes = stepSkaterPhysiology(sk, mods, sk.inDraft, pushMissLactate, subDt, load);
  sk.lactatePct = physRes.lactatePct;
  sk.heartRateBpm = physRes.heartRateBpm;
  sk.isBonked = physRes.isBonked;
  if (physRes.justBonked) {
    events.push({
      type: 'bonk',
      skaterId: sk.id,
      timeSec: roundToCentisecond(exactClockSec),
    });
  }

  // Advance position
  const dDist = sk.speedMs * subDt;
  const prevS = sk.sAlongOval;
  const ds = computeCanonicalDs(state.geometry, prevS, sk.lane, sk.lateralOffsetM, dDist);
  const nextDist = sk.distanceM + dDist;
  const nextCoveredS = rt.coveredCanonicalS + ds;
  const nextS = normalizeS(prevS + ds, state.geometry.lapLengthM);
  if (sk.isPlayer && output) crossTurn(step, sk, nextS);

  return { nextS, ds, nextCoveredS, nextDist };
}
