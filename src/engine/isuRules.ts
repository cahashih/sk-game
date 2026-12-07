import {
  CROSSOVER_MISSED_DQ,
  CROSSOVER_OBSTRUCTION_PENALTY_SEC,
  CROSSOVER_PRIORITY_OVERLAP_M,
  FALSE_START_WARNING_LIMIT,
  IDEAL_REACTION_MAX_SEC,
  IDEAL_REACTION_MIN_SEC,
  START_HOLD_MAX_SEC,
  START_HOLD_MIN_SEC,
  START_MARKS_DURATION_SEC,
  START_MIN_REACTION_SEC,
  START_READY_DURATION_SEC,
} from '../config/balance';
import { DISTANCES_CONFIG } from '../config/distances';
import type {
  ArmbandColor,
  DistanceId,
  LaneId,
  RacePhase,
  RaceSkaterState,
  TrackGeometry,
} from '../types/domain';
import { cyclicSDistance } from './trackGeometry';

export const START_COUNTDOWN_DURATION_SEC = 0.4;
export const AUTO_START_DELAY_SEC = 0.45;

export interface SeededRngState {
  state: number;
  next: () => number;
}

/**
 * Deterministic mulberry32 PRNG (returns floats in [0, 1)).
 */
export function createSeededRng(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

export function stepSeededRng(seedState: number): { value: number; nextState: number } {
  const nextState = (seedState + 0x6d2b79f5) >>> 0;
  let x = Math.imul(nextState ^ (nextState >>> 15), 1 | nextState);
  x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
  const value = ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  return { value, nextState };
}

export function computeHoldDurationSec(rng: () => number): number {
  const raw =
    START_HOLD_MIN_SEC + rng() * (START_HOLD_MAX_SEC - START_HOLD_MIN_SEC);
  return Math.min(START_HOLD_MAX_SEC, Math.max(START_HOLD_MIN_SEC, raw));
}

export function getArmbandForStartLane(lane: LaneId): ArmbandColor {
  return lane === 'inner' ? 'white' : 'red';
}

export type ReactionVerdict =
  | 'pre_gun_false_start'
  | 'reaction_false_start'
  | 'legal';

/**
 * Strict ISU < 0.100s reaction rule (0.099s is FS, 0.100s is legal).
 * Never compromised by composure or coach bonuses.
 */
export function evaluateStartReaction(
  reactionSec: number | null,
  isPreGun: boolean
): ReactionVerdict {
  if (isPreGun) return 'pre_gun_false_start';
  if (reactionSec !== null && reactionSec < START_MIN_REACTION_SEC - 1e-9) {
    return 'reaction_false_start';
  }
  return 'legal';
}

export interface StartEvaluationResult {
  isFalseStart: boolean;
  isIdealReaction: boolean;
  reactionSec: number | null;
  launchQuality: number;
  idealWindowMaxSec: number;
}

export function evaluateStartAction(
  phase: RacePhase,
  raceClockSec: number,
  coachStartWindowBonusSec: number,
  effectiveComposure: number = 1
): StartEvaluationResult {
  const isPreGun =
    phase === 'marks' || phase === 'ready' || phase === 'hold';
  const reactionSec = isPreGun ? null : Math.max(0, raceClockSec);
  const verdict = evaluateStartReaction(reactionSec, isPreGun);

  const composureBonusSec = Math.max(0, effectiveComposure - 1) * 0.0012;
  const idealWindowMaxSec =
    IDEAL_REACTION_MAX_SEC +
    Math.max(0, coachStartWindowBonusSec) +
    composureBonusSec;

  if (verdict !== 'legal') {
    return {
      isFalseStart: true,
      isIdealReaction: false,
      reactionSec,
      launchQuality: 0,
      idealWindowMaxSec,
    };
  }

  const rSec = reactionSec ?? AUTO_START_DELAY_SEC;
  const isIdealReaction =
    rSec >= IDEAL_REACTION_MIN_SEC - 1e-9 && rSec <= idealWindowMaxSec + 1e-9;

  let launchQuality = 1.0;
  if (!isIdealReaction && rSec > idealWindowMaxSec) {
    const over = rSec - idealWindowMaxSec;
    launchQuality = Math.max(0.55, 1.0 - over * 1.35);
  }

  return {
    isFalseStart: false,
    isIdealReaction,
    reactionSec: rSec,
    launchQuality,
    idealWindowMaxSec,
  };
}

export interface FalseStartResolution {
  isDq: boolean;
  falseStarts: number;
  warnings: number;
  disqualReason: string | null;
  resetPhase: RacePhase;
}

export function resolveFalseStartConsequence(
  currentFalseStarts: number,
  currentWarnings: number
): FalseStartResolution {
  const nextFalseStarts = currentFalseStarts + 1;
  if (nextFalseStarts <= FALSE_START_WARNING_LIMIT) {
    return {
      isDq: false,
      falseStarts: nextFalseStarts,
      warnings: currentWarnings + 1,
      disqualReason: null,
      resetPhase: 'marks',
    };
  }
  return {
    isDq: true,
    falseStarts: nextFalseStarts,
    warnings: currentWarnings + 1,
    disqualReason: 'race.dqFalseStart',
    resetPhase: 'dq',
  };
}

export function getPreGunPhaseDurationSec(phase: RacePhase): number {
  switch (phase) {
    case 'countdown':
      return START_COUNTDOWN_DURATION_SEC;
    case 'marks':
      return START_MARKS_DURATION_SEC;
    case 'ready':
      return START_READY_DURATION_SEC;
    default:
      return 0;
  }
}

/**
 * Checks whether a crossover swap is mandatory on passNumber (1-indexed)
 * through crossoverZone.
 * - 1000m and 1500m omit the 1st straight crossover (passNumber === 1).
 * - Custom ovals where pass #1 starts mid-backstraight with < 50% straight remaining
 *   also exempt that tiny starting stub.
 */
export function isCrossoverRequiredOnPass(
  distanceId: DistanceId,
  passNumber: number,
  pass1RemainingRatio: number | null = null
): boolean {
  const cfg = DISTANCES_CONFIG[distanceId];
  if (!cfg.hasCrossovers) return false;
  if (passNumber < 1) return false;
  if (passNumber === 1 && cfg.omitFirstStraightCrossover) return false;
  if (
    passNumber === 1 &&
    pass1RemainingRatio !== null &&
    pass1RemainingRatio < 0.5
  ) {
    return false;
  }
  return true;
}

export function getRequiredCrossoverLane(
  startLane: LaneId,
  completedValidCrossovers: number
): LaneId {
  if (completedValidCrossovers % 2 === 0) return startLane;
  return startLane === 'inner' ? 'outer' : 'inner';
}

export type CrossoverObstructionOutcome = 'none' | 'penalty' | 'dq';

export interface CrossoverObstructionCheck {
  outcome: CrossoverObstructionOutcome;
  gapM: number;
  penaltySec: number;
  yieldSuggested: boolean;
}

/**
 * Evaluates outer-lane right-of-way priority inside the crossover corridor.
 * If an inner skater initiates a swap across an outer skater within <= 1.5 m
 * on the same track pass, the outer skater has right-of-way:
 *   - Direct cut-off (gap <= 0.5 m) OR >= 2nd warning -> immediate DQ ('race.dqObstruction')
 *   - Overlap (0.5 m < gap <= 1.5 m) on 1st warning -> +1.5 s penalty & stumble
 */
export function evaluateCrossoverObstruction(
  geometry: TrackGeometry,
  innerSkater: RaceSkaterState,
  outerSkater: RaceSkaterState,
  priorObstructionWarnings?: number
): CrossoverObstructionCheck {
  if (innerSkater.isGhost || outerSkater.isGhost) {
    return { outcome: 'none', gapM: Number.POSITIVE_INFINITY, penaltySec: 0, yieldSuggested: false };
  }

  // Must actually be on the same race lap pass (avoid false positives when staggered > half-lap apart)
  const remainingA = Math.max(0, innerSkater.targetDistanceM - innerSkater.distanceM);
  const remainingB = Math.max(0, outerSkater.targetDistanceM - outerSkater.distanceM);
  if (Math.abs(remainingA - remainingB) > geometry.lapLengthM * 0.45) {
    return { outcome: 'none', gapM: Number.POSITIVE_INFINITY, penaltySec: 0, yieldSuggested: false };
  }

  const gapM = cyclicSDistance(
    innerSkater.sAlongOval,
    outerSkater.sAlongOval,
    geometry.lapLengthM
  );

  const yieldSuggested = gapM <= CROSSOVER_PRIORITY_OVERLAP_M * 2;
  if (gapM > CROSSOVER_PRIORITY_OVERLAP_M + 1e-9) {
    return { outcome: 'none', gapM, penaltySec: 0, yieldSuggested };
  }

  const obsWarnings =
    priorObstructionWarnings ??
    Math.max(0, innerSkater.warnings - (innerSkater.falseStarts > 0 ? 1 : 0));

  if (gapM <= 0.5 || obsWarnings >= 1) {
    return {
      outcome: 'dq',
      gapM,
      penaltySec: 0,
      yieldSuggested: true,
    };
  }

  return {
    outcome: 'penalty',
    gapM,
    penaltySec: CROSSOVER_OBSTRUCTION_PENALTY_SEC,
    yieldSuggested: true,
  };
}

export function shouldDqOnMissedCrossover(): boolean {
  return CROSSOVER_MISSED_DQ;
}
