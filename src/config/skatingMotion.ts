/** Ratios relative to the standard suit and skeleton. */
export const TECHNIQUES = {
  allround: { cadence: 1, stride: 1, sweep: 1, build: 1, height: 1, drop: 0 },
  sprint: { cadence: 1.083, stride: 0.94, sweep: 1.14, build: 1.09, height: 0.977, drop: -0.018 },
  distance: { cadence: 0.912, stride: 1.08, sweep: 0.77, build: 0.95, height: 1.045, drop: 0.026 },
  precision: { cadence: 0.968, stride: 0.995, sweep: 0.72, build: 0.99, height: 1.012, drop: 0.014 },
  power: { cadence: 0.935, stride: 1.12, sweep: 1.16, build: 1.13, height: 1.035, drop: 0.008 },
};
export type Technique = keyof typeof TECHNIQUES;
export const PACK_STYLES: Technique[] = ['allround', 'sprint', 'distance', 'precision', 'power'];
export const MOTION = {
  gravity: 9.81,
  maxBank: 0.83,
  bankResponse: 5.2,
  fatigueResponse: 2.4,
  maxTuckRate: 4.8,
  armSettleTurn: 0.8,
  driveStart: 0.19,
  toeRelease: 0.445,
  clapAngle: 0.28,
  springEnd: 0.27,
  edgeLimit: 0.64,
  startStepsM: 6,
  settlingSec: 0.72,
  coastSec: 1.04,
  coastSpeed: 6.5,
};
