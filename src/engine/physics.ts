import { ATHLETE_STATS_CONFIG, STAT_MAX_LEVEL, STAT_MIN_LEVEL } from '../config/athlete';
import {
  AIR_DENSITY_SEA_LEVEL,
  ALTITUDE_SCALE_HEIGHT_M,
  BASE_MAX_SPEED_MS,
  BLADE_BEND_MISMATCH_CURVE_PENALTY,
  BLADE_SHARPNESS_WEAR_PER_KM,
  BLUNT_BLADE_MAX_FRICTION_PENALTY,
  CURVE_BASE_DRIFT_FACTOR,
  CURVE_BLOCK_HIT_THRESHOLD,
  CURVE_BLOCK_PENALTY_SPEED_RATIO,
  CURVE_BLOCK_STUMBLE_SEC,
  EMERGENCY_SHARPEN_GLIDE_BONUS,
  GRAVITY_MS2,
  HR_MAX_BPM,
  HR_RESTING_BPM,
  ICE_FRICTION_COEFF,
  ICE_TEMP_OPTIMAL_C,
  LACTATE_BONK_RECOVER_PCT,
  LACTATE_BONK_SPEED_CAP_RATIO,
  LACTATE_BONK_THRESHOLD_PCT,
  LACTATE_MAX_PCT,
  LACTATE_MIN_PCT,
  PACE_MODE_CONFIG,
  RHYTHM_CYCLE_HZ_BASE,
  RHYTHM_GOOD_HALF_WIDTH,
  RHYTHM_GOOD_MULT,
  RHYTHM_MISS_LACTATE_PENALTY,
  RHYTHM_MISS_MULT,
  RHYTHM_PERFECT_HALF_WIDTH,
  RHYTHM_PERFECT_MULT,
  SLIPSTREAM_DRAG_REDUCTION,
  SLIPSTREAM_MAX_GAP_M,
  SLIPSTREAM_MIN_GAP_M,
} from '../config/balance';
import { getCoachById } from '../config/coaches';
import { BLADE_SHARPNESS_MAX, BLADE_SHARPNESS_MIN } from '../config/equipment';
import { FATIGUE_MAX, FATIGUE_MIN, FORM_MAX, FORM_MIN } from '../config/training';
import type {
  AthleteStatKey,
  CoachArchetypeId,
  CoachConfig,
  LaneId,
  PaceMode,
  RaceSkaterState,
  SkaterCategory,
  SkaterProfile,
  StadiumConfig,
  TrackGeometry,
} from '../types/domain';
import { forwardSDistance, getOvalSegmentAtS } from './trackGeometry';

export const MIN_PUSH_INTERVAL_SEC = 0.22;
export const PASSIVE_RHYTHM_MULT = 0.90;

export type PushTimingRating = 'perfect' | 'good' | 'miss';

export interface PushEvaluationResult {
  rating: PushTimingRating;
  isSpam: boolean;
  rhythmMult: number;
  lactateDeltaPct: number;
}

export interface EffectiveAthleteModifiers {
  headCoach: CoachConfig;
  assistantCoach: CoachConfig | null;
  effectiveStats: Record<AthleteStatKey, number>;
  statBonuses: Record<AthleteStatKey, number>;
  formMult: number;
  fatiguePowerMult: number;
  fatigueLactateMult: number;
  startWindowBonusSec: number;
  rhythmForgivenessBonus: number;
  bendMismatchPenalty: number;
  airDensityKgM3: number;
  effectiveCrowdPressure: number;
}

const STAT_EFFECT_PER_LEVEL =
  ATHLETE_STATS_CONFIG[0]?.effectPerLevel ?? 0.018;

export function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.min(max, Math.max(min, val));
}

export function computeAirDensity(altitudeM: number): number {
  return (
    AIR_DENSITY_SEA_LEVEL *
    Math.exp(-Math.max(0, altitudeM) / ALTITUDE_SCALE_HEIGHT_M)
  );
}

export function computeEffectiveBladeSharpnessPct(
  initialSharpnessPct: number,
  distanceSkatedM: number
): number {
  const wear = (Math.max(0, distanceSkatedM) / 1000) * BLADE_SHARPNESS_WEAR_PER_KM;
  return clamp(
    initialSharpnessPct - wear,
    BLADE_SHARPNESS_MIN,
    BLADE_SHARPNESS_MAX
  );
}

export function computeIceFrictionCoeff(
  stadium: StadiumConfig,
  bladeSharpnessPct: number,
  glideBonus: number = 0,
  hasEmergencySharpen: boolean = false
): number {
  const muBase = ICE_FRICTION_COEFF[stadium.iceHardness];
  const tempDeltaPenalty =
    Math.abs(stadium.iceTempC - ICE_TEMP_OPTIMAL_C) * 0.00012;
  const qualityMult = 1 + (5 - stadium.iceQualityStars) * 0.04;
  const bluntness =
    1 - clamp(bladeSharpnessPct, BLADE_SHARPNESS_MIN, BLADE_SHARPNESS_MAX) / 100;
  const sharpnessMult = 1 + bluntness * BLUNT_BLADE_MAX_FRICTION_PENALTY;
  const effectiveGlide = clamp(
    glideBonus + (hasEmergencySharpen ? EMERGENCY_SHARPEN_GLIDE_BONUS : 0),
    0,
    0.25
  );
  return (muBase + tempDeltaPenalty) * qualityMult * sharpnessMult * (1 - effectiveGlide);
}

export function computeWindHeadMs(
  stadium: StadiumConfig,
  headingRad: number,
  timeSec: number,
  seed: number = 1337
): number {
  if (stadium.indoor || stadium.baseWindMs <= 0) return 0;
  // Deterministic wind direction & gentle gust oscillation from seed & time
  const windAngleRad = ((seed % 360) * Math.PI) / 180;
  const gustFactor = 1 + 0.2 * Math.sin(timeSec * 0.35 + (seed % 17));
  return stadium.baseWindMs * gustFactor * Math.cos(headingRad - windAngleRad);
}

export function computeEffectiveModifiers(
  profile: SkaterProfile,
  stadium: StadiumConfig,
  headCoachId: CoachArchetypeId,
  assistantCoachId: CoachArchetypeId | null = null
): EffectiveAthleteModifiers {
  const headCoach = getCoachById(headCoachId);
  const assistantCoach = assistantCoachId ? getCoachById(assistantCoachId) : null;

  const effectiveStats = {} as Record<AthleteStatKey, number>;
  const statBonuses = {} as Record<AthleteStatKey, number>;

  const keys: AthleteStatKey[] = [
    'explosiveStart',
    'pushPower',
    'curveTech',
    'lactateThreshold',
    'aerodynamics',
    'composure',
  ];

  for (const key of keys) {
    const base = clamp(profile.stats[key] ?? STAT_MIN_LEVEL, STAT_MIN_LEVEL, STAT_MAX_LEVEL);
    const headMult = headCoach.statMultipliers[key] ?? 1;
    const asstMult = 1 + ((assistantCoach?.statMultipliers[key] ?? 1) - 1) * 0.5;
    const eff = base * headMult * asstMult;
    effectiveStats[key] = eff;
    statBonuses[key] = (eff - 1) * STAT_EFFECT_PER_LEVEL;
  }

  const formClamped = clamp(profile.form, FORM_MIN, FORM_MAX);
  const fatigueClamped = clamp(profile.fatigue, FATIGUE_MIN, FATIGUE_MAX);

  const formMult = 1 + formClamped * 0.004;
  const fatiguePowerMult = 1 - (fatigueClamped / 100) * 0.12;
  const fatigueLactateMult = 1 + (Math.max(0, fatigueClamped - 25) / 100) * 0.45;

  const startWindowBonusSec =
    headCoach.startWindowBonusSec +
    (assistantCoach ? assistantCoach.startWindowBonusSec * 0.5 : 0);

  const rhythmForgivenessBonus =
    headCoach.rhythmForgivenessBonus +
    (assistantCoach ? assistantCoach.rhythmForgivenessBonus * 0.5 : 0);

  const bendMismatchPenalty =
    profile.bladeBend !== stadium.iceHardness
      ? BLADE_BEND_MISMATCH_CURVE_PENALTY
      : 0;

  const airDensityKgM3 = computeAirDensity(stadium.altitudeM);
  const composureDampen = Math.max(
    0.25,
    1 - Math.max(0, effectiveStats.composure - 1) * 0.03
  );
  const effectiveCrowdPressure = stadium.crowdPressure * composureDampen;

  return {
    headCoach,
    assistantCoach,
    effectiveStats,
    statBonuses,
    formMult,
    fatiguePowerMult,
    fatigueLactateMult,
    startWindowBonusSec,
    rhythmForgivenessBonus,
    bendMismatchPenalty,
    airDensityKgM3,
    effectiveCrowdPressure,
  };
}

export function getRhythmCycleHz(paceMode: PaceMode): number {
  const rateScale =
    paceMode === 'eco' ? 0.88 : paceMode === 'spurt' ? 1.18 : 1.0;
  return RHYTHM_CYCLE_HZ_BASE * rateScale;
}

export function computeRhythmWindowHalfWidths(
  modifiers: EffectiveAthleteModifiers
): { perfectHalf: number; goodHalf: number } {
  const composureForgiveness =
    Math.max(0, modifiers.effectiveStats.composure - 1) * 0.0025;
  const bonus = modifiers.rhythmForgivenessBonus + composureForgiveness;
  return {
    perfectHalf: RHYTHM_PERFECT_HALF_WIDTH + bonus * 0.5,
    goodHalf: RHYTHM_GOOD_HALF_WIDTH + bonus,
  };
}

export function evaluatePushTiming(
  rhythmCursor: number,
  windowCenter: number,
  goodHalfWidth: number,
  perfectHalfWidth: number = RHYTHM_PERFECT_HALF_WIDTH
): PushTimingRating {
  const dist = Math.abs(rhythmCursor - windowCenter);
  if (dist <= perfectHalfWidth + 1e-9) return 'perfect';
  if (dist <= goodHalfWidth + 1e-9) return 'good';
  return 'miss';
}

export function evaluatePushInput(
  rhythmCursor: number,
  windowCenter: number,
  goodHalfWidth: number,
  perfectHalfWidth: number,
  timeSinceLastPushSec: number
): PushEvaluationResult {
  if (timeSinceLastPushSec < MIN_PUSH_INTERVAL_SEC - 1e-9) {
    return {
      rating: 'miss',
      isSpam: true,
      rhythmMult: 0,
      lactateDeltaPct: RHYTHM_MISS_LACTATE_PENALTY,
    };
  }

  const rating = evaluatePushTiming(
    rhythmCursor,
    windowCenter,
    goodHalfWidth,
    perfectHalfWidth
  );
  if (rating === 'perfect') {
    return {
      rating,
      isSpam: false,
      rhythmMult: RHYTHM_PERFECT_MULT,
      lactateDeltaPct: 0,
    };
  }
  if (rating === 'good') {
    return {
      rating,
      isSpam: false,
      rhythmMult: RHYTHM_GOOD_MULT,
      lactateDeltaPct: 0,
    };
  }
  return {
    rating,
    isSpam: false,
    rhythmMult: RHYTHM_MISS_MULT,
    lactateDeltaPct: RHYTHM_MISS_LACTATE_PENALTY,
  };
}

export function computeSlipstreamState(
  skater: RaceSkaterState,
  allSkaters: readonly RaceSkaterState[],
  geometry: TrackGeometry,
  hasCrossovers: boolean
): boolean {
  if (
    skater.isGhost ||
    skater.disqualReason !== null ||
    skater.finishTimeSec !== null
  ) {
    return false;
  }

  for (const other of allSkaters) {
    if (
      other.id === skater.id ||
      other.isGhost ||
      other.disqualReason !== null ||
      other.finishTimeSec !== null
    ) {
      continue;
    }

    const gapM = forwardSDistance(
      skater.sAlongOval,
      other.sAlongOval,
      geometry.lapLengthM
    );

    if (gapM < SLIPSTREAM_MIN_GAP_M - 1e-9 || gapM > SLIPSTREAM_MAX_GAP_M + 1e-9) {
      continue;
    }

    if (hasCrossovers) {
      if (skater.lane === other.lane) {
        return true;
      }
    } else {
      if (Math.abs(skater.lateralOffsetM - other.lateralOffsetM) <= 1.25) {
        return true;
      }
    }
  }

  return false;
}

export function computeSkaterTargetMaxSpeedMs(
  profile: SkaterProfile,
  stadium: StadiumConfig,
  paceMode: PaceMode,
  inCurve: boolean,
  inDraft: boolean,
  isBonked: boolean,
  options?: {
    modifiers?: EffectiveAthleteModifiers;
    rhythmMult?: number;
    powerMult?: number;
    distanceM?: number;
    headingRad?: number;
    timeSec?: number;
    seed?: number;
    stumbleTimerSec?: number;
    hasEmergencySharpen?: boolean;
  }
): number {
  const modifiers =
    options?.modifiers ??
    computeEffectiveModifiers(profile, stadium, 'veteran_mentor', null);
  const category: SkaterCategory = profile.category;
  const distanceM = options?.distanceM ?? 200;
  const rhythmMult = options?.rhythmMult ?? RHYTHM_GOOD_MULT;
  const headingRad = options?.headingRad ?? 0;
  const timeSec = options?.timeSec ?? 0;
  const seed = options?.seed ?? 1337;
  const stumbleTimerSec = options?.stumbleTimerSec ?? 0;

  const skillT = clamp((modifiers.effectiveStats.pushPower - 1) / 24, 0, 1);
  const skillScale = 0.70 + 0.21 * Math.pow(skillT, 1.35);
  const gearPushMult = 1 + profile.gearMultipliers.pushBonus * 0.45;
  const categoryMult = category === 'women' ? 0.935 : 1.0;

  const startBurstMult =
    distanceM < 100
      ? 1 +
        (0.035 + modifiers.statBonuses.explosiveStart * 0.4) *
          Math.exp(-distanceM / 55)
      : 1.0;

  const paceCfg = PACE_MODE_CONFIG[paceMode];
  const powerFactor = Math.max(0.4, (options?.powerMult ?? paceCfg.powerMult) * rhythmMult);
  const speedPowerScale = Math.pow(powerFactor, 0.45);

  const effectiveSharpness = computeEffectiveBladeSharpnessPct(
    profile.bladeSharpnessPct,
    distanceM
  );
  const muIce = computeIceFrictionCoeff(
    stadium,
    effectiveSharpness,
    profile.gearMultipliers.glideBonus,
    options?.hasEmergencySharpen ?? false
  );

  const draftReduction = inDraft
    ? SLIPSTREAM_DRAG_REDUCTION *
      (1 + modifiers.statBonuses.aerodynamics * 0.25)
    : 0;
  const aeroCdScale =
    (1 -
      clamp(
        modifiers.statBonuses.aerodynamics * 0.35 +
          profile.gearMultipliers.aeroBonus,
        0,
        0.35
      )) *
    (1 - draftReduction);

  const airRatio = modifiers.airDensityKgM3 / AIR_DENSITY_SEA_LEVEL;
  const windHeadMs = computeWindHeadMs(stadium, headingRad, timeSec, seed);
  const windFactor = clamp(1 + (windHeadMs / 12) * 0.06, 0.88, 1.18);
  const aeroPenaltyRatio = 1 - 0.14 * (airRatio * aeroCdScale * windFactor - 0.85);
  const iceFrictionPenalty = (muIce - 0.0034) * 14.0;

  const curvePenalty = inCurve
    ? Math.max(0, 0.015 + modifiers.bendMismatchPenalty * 0.25 - modifiers.statBonuses.curveTech * 0.025)
    : 0;

  const envFactor = clamp(
    aeroPenaltyRatio - iceFrictionPenalty - curvePenalty,
    0.72,
    1.12
  );

  const baseCap =
    BASE_MAX_SPEED_MS * categoryMult * skillScale * gearPushMult;

  let vSteady =
    baseCap *
    modifiers.formMult *
    modifiers.fatiguePowerMult *
    speedPowerScale *
    startBurstMult *
    envFactor;

  if (isBonked) {
    vSteady = Math.min(vSteady, baseCap * LACTATE_BONK_SPEED_CAP_RATIO);
  }
  if (stumbleTimerSec > 0) {
    vSteady = Math.min(vSteady, baseCap * CURVE_BLOCK_PENALTY_SPEED_RATIO);
  }

  return Math.max(2.0, vSteady);
}

export function stepSkaterSpeed(
  currentSpeedMs: number,
  targetSpeedMs: number,
  explosiveStartBonus: number,
  dtSec: number
): number {
  if (dtSec <= 0) return currentSpeedMs;
  const isDecel = currentSpeedMs > targetSpeedMs;
  const tauAccel =
    1.85 / (1 + explosiveStartBonus * 0.6 + (isDecel ? 0.45 : 0));
  const alpha = 1 - Math.exp(-dtSec / tauAccel);
  return currentSpeedMs + (targetSpeedMs - currentSpeedMs) * alpha;
}

export function stepSkaterPhysiology(
  skater: RaceSkaterState,
  modifiers: EffectiveAthleteModifiers,
  inDraft: boolean,
  pushMissLactatePenalty: number,
  dtSec: number,
  paceCfg = PACE_MODE_CONFIG[skater.paceMode]
): {
  lactatePct: number;
  heartRateBpm: number;
  isBonked: boolean;
  justBonked: boolean;
} {
  const thresholdBonus = modifiers.statBonuses.lactateThreshold;

  let dLactate: number;
  if (paceCfg.lactateRatePerSec >= 0) {
    const resistance = 1 / (1 + thresholdBonus * 1.15);
    const draftRelief = inDraft ? 0.94 : 1.0;
    dLactate =
      paceCfg.lactateRatePerSec *
      resistance *
      modifiers.fatigueLactateMult *
      draftRelief *
      dtSec;
  } else {
    dLactate =
      paceCfg.lactateRatePerSec * (1 + thresholdBonus * 0.8) * dtSec;
  }

  const nextLactate = clamp(
    skater.lactatePct + dLactate + pushMissLactatePenalty,
    LACTATE_MIN_PCT,
    LACTATE_MAX_PCT
  );

  let nextBonked = skater.isBonked;
  let justBonked = false;
  if (!nextBonked && nextLactate >= LACTATE_BONK_THRESHOLD_PCT - 1e-9) {
    nextBonked = true;
    justBonked = true;
  } else if (nextBonked && nextLactate < LACTATE_BONK_RECOVER_PCT) {
    nextBonked = false;
  }

  const targetHr = clamp(
    paceCfg.targetHrBpm + (nextLactate / 100) * 8,
    HR_RESTING_BPM,
    HR_MAX_BPM
  );
  const hrAlpha = dtSec > 0 ? 1 - Math.exp(-dtSec / 2.2) : 0;
  const nextHr = clamp(
    skater.heartRateBpm + (targetHr - skater.heartRateBpm) * hrAlpha,
    HR_RESTING_BPM,
    HR_MAX_BPM
  );

  return {
    lactatePct: nextLactate,
    heartRateBpm: nextHr,
    isBonked: nextBonked,
    justBonked,
  };
}

export interface CurveDynamicsResult {
  lateralOffsetM: number;
  speedMs: number;
  stumbleTimerSec: number;
  hitBlock: boolean;
}

export function stepCurveDynamics(
  skater: RaceSkaterState,
  geometry: TrackGeometry,
  profile: SkaterProfile,
  modifiers: EffectiveAthleteModifiers,
  steerLateral: number,
  isSwappingLanes: boolean,
  targetLaneBaseM: number,
  hasCrossovers: boolean,
  dtSec: number
): CurveDynamicsResult {
  const seg = getOvalSegmentAtS(geometry, skater.sAlongOval);
  const isCurve = seg === 'curve1' || seg === 'curve2';
  const laneBaseM = skater.lane === 'outer' ? geometry.laneWidthM : 0;

  let nextSpeed = skater.speedMs;
  let nextStumble = Math.max(0, skater.stumbleTimerSec - dtSec);
  let hitBlock = false;

  if (isSwappingLanes) {
    const swapSpeedMPerSec = geometry.laneWidthM / 1.1;
    const diff = targetLaneBaseM - skater.lateralOffsetM;
    const step = Math.sign(diff) * Math.min(Math.abs(diff), swapSpeedMPerSec * dtSec);
    return {
      lateralOffsetM: skater.lateralOffsetM + step,
      speedMs: nextSpeed,
      stumbleTimerSec: nextStumble,
      hitBlock: false,
    };
  }

  if (isCurve) {
    const rLane =
      skater.lane === 'outer'
        ? geometry.outerCurveRadiusM
        : geometry.innerCurveRadiusM;
    const gripFactor = Math.max(
      0.5,
      1 +
        modifiers.statBonuses.curveTech * 1.1 +
        profile.gearMultipliers.curveGripBonus -
        modifiers.bendMismatchPenalty
    );
    const centripetalG =
      (skater.speedMs * skater.speedMs) / (Math.max(12, rLane) * GRAVITY_MS2);
    const driftRate = CURVE_BASE_DRIFT_FACTOR * (centripetalG / gripFactor);
    const steerForce = clamp(steerLateral, -1, 1) * 1.15;
    const driftFromLane = skater.lateralOffsetM - laneBaseM;
    let nextDrift = clamp(
      driftFromLane + (driftRate + steerForce) * dtSec,
      -1.0,
      hasCrossovers ? 1.0 : geometry.laneWidthM
    );

    if (nextDrift <= -CURVE_BLOCK_HIT_THRESHOLD && skater.stumbleTimerSec <= 0 && skater.turnLine !== 'cut') {
      hitBlock = true;
      nextStumble = CURVE_BLOCK_STUMBLE_SEC;
      nextSpeed = skater.speedMs * CURVE_BLOCK_PENALTY_SPEED_RATIO;
      nextDrift = -0.45;
    }

    return {
      lateralOffsetM: laneBaseM + nextDrift,
      speedMs: nextSpeed,
      stumbleTimerSec: nextStumble,
      hitBlock,
    };
  }

  // On straights: gently self-center toward lane baseline (or allow pack lateral steer in mass_start)
  const driftFromLane = skater.lateralOffsetM - laneBaseM;
  if (!hasCrossovers && Math.abs(steerLateral) > 0.05) {
    const nextLat = clamp(
      skater.lateralOffsetM + clamp(steerLateral, -1, 1) * 1.6 * dtSec,
      0,
      geometry.laneWidthM
    );
    return {
      lateralOffsetM: nextLat,
      speedMs: nextSpeed,
      stumbleTimerSec: nextStumble,
      hitBlock: false,
    };
  }

  const relaxedDrift = driftFromLane * Math.exp(-dtSec * 2.5);
  return {
    lateralOffsetM: laneBaseM + relaxedDrift,
    speedMs: nextSpeed,
    stumbleTimerSec: nextStumble,
    hitBlock: false,
  };
}

/**
 * Converts physical ground distance traveled into canonical sAlongOval delta.
 * On curves, outer radius or wide drift increases physical path length so ds < distanceTraveledM.
 */
export function computeCanonicalDs(
  geometry: TrackGeometry,
  sAlongOval: number,
  lane: LaneId,
  lateralOffsetM: number,
  distanceTraveledM: number
): number {
  if (distanceTraveledM <= 0) return 0;
  const seg = getOvalSegmentAtS(geometry, sAlongOval);
  if (seg !== 'curve1' && seg !== 'curve2') {
    return distanceTraveledM;
  }
  const laneBaseM = lane === 'outer' ? geometry.laneWidthM : 0;
  const driftFromLane = lateralOffsetM - laneBaseM;
  const rLane =
    lane === 'outer'
      ? geometry.outerCurveRadiusM
      : geometry.innerCurveRadiusM;
  const rActual = Math.max(8, rLane + driftFromLane * (driftFromLane > 0 ? 1.2 : 0.6));
  return distanceTraveledM * (geometry.innerCurveRadiusM / rActual);
}
