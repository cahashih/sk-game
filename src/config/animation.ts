const DEG = Math.PI / 180;

/**
 * The TV lens tracks from ahead on the straight and rises behind the outside
 * shoulder in a bend. Leave frame space in the direction of travel.
 */
export const SIDE_VIEW = {
  anchorX: 0.435,
  finishAnchorX: 0.44,
  anchorFeetY: 0.705,
  skaterHeightRatio: 0.332,
  portraitAnchorX: 0.44,
  portraitAnchorFeetY: 0.72,
  portraitSkaterHeightRatio: 0.21,
  portraitZoomMin: 0.8,
  camHeightM: 2.72,
  camBeyondBoardsM: 8.8,
  yawRad: 27 * DEG,
  zoomMin: 0.77,
  bendYaw: 1.18,
  straightYaw: -1.08,
  bendLiftM: 0.64,
  bendLeadM: 5,
  bendBlendM: 30,
  launchYaw: -1.82,
  launchPullbackM: 35,
  gateLeadM: 21,
  gateExitM: 9,
  gateZoom: 0.84,
  finishZoom: 1.2,
  rangeBackM: 56,
  rangeFwdM: 80,
  farRangeFwdM: 240,
} as const;

/** Chase camera: high behind the skater, looking along the lane. */
export const CHASE_VIEW = {
  backM: 6.5,
  heightM: 3.13,
  portraitHeightM: 2.64,
  rearReachM: 0.53,
  skaterHeightRatio: 0.3,
  portraitSkaterHeightRatio: 0.24,
  feetY: 0.806,
  zoomMin: 0.62,
  rangeBackM: 9,
  rangeFwdM: 85,
} as const;

/** Head-on photo-finish camera: past the line, looking back at the finishers. */
export const FINISH_VIEW = {
  pastLineM: 9,
  latM: 2.75,
  heightM: 1.5,
  skaterHeightRatio: 0.46,
  portraitSkaterHeightRatio: 0.34,
  feetY: 0.84,
  /** Frozen "photo finish" beat before the side-on celebration shot. */
  holdSec: 0.85,
  rangeBackM: 48,
} as const;

export const BOARD_HEIGHT_M = 1.0;
export const LUNGE_DISTANCE_M = 15;
export const MIN_DEPTH_M = 0.7;
export const SAMPLE_STEP_M = 1.25;
export const FAR_SAMPLE_STEP_M = 5;
/** Apparent distance of the opposite side of the oval: where the panorama meets the ground. */
export const FAR_STANDS_DEPTH_M = 70;
/** Rivals further than this along the track are covered by the duel strip, not the lens. */
export const AUTO_ZOOM_MAX_GAP_M = 40;

/** Radius of the rhythm dial, in metres on the ice. */
export const RING_RADIUS_M = 1.55;
/** The dial is centred slightly ahead of the skates, as on the approved frames. */
export const RING_LEAD_M = 0.5;
/** Lifetime of the white photo-finish flash. */
export const FINISH_FLASH_SEC = 0.85;
export const MAX_SPRAY_PARTICLES = 70;
/** Fallback-figure scale that maps onto the slipstream ribbons' nominal stroke weight. */
export const RIBBON_SCALE_REF = 2.7;

export const FINISH_HOLD_MS = 2100;
export const FLASH_SEC = 0.45;
export const PUSH_FEEDBACK_SEC = 0.95;
export const HUD_HINT = { startSec: 0.9, rhythmSec: 3, warningSec: 3.2 } as const;
export const MAX_FRAME_SEC = 0.05;
// Keep race time on slow devices down to 10 fps. Physics still subdivides
// these frames and visibility pauses never accumulate any catch-up.
export const MAX_RACE_FRAME_SEC = 0.1;
export const STEER_THRESHOLD_PX = 18;
export const START_RUN_DISTANCE_M = 40;
export const TUCK_GLIDE_SHARE = 0.55;
export const BOOST_BURST_SEC = 0.7;
export const STRIDE = {
  minHz: 0.62,
  maxHz: 1.42,
  speedGain: 0.009,
  launchHz: 1.32,
  launchDistance: 24,
  releaseDistance: 0.58,
  rollRad: 0.045,
  leanRate: 8,
  // At the two green windows (0.25/0.75) a leg is driving into extension.
  pushOffset: 0.12,
  syncGain: 6,
  maxCorrectionHz: 0.32,
};
export const CAMERA_DAMPING = { widen: 4.5, tighten: 1.8, finish: 5, heading: 12 };
export const SPRAY = {
  pushCount: 6,
  gravity: 160,
  minSpeed: 8,
  lifeSec: 0.45,
  lifeJitter: 0.2,
  rate: 45,
  referenceHeight: 76,
  speed: 18,
  spread: 25,
  lift: 14,
};
export const ART_TIMEOUT_MS = 2500;

// Dimensions in metres, phase in full left/right cycles.
export const SKATING_POSE = {
  thigh: 0.455,
  shin: 0.44,
  hipHalfWidth: 0.088,
  ankle: 0.112,
  blade: 0.426,
  shoulderHalfWidth: 0.18,
  contact: 0.54,
  glide: 0.17,
  recoveryLift: 0.165,
  transfer: 0.155,
  turnBank: 0.44,
  turnCross: 0.32,
  finishReachM: 3.8,
  burstDecay: 5,
  pushDecay: 8,
  readyScale: 1.17,
  chaseScale: 1.33,
};

export const BROADCAST = {
  bodyFollow: { gain: 0.78, maxWidth: 0.082, leadOutM: 32, shoulderTravelM: 0.11 },
  packOpening: {
    holdM: 3,
    fadeM: 25,
    yaw: -1.32,
    distanceM: 10,
    anchor: 0.64,
    portrait: 0.78,
    scale: 0.73,
  },
  lowHeight: 0.91,
  lowZoom: 1.24,
  lowZoomMin: 1,
  thumbDeckPx: 250,
  portraitFeetMax: 0.69,
  portraitFeetMin: 0.6,
  detailedFieldSize: 3,
  lowDistanceM: 14.5,
  lowYaw: 1.25,
  // Screen-space separation in mean skater heights, depth in metres.
  foreground: { clear: 0.94, covered: 0.27, opacity: 0.24, depthM: 1 },
  chaseZoom: 1.09,
  autoStartM: 39,
  autoFinishM: 56,
  enterCurveM: 7,
  leaveCurveM: 5,
  changeSec: 0.22,
  speedZoom: 0.054,
  speedRef: 15,
  blurThreshold: 0.65,
  blurAlpha: 0.19,
  blurReachPx: 3.2,
  reaction: 3.2,
  trailPeriodSec: 0.032,
  trailLifeSec: 1.18,
  maxTrailGapM: 3.5,
  replayClearancePx: 177,
  replaySec: 3.6,
  replayStepSec: 1 / 35,
  replaySpeed: 0.45,
  replayStartM: 95,
} as const;
