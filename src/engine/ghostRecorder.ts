import type { DistanceId, GhostRun, RaceSimulationState } from '../types/domain';

export const GHOST_MAX_BYTES = 4096;
export const GHOST_SAMPLE_HZ = 2;
const GHOST_MAX_SAMPLES_BUDGET = 750;

export interface GhostRecordingMeta {
  playerName: string;
  stadiumId: string;
  distanceId: DistanceId;
  lapLengthM: number;
}

export interface GhostBuffer {
  meta: GhostRecordingMeta;
  sampleIntervalSec: number;
  lastSampleTimeSec: number;
  lastSampleDistanceM: number;
  deltasDm: number[];
}

export function createGhostBuffer(meta: GhostRecordingMeta): GhostBuffer {
  return {
    meta,
    sampleIntervalSec: 1 / GHOST_SAMPLE_HZ,
    lastSampleTimeSec: 0,
    lastSampleDistanceM: 0,
    deltasDm: [],
  };
}

export function recordGhostStep(
  buffer: GhostBuffer,
  state: RaceSimulationState
): GhostBuffer {
  if (state.phase !== 'running' && state.phase !== 'photofinish') {
    return buffer;
  }

  const player = state.skaters.find((s) => s.isPlayer);
  if (!player) return buffer;

  if (state.raceClockSec - buffer.lastSampleTimeSec < buffer.sampleIntervalSec - 1e-6) {
    return buffer;
  }

  const nextDeltas = [...buffer.deltasDm];
  let lastT = buffer.lastSampleTimeSec;
  let lastD = buffer.lastSampleDistanceM;

  // Catch up cleanly across tactical compression steps
  const elapsed = state.raceClockSec - lastT;
  const steps = Math.max(1, Math.floor(elapsed / buffer.sampleIntervalSec));
  const distPerStep = (player.distanceM - lastD) / steps;

  for (let i = 0; i < steps; i += 1) {
    const targetDist = lastD + distPerStep;
    const targetDm = Math.round(targetDist * 10);
    const prevDm = Math.round(lastD * 10);
    const deltaDm = Math.max(0, targetDm - prevDm);
    nextDeltas.push(deltaDm);
    lastT += buffer.sampleIntervalSec;
    lastD = prevDm / 10 + deltaDm / 10;
  }

  return {
    ...buffer,
    lastSampleTimeSec: lastT,
    lastSampleDistanceM: lastD,
    deltasDm: nextDeltas,
  };
}

export function getGhostByteSize(ghost: GhostRun): number {
  const json = JSON.stringify(ghost);
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(json).length;
  }
  return Buffer.byteLength(json, 'utf8');
}

function downsampleDeltas(deltasDm: number[], maxSamples: number): number[] {
  if (deltasDm.length <= maxSamples) return deltasDm;
  const totalDistDm = deltasDm.reduce((acc, v) => acc + v, 0);
  const result: number[] = [];
  let prevCumDm = 0;

  // Re-sample cumulative curve uniformly into maxSamples buckets
  const cumDm: number[] = new Array(deltasDm.length + 1);
  cumDm[0] = 0;
  for (let i = 0; i < deltasDm.length; i += 1) {
    cumDm[i + 1] = cumDm[i] + deltasDm[i];
  }

  for (let i = 1; i <= maxSamples; i += 1) {
    const pos = (i / maxSamples) * deltasDm.length;
    const lo = Math.floor(pos);
    const hi = Math.min(deltasDm.length, lo + 1);
    const frac = pos - lo;
    const interpCum = Math.round(cumDm[lo] + (cumDm[hi] - cumDm[lo]) * frac);
    const delta = Math.max(0, interpCum - prevCumDm);
    result.push(delta);
    prevCumDm += delta;
  }

  if (result.length > 0 && prevCumDm !== totalDistDm) {
    result[result.length - 1] = Math.max(
      0,
      result[result.length - 1] + (totalDistDm - prevCumDm)
    );
  }
  return result;
}

export function finalizeGhostRun(
  buffer: GhostBuffer,
  finishTimeSec: number,
  splitsSec: number[],
  finalDistanceM?: number
): GhostRun {
  const finishTimeCs = Math.max(1, Math.round(finishTimeSec * 100));
  const splitsCs = splitsSec.map((s) => Math.max(0, Math.round(s * 100)));

  let samples = [...buffer.deltasDm];
  if (finalDistanceM !== undefined) {
    const recordedDm = samples.reduce((acc, v) => acc + v, 0);
    const targetDm = Math.round(finalDistanceM * 10);
    if (targetDm > recordedDm) {
      samples.push(targetDm - recordedDm);
    }
  }
  if (samples.length === 0) {
    samples = [0];
  }

  if (samples.length > GHOST_MAX_SAMPLES_BUDGET) {
    samples = downsampleDeltas(samples, GHOST_MAX_SAMPLES_BUDGET);
  }

  let playerName = buffer.meta.playerName.slice(0, 32);
  let ghost: GhostRun = {
    v: 1,
    playerName,
    stadiumId: buffer.meta.stadiumId,
    distanceId: buffer.meta.distanceId,
    lapLengthM: Math.round(buffer.meta.lapLengthM * 100) / 100,
    finishTimeCs,
    splitsCs,
    samples,
  };

  // Adaptive size guard strictly guaranteeing <= 4096 bytes even for very long 10,000m runs
  let budget = samples.length;
  while (getGhostByteSize(ghost) > GHOST_MAX_BYTES && budget > 20) {
    budget = Math.max(20, Math.floor(budget * 0.72));
    samples = downsampleDeltas(samples, budget);
    ghost = { ...ghost, samples };
  }

  if (getGhostByteSize(ghost) > GHOST_MAX_BYTES && playerName.length > 8) {
    playerName = playerName.slice(0, 8);
    ghost = { ...ghost, playerName };
  }

  return ghost;
}

export function interpolateGhostDistanceAtTime(
  ghost: GhostRun,
  timeSec: number
): number {
  if (timeSec <= 0 || ghost.samples.length === 0) return 0;
  const totalTimeSec = ghost.finishTimeCs / 100;
  if (totalTimeSec <= 0) return 0;

  const totalDm = ghost.samples.reduce((acc, v) => acc + v, 0);
  if (timeSec >= totalTimeSec) {
    return totalDm / 10;
  }

  const n = ghost.samples.length;
  const sampleDt = totalTimeSec / n;
  const exactIndex = timeSec / sampleDt;
  const idx = Math.min(n - 1, Math.floor(exactIndex));
  const frac = exactIndex - idx;

  let cumBeforeDm = 0;
  for (let i = 0; i < idx; i += 1) {
    cumBeforeDm += ghost.samples[i];
  }
  const deltaDm = ghost.samples[idx] ?? 0;
  return (cumBeforeDm + deltaDm * frac) / 10;
}

export function computeGhostDeltaSec(
  ghost: GhostRun,
  playerDistanceM: number,
  playerElapsedSec: number,
  currentSpeedMs: number
): number {
  const ghostDistAtNow = interpolateGhostDistanceAtTime(ghost, playerElapsedSec);
  const diffM = ghostDistAtNow - playerDistanceM;
  const effectiveSpeed = Math.max(4.0, currentSpeedMs);
  // Negative means player is ahead of ghost; positive means player is behind
  return Math.round((diffM / effectiveSpeed) * 100) / 100;
}
