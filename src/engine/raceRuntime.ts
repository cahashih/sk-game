import type {
  GhostRun,
  LaneId,
  RaceInputState,
  RaceSimEvent,
  RaceSimulationState,
  RaceSkaterState,
  SkaterProfile,
  StadiumConfig,
} from '../types/domain';
import { InitialZoneCrossoverOverride } from './trackGeometry';

export interface SkaterRuntimeMeta {
  startS: number;
  finishLineS: number;
  canonicalTotalS: number;
  coveredCanonicalS: number;
  crossoverPasses: number;
  inCrossoverNow: boolean;
  pass1RemainingRatio: number | null;
  mustSwapPass: boolean;
  initialZoneOverride?: InitialZoneCrossoverOverride;
  completedPassIndex: number;
  isSwappingLanes: boolean;
  targetLaneBaseM: number;
  penaltyTimeSec: number;
  obstructionWarnings: number;
  lastPushClockSec: number;
  lastPushImpulseMult: number;
  lastPushImpulseTimerSec: number;
  launchQuality: number;
  launchTaps: number;
  liveFalseStartLockSec?: number;
  turnLocked: boolean;
  missedTurn: boolean;
  fallRemaining: number;
  fallCause?: 'trip' | 'knockdown';
  aiTripCount: number;
  boosting: boolean;
  boostHeat: number;
  hasLaunched: boolean;
  lastRotationClockSec: number;
  rotationDropTimerSec: number;
  rotationSurgeTimerSec: number;
}

export interface InternalSimMeta {
  seed: number;
  rngState: number;
  exactClockSec: number;
  stadium: StadiumConfig;
  hasEmergencySharpen: boolean;
  ghostRun: GhostRun | null;
  skaterProfiles: Record<string, SkaterProfile>;
  skaterRuntime: Record<string, SkaterRuntimeMeta>;
  rhythmPhase: number;
  bellLapEmitted: boolean;
  photofinishEmitted: boolean;
  intermediateSprintLaps: number[];
  sprintRankCounterByLap: Record<number, number>;
  finishRankCounter: number;
}

export interface InternalRaceSimulationState extends RaceSimulationState {
  _internal: InternalSimMeta;
}

export function roundToCentisecond(sec: number): number {
  return Math.round(sec * 100) / 100;
}

export function oppositeLane(lane: LaneId): LaneId {
  return lane === 'inner' ? 'outer' : 'inner';
}

/** Private mutable copy for a single step. No writes may reach the input snapshot. */
export interface RaceStep {
  state: InternalRaceSimulationState;
  skaters: RaceSkaterState[];
  runtime: InternalSimMeta['skaterRuntime'];
  events: RaceSimEvent[];
  playerIdx: number;
  input: RaceInputState;
  exactClockSec: number;
  rngState: number;
}
