import type { IceHardness, PaceMode } from '../types/domain';

// Start & False Start (ISU Rules)
export const START_MIN_REACTION_SEC = 0.100;
export const START_HOLD_MIN_SEC = 1.0;
export const START_HOLD_MAX_SEC = 1.5;
export const START_MARKS_DURATION_SEC = 0.9;
export const START_READY_DURATION_SEC = 0.8;
export const FALSE_START_WARNING_LIMIT = 1;
export const IDEAL_REACTION_MIN_SEC = 0.100;
export const IDEAL_REACTION_MAX_SEC = 0.145;

// Push Rhythm Zone
export const RHYTHM_CYCLE_HZ_BASE = 1.35;
export const RHYTHM_PERFECT_HALF_WIDTH = 0.08;
export const RHYTHM_GOOD_HALF_WIDTH = 0.20;
export const RHYTHM_PERFECT_MULT = 1.12;
export const RHYTHM_GOOD_MULT = 1.00;
export const RHYTHM_MISS_MULT = 0.74;
export const RHYTHM_MISS_LACTATE_PENALTY = 3.5;

// Pace Modes & Lactate / Heart Rate
export const PACE_MODE_CONFIG: Record<
  PaceMode,
  { powerMult: number; lactateRatePerSec: number; targetHrBpm: number }
> = {
  eco: { powerMult: 0.86, lactateRatePerSec: -2.6, targetHrBpm: 146 },
  cruise: { powerMult: 1.00, lactateRatePerSec: 0.15, targetHrBpm: 170 },
  spurt: { powerMult: 1.18, lactateRatePerSec: 2.80, targetHrBpm: 194 },
};

export const LACTATE_MIN_PCT = 0;
export const LACTATE_MAX_PCT = 100;
export const LACTATE_BONK_THRESHOLD_PCT = 100;
export const LACTATE_BONK_RECOVER_PCT = 80;
export const LACTATE_BONK_SPEED_CAP_RATIO = 0.72;
export const HR_RESTING_BPM = 58;
export const HR_MAX_BPM = 202;

// Slipstream, Curves & Crossovers
export const SLIPSTREAM_MIN_GAP_M = 1.5;
export const SLIPSTREAM_MAX_GAP_M = 8.0;
export const SLIPSTREAM_DRAG_REDUCTION = 0.28;
export const CURVE_BASE_DRIFT_FACTOR = 0.55;
export const CURVE_BLOCK_HIT_THRESHOLD = 0.92;
export const CURVE_BLOCK_PENALTY_SPEED_RATIO = 0.85;
export const CURVE_BLOCK_STUMBLE_SEC = 0.65;
export const CROSSOVER_PRIORITY_OVERLAP_M = 1.5;
export const CROSSOVER_OBSTRUCTION_PENALTY_SEC = 1.5;
export const CROSSOVER_MISSED_DQ = true;

// Tactical Compression
export const TACTICAL_COMPRESSION_MIN_SCALE = 1;
export const TACTICAL_COMPRESSION_DEFAULT_SCALE = 3.5;
export const TACTICAL_COMPRESSION_MAX_SCALE = 4;
export const TACTICAL_CROSSOVER_RESUME_GAP_SEC = 1.5;
export const TACTICAL_FINISH_RESUME_M = 250;

// Physics & Equipment Wear
export const AIR_DENSITY_SEA_LEVEL = 1.225;
export const ALTITUDE_SCALE_HEIGHT_M = 8400;
export const GRAVITY_MS2 = 9.81;

export const ICE_FRICTION_COEFF: Record<IceHardness, number> = {
  soft: 0.0048,
  medium: 0.0038,
  hard: 0.0034,
};

export const ICE_TEMP_OPTIMAL_C = -5.0;
export const BLADE_BEND_MISMATCH_CURVE_PENALTY = 0.08;
export const BLADE_SHARPNESS_WEAR_PER_KM = 3.2;
export const BLUNT_BLADE_MAX_FRICTION_PENALTY = 0.35;
export const EMERGENCY_SHARPEN_GLIDE_BONUS = 0.02;
export const BASE_MAX_SPEED_MS = 15.6;
