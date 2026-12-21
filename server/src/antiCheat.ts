import { GHOST_MAX_BYTES } from '../../src/engine/ghostRecorder';
import type { DistanceId, GhostRun } from '../../src/types/domain';

const MIN_VALID_TIME_SEC: Record<DistanceId, number> = {
  '500m': 30.0,
  '1000m': 60.0,
  '1500m': 92.0,
  '3000m': 195.0,
  '5000m': 330.0,
  '10000m': 690.0,
  mass_start: 140.0,
  team_pursuit: 140.0,
};

const MAX_TIME_SCALE_BY_DIST: Record<DistanceId, number> = {
  '500m': 1.2,
  '1000m': 1.5,
  '1500m': 3.8,
  '3000m': 4.1,
  '5000m': 4.1,
  '10000m': 4.1,
  mass_start: 4.1,
  team_pursuit: 4.1,
};

export interface FinishValidationInput {
  eventStadiumId: string;
  eventDistanceId: DistanceId;
  eventLapLengthM: number;
  eventEndsAt: number;
  attemptStartedAt: number;
  nowMs: number;
  disqualified: boolean;
  finishTimeSec: number | null;
  splitsSec?: number[];
  ghostRun?: GhostRun | null;
  enforceWallClock?: boolean;
}

export interface FinishValidationResult {
  ok: boolean;
  reason?: string;
}

export function validateEventFinish(input: FinishValidationInput): FinishValidationResult {
  // Grace window of 2 minutes for runs started before timer closed
  if (input.nowMs > input.eventEndsAt + 120_000) {
    return { ok: false, reason: 'event_closed' };
  }

  if (input.disqualified) {
    return { ok: true };
  }

  const timeSec = input.finishTimeSec;
  if (typeof timeSec !== 'number' || !Number.isFinite(timeSec) || timeSec <= 0) {
    return { ok: false, reason: 'invalid_time' };
  }

  const baseMin = MIN_VALID_TIME_SEC[input.eventDistanceId] ?? 25;
  const minTime =
    input.eventDistanceId === 'mass_start' || input.eventDistanceId === 'team_pursuit'
      ? baseMin * (input.eventLapLengthM / 400)
      : baseMin;

  if (timeSec < minTime || timeSec > 1800) {
    return { ok: false, reason: 'impossible_time' };
  }

  if (input.enforceWallClock !== false) {
    const elapsedSec = (input.nowMs - input.attemptStartedAt) / 1000;
    const maxScale = MAX_TIME_SCALE_BY_DIST[input.eventDistanceId] ?? 4.1;
    const minWallClock = Math.max(4, timeSec / maxScale - 2.0);
    if (elapsedSec < minWallClock) {
      return { ok: false, reason: 'wall_clock_mismatch' };
    }
  }

  if (Array.isArray(input.splitsSec) && input.splitsSec.length > 0) {
    let prev = -0.01;
    for (const s of input.splitsSec) {
      if (typeof s !== 'number' || !Number.isFinite(s) || s < prev) {
        return { ok: false, reason: 'invalid_splits' };
      }
      prev = s;
    }
    const lastSplit = input.splitsSec[input.splitsSec.length - 1];
    if (Math.abs(lastSplit - timeSec) > 0.35) {
      return { ok: false, reason: 'splits_time_mismatch' };
    }
  }

  if (input.ghostRun) {
    const g = input.ghostRun;
    if (
      g.v !== 1 ||
      g.stadiumId !== input.eventStadiumId ||
      g.distanceId !== input.eventDistanceId ||
      !Array.isArray(g.samples) ||
      g.samples.length === 0
    ) {
      return { ok: false, reason: 'invalid_ghost_meta' };
    }
    if (Math.abs(g.finishTimeCs / 100 - timeSec) > 0.35) {
      return { ok: false, reason: 'ghost_time_mismatch' };
    }
    const serialized = JSON.stringify(g);
    if (Buffer.byteLength(serialized, 'utf8') > GHOST_MAX_BYTES) {
      return { ok: false, reason: 'ghost_too_large' };
    }
  }

  return { ok: true };
}
