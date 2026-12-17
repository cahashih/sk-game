export const MASS_START_SPRINT_POINTS = [3, 2, 1] as const;
export const MASS_START_FINISH_POINTS = [60, 40, 20, 10, 6, 3] as const;
export const TEAM_PURSUIT_ROTATION_COOLDOWN_SEC = 2.0;
export const TEAM_PURSUIT_ROTATION_DURATION_SEC = 1.6;

export const MAX_SUBSTEP_SEC = 0.05;
export const FINISH_ESTIMATE_MIN_MS = 4;
export const AI_PACING = {
  ceiling: 86,
  short: { recover: 70, stop: 82 },
  km: { finishM: 350, recover: 66, stop: 82, rest: 78, attack: 68 },
  mass: { openingAttackM: 85, sprintProgress: 0.72, recover: 62, restart: 60, stop: 82, attack: 66 },
  team: {
    leaderGap: 0.6,
    recover: 60,
    leadRecover: 58,
    leadRest: 72,
    dragGap: 1.2,
    stop: 80,
    rest: 76,
    catchGap: 4.5,
    catchLimit: 70,
    attackGap: 3.2,
    attack: 72,
  },
  long: { finishM: 300, recover: 60, stop: 80, rest: 74, attack: 66 },
};
export const START = {
  womenMultiplier: 0.935,
  speed: 2.6,
  explosive: 3.8,
  autoQuality: 0.72,
  aiQuality: 0.95,
  aiDelay: 0.14,
  aiStep: 0.025,
  impulseSec: 0.55,
  autoImpulseSec: 0.4,
};
export const SKATING = {
  missSec: 0.55,
  pushSec: 0.75,
  rotationDrop: 0.84,
  rotationSurge: 1.07,
  stumble: 0.65,
  aiTurn: -0.32,
  laneSnapM: 0.05,
};

export const FIELD = {
  packStrength: 0.94,
  packSpread: 0.035,
  packSpacing: 0.45,
  edge: 0.3,
  teamStrength: 0.98,
  teamSpread: 0.01,
  teamSpacing: 1.8,
  rotateAt: 65,
  rotateMinM: 150,
  rotateWaitSec: 6,
  swapProgress: 0.35,
  swapSec: 1.1,
  maxLevel: 25,
  statWeight: 0.92,
  tierWeight: 0.45,
  gearLevel: 2,
  gearBonus: 0.015,
  form: 2,
  fatigue: 10,
  sharpness: 96,
};
