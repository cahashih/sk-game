import { STEADY } from '../config/endurance';
import { distanceEffort } from './endurance';
import { DISTANCES_CONFIG } from '../config/distances';
import { SKATING } from '../config/raceRules';
import { BOOST, POWER, TURN, WIND } from '../config/raceControl';
import {
  crossTurn,
  pressAction,
  triggerEpicFall,
  turnETA,
  type powerOutput,
} from './powerControl';
import { stepSeededRng } from './isuRules';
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
    if (!proj.isCurve && !rt.turnLocked) {
      sk.turnLine = undefined;
      rt.missedTurn = false;
    }
  }

  const nextRand = () => {
    const res = stepSeededRng(step.rngState);
    step.rngState = res.nextState;
    return res.value;
  };

  // Hold-to-boost overdrive (player) & curve fall risk (player over-boost + AI curve push)
  const reservePct = 100 - sk.lactatePct;
  const hasBoostEnergy =
    !sk.isBonked &&
    reservePct > BOOST.minReservePct &&
    (sk.staminaPct === undefined || sk.staminaPct > BOOST.minReservePct);
  const wantsBoost = Boolean(sk.isPlayer && input.boostRequested && rt.fallRemaining <= 0 && hasBoostEnergy);
  rt.boosting = wantsBoost;

  if (rt.fallRemaining <= 0) {
    const approachingTurn =
      sk.isPlayer && !proj.isCurve && turnETA(state.geometry, sk, rt) <= BOOST.approachSec;
    if (wantsBoost) {
      const heatRate = proj.isCurve
        ? BOOST.heatCurvePerSec
        : approachingTurn
          ? BOOST.heatApproachPerSec
          : BOOST.heatStraightPerSec;
      rt.boostHeat = Math.min(1, rt.boostHeat + heatRate * subDt);
      if (sk.staminaPct !== undefined) {
        sk.staminaPct = Math.max(0, sk.staminaPct - BOOST.staminaPerSec * subDt);
      }
      if (rt.boostHeat >= BOOST.riskThreshold) {
        const excess =
          (rt.boostHeat - BOOST.riskThreshold) / Math.max(0.05, 1 - BOOST.riskThreshold);
        const curveMult = proj.isCurve || approachingTurn ? BOOST.curveRiskMult : 1;
        const lowReserveMult = sk.lactatePct > 70 ? BOOST.lowReserveRiskMult : 1;
        const techGuard = 1 / (1 + mods.statBonuses.curveTech * 0.45);
        const hazardRate =
          BOOST.maxFallRatePerSec * excess * excess * curveMult * lowReserveMult * techGuard;
        const pFall = 1 - Math.exp(-hazardRate * subDt);
        if (rt.boostHeat >= BOOST.guaranteedTripHeat || nextRand() < pFall) {
          triggerEpicFall(step, sk, rt, 'trip');
        }
      }
    } else {
      rt.boostHeat = Math.max(0, rt.boostHeat - BOOST.coolPerSec * subDt);
      // AI rivals carry a genuine curve-trip risk when pushing hard or carrying fatigue.
      if (
        forces.output &&
        !sk.isPlayer &&
        !sk.isGhost &&
        rt.aiTripCount < 1 &&
        proj.isCurve &&
        sk.distanceM >= BOOST.aiMinDistanceM &&
        sk.speedMs >= BOOST.aiMinSpeedMs &&
        (sk.paceMode === 'spurt' ||
          sk.lactatePct >= BOOST.aiMinLactatePct ||
          (sk.staminaPct !== undefined && sk.staminaPct < 75))
      ) {
        const fatigueScale =
          1 +
          Math.max(0, sk.lactatePct - 30) / 50 +
          (sk.paceMode === 'spurt' ? 0.65 : 0);
        const techGuard = 1 / (1 + mods.statBonuses.curveTech * 0.85);
        const aiRate = BOOST.aiCurveBaseRatePerSec * fatigueScale * techGuard;
        if (nextRand() < 1 - Math.exp(-aiRate * subDt)) {
          rt.aiTripCount += 1;
          triggerEpicFall(step, sk, rt, 'trip');
        }
      }
    }
  } else {
    rt.boosting = false;
    rt.boostHeat = 0;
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
  if (rt.boosting) targetSpeed *= 1 + BOOST.speedBonus;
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
  const activeSlide = rt.fallRemaining > TURN.riseSec;
  if (sliding) {
    sk.speedMs *= Math.exp(-TURN.slideDecel * subDt);
    rt.fallRemaining = Math.max(0, rt.fallRemaining - subDt);
    if (rt.fallRemaining <= 0) rt.fallCause = undefined;
  } else {
    const accelDt =
      effectiveTargetSpeed < sk.speedMs && wind < 0 && !sk.isBonked && sk.stumbleTimerSec <= 0
        ? subDt / (1 - wind * WIND.glidePerMs)
        : rt.boosting
          ? subDt * BOOST.accelMult
          : subDt;
    sk.speedMs = stepSkaterSpeed(
      sk.speedMs,
      effectiveTargetSpeed,
      mods.statBonuses.explosiveStart,
      accelDt
    );
  }

  sk.cadenceRpm = sliding
    ? 0
    : Math.round(
        (effort?.cadence ?? getRhythmCycleHz(sk.paceMode)) *
          60 *
          (rt.boosting ? 1.14 : 1) *
          (sk.stumbleTimerSec > 0 ? SKATING.stumble : 1)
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
  const outerBoardMaxLat = state.geometry.laneWidthM + 1.85;
  if (activeSlide) {
    // High-speed slide sweeps outward toward the safety mats (and across outer-lane rivals).
    const speedScale = Math.min(1.5, Math.max(0.25, sk.speedMs / 10));
    sk.lateralOffsetM = Math.min(
      outerBoardMaxLat,
      sk.lateralOffsetM + TURN.slideOutwardMs * speedScale * subDt
    );
    sk.stumbleTimerSec = Math.max(0, sk.stumbleTimerSec - subDt);
  } else {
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
      !rt.rotationDropTimerSec &&
      !sliding
    ) {
      const wideOffset = rt.missedTurn ? TURN.missedWideM : TURN.wideM;
      const offset = sk.turnLine === 'wide' ? wideOffset : sk.turnLine === 'cut' ? TURN.cutM : 0;
      const target = Math.min(
        outerBoardMaxLat - 0.25,
        rt.targetLaneBaseM +
          (sk.turnLine === 'cut' && proj.isCurve && sk.stumbleTimerSec <= 0 ? 0 : offset)
      );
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
  }

  // Physiology (lactate, HR, bonk hysteresis)
  const baseLoad =
    !effort && output && wind
      ? { ...output, lactateRatePerSec: output.lactateRatePerSec + wind * WIND.fatiguePerMs }
      : output;
  const load = rt.boosting
    ? {
        powerMult: baseLoad?.powerMult ?? 1.18,
        lactateRatePerSec: (baseLoad?.lactateRatePerSec ?? 3.6) + BOOST.lactatePerSec,
        targetHrBpm: Math.min(198, (baseLoad?.targetHrBpm ?? 186) + 12),
      }
    : baseLoad;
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

  sk.fallRemaining = rt.fallRemaining;
  sk.fallCause = rt.fallRemaining > 0 ? rt.fallCause : undefined;
  sk.boosting = rt.boosting;
  sk.boostHeat = rt.boostHeat;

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
