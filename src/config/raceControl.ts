/** Player output in percent. The two middle anchors match the legacy pace presets. */
export const POWER = {
  min: 25,
  eco: 45,
  cruise: 70,
  spurt: 100,
  step: 5,
  low: { powerMult: 0.62, lactateRatePerSec: -3.2, targetHrBpm: 124 },
  maxLactateRate: 4.65,
  launchSec: 2.6,
  launchTaps: 4,
  tapIntervalSec: 0.105,
  tapGainMs: 0.64,
  launchBonus: 0.055,
  launchHoldSec: 1.4,
  armRelease: 74,
  bothArms: 90,
  outsideArm: 60,
  launchArmsM: 55,
  armResponse: 5,
} as const;

export const TURN = {
  previewSec: 1.95,
  enterSec: 0.76,
  earlySec: 1.36,
  lateSec: 0.24,
  cutM: -0.99,
  wideM: 1.32,
  lineResponse: 5,
  cutSpeed: 0.79,
  cutDuration: 1.6,
  feedbackSec: 1.2,
  retrySec: 0.24,
  coachTimeScale: 4,
  minSpeed: 6,
  resumeMarginSec: 0.5,
  minRunwayM: 38,
  fallSec: 1.8,
  dropSec: 0.36,
  riseSec: 0.88,
  retainedSpeed: 0.36,
  slideDecel: 0.42,
  maxRoll: 1.26,
} as const;

export const WIND = {
  limit: 4,
  speedPerMs: 0.028,
  glidePerMs: 0.88,
  fatiguePerMs: 0.28,
  calm: 0.3,
  lowReserve: 25,
} as const;

export const RUN_UP = {
  length: 22,
  hz: 1.95,
  kneeLift: 0.105,
  toeOut: 0.42,
  rise: 0.056,
  spray: 3,
  flashSec: 0.32,
} as const;
