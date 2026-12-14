import {
  AUTO_ZOOM_MAX_GAP_M,
  CHASE_VIEW,
  FAR_SAMPLE_STEP_M,
  FAR_STANDS_DEPTH_M,
  FINISH_VIEW,
  LUNGE_DISTANCE_M,
  SAMPLE_STEP_M,
  SIDE_VIEW,
} from '../config/animation';
import { DISTANCES_CONFIG } from '../config/distances';
import { forwardSDistance, projectOvalPosition } from '../engine/trackGeometry';
import type { RaceSimulationState, RaceSkaterState, TrackGeometry } from '../types/domain';
import { SKATER_HEIGHT_M } from './SkaterPainter';

export type ActiveCameraMode = 'tv_oval' | 'chase_cam' | 'photofinish';

/** Camera shots: the three gameplay modes plus the frozen photo-finish beat. */
export type Shot = ActiveCameraMode | 'head-on';

export {
  AUTO_ZOOM_MAX_GAP_M,
  BOARD_HEIGHT_M,
  CHASE_VIEW,
  FAR_SAMPLE_STEP_M,
  FAR_STANDS_DEPTH_M,
  FINISH_VIEW,
  LUNGE_DISTANCE_M,
  MIN_DEPTH_M,
  SAMPLE_STEP_M,
  SIDE_VIEW,
} from '../config/animation';
export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/* ---------------------------------------------------------------------------------------------
   Geometry
   ------------------------------------------------------------------------------------------ */
export interface SceneCamera {
  ex: number;
  ey: number;
  hz: number;
  /** Forward unit vector on the ice plane (depth axis) and the screen-right vector. */
  fx: number;
  fy: number;
  rx: number;
  ry: number;
  focal: number;
  /** Screen x of the depth axis and screen y of the horizon line. */
  ox: number;
  oy: number;
}

export interface ProjPoint {
  x: number;
  y: number;
  depth: number;
  pxPerM: number;
}

/** One sample along the track: inner-line point plus the local frame. */
export interface TrackSample {
  s: number;
  x: number;
  y: number;
  /** Unit heading (direction of travel). */
  hx: number;
  hy: number;
  /** Outward unit vector (right of travel) — lateral offsets grow along it. */
  ox: number;
  oy: number;
  isCurve: boolean;
}

/** Screen-right = forward × up for a z-up world. */
export function makeCamera(ex: number, ey: number, hz: number, fx0: number, fy0: number): SceneCamera {
  const len = Math.hypot(fx0, fy0) || 1;
  const fx = fx0 / len;
  const fy = fy0 / len;
  return { ex, ey, hz, fx, fy, rx: fy, ry: -fx, focal: 1, ox: 0, oy: 0 };
}

export function project(cam: SceneCamera, wx: number, wy: number, wz = 0): ProjPoint {
  const dx = wx - cam.ex;
  const dy = wy - cam.ey;
  const depth = dx * cam.fx + dy * cam.fy;
  const safeDepth = depth <= 0.05 ? 0.05 : depth;
  return {
    x: cam.ox + (cam.focal * (dx * cam.rx + dy * cam.ry)) / safeDepth,
    y: cam.oy + (cam.focal * (cam.hz - wz)) / safeDepth,
    depth,
    pxPerM: cam.focal / safeDepth,
  };
}

export function sampleTrack(geometry: TrackGeometry, s: number): TrackSample {
  const base = projectOvalPosition(geometry, s, 0);
  const hx = Math.cos(base.headingRad);
  const hy = Math.sin(base.headingRad);
  return { s, x: base.x, y: base.y, hx, hy, ox: hy, oy: -hx, isCurve: base.isCurve };
}

/** Projects the point `latM` outward of a sample, `wz` metres above the ice. */
export function projectSample(cam: SceneCamera, t: TrackSample, latM: number, wz = 0): ProjPoint {
  return project(cam, t.x + t.ox * latM, t.y + t.oy * latM, wz);
}

/**
 * Direction a moving point travels across the screen (sign of the x velocity of its
 * projection): skaters on the skater's own straight glide towards the right edge of
 * the frame, skaters on the opposite straight glide the other way, as with any fixed
 * camera. Sprites are mirrored to match.
 */
export function screenMotionSign(cam: SceneCamera, x: number, y: number, headingRad: number): 1 | -1 {
  const vx = Math.cos(headingRad);
  const vy = Math.sin(headingRad);
  const dx = x - cam.ex;
  const dy = y - cam.ey;
  const depth = dx * cam.fx + dy * cam.fy;
  const lateral = dx * cam.rx + dy * cam.ry;
  const num = (vx * cam.rx + vy * cam.ry) * depth - lateral * (vx * cam.fx + vy * cam.fy);
  return num >= 0 ? 1 : -1;
}

export { isPreStart } from './skaterAnimation';
/** Lateral offset of the outer dasher board for a lane width. */
export function outerBoardLat(laneW: number): number {
  return laneW * 1.5 + 0.5;
}

/** Every copy of a lap position (`s + k·lapLength`) that falls inside a range. */
export function lapShiftsNear(s: number, sLo: number, sHi: number, lapL: number): number[] {
  const out: number[] = [];
  for (let k = -1; k <= 1; k += 1) {
    const v = s + k * lapL;
    if (v >= sLo && v <= sHi) out.push(v);
  }
  return out;
}

export interface TrackRange {
  samples: TrackSample[];
  /** Ends of the finely sampled stretch the shot is composed of. */
  sLo: number;
  sHi: number;
}

/**
 * Samples the stretch of track that the shot can see, in travel order. Side shots
 * continue with coarse samples far ahead, so the receding track never ends in frame.
 */
export function sampleTrackRange(shot: Shot, geometry: TrackGeometry, playerS: number): TrackRange {
  const out: TrackSample[] = [];
  const push = (sFrom: number, sTo: number, stepM: number): void => {
    for (let s = sFrom; s <= sTo + 1e-6; s += stepM) out.push(sampleTrack(geometry, s));
  };

  if (shot === 'head-on') {
    const sHi = FINISH_VIEW.pastLineM;
    push(sHi - FINISH_VIEW.rangeBackM, sHi, SAMPLE_STEP_M);
    return { samples: out, sLo: sHi - FINISH_VIEW.rangeBackM, sHi };
  }
  if (shot === 'chase_cam') {
    push(playerS - CHASE_VIEW.rangeBackM, playerS + CHASE_VIEW.rangeFwdM, SAMPLE_STEP_M);
    return {
      samples: out,
      sLo: playerS - CHASE_VIEW.rangeBackM,
      sHi: playerS + CHASE_VIEW.rangeFwdM,
    };
  }
  push(playerS - SIDE_VIEW.rangeBackM, playerS + SIDE_VIEW.rangeFwdM, SAMPLE_STEP_M);
  push(
    playerS + SIDE_VIEW.rangeFwdM + FAR_SAMPLE_STEP_M,
    playerS + SIDE_VIEW.farRangeFwdM,
    FAR_SAMPLE_STEP_M
  );
  return {
    samples: out,
    sLo: playerS - SIDE_VIEW.rangeBackM,
    sHi: playerS + SIDE_VIEW.rangeFwdM,
  };
}

/* ---------------------------------------------------------------------------------------------
   Mode & camera rigs
   ------------------------------------------------------------------------------------------ */
export function resolveEffectiveCameraMode(
  state: RaceSimulationState,
  player: RaceSkaterState | undefined
): ActiveCameraMode {
  const distCfg = DISTANCES_CONFIG[state.distanceId];
  const nearFinish =
    player != null &&
    player.targetDistanceM - player.distanceM <= LUNGE_DISTANCE_M &&
    (state.phase === 'running' || state.phase === 'photofinish' || state.phase === 'finished');

  if (state.phase === 'photofinish' || state.phase === 'finished' || nearFinish) {
    return 'photofinish';
  }
  if (state.cameraPref === 'chase_cam' && distCfg.supportsChaseCam) {
    return 'chase_cam';
  }
  return 'tv_oval';
}

/** A camera rig plus the screen lines and scale the scenery is laid out against. */
export interface CameraRig {
  cam: SceneCamera;
  /** Screen pixels per metre at the tracked skater's depth (the lens scale). */
  pxPerM: number;
  /** Screen y of the horizon (eye level). */
  horizonY: number;
  /** Screen y where the far boards meet the ground: the bottom edge of the panorama. */
  farBoardsY: number;
}

export const isPortrait = (width: number, height: number): boolean => height > width * 1.15;

/** On the track just past the finish line, looking back along the final straight. */
export function buildHeadOnCamera(width: number, height: number, geometry: TrackGeometry): CameraRig {
  const base = projectOvalPosition(geometry, FINISH_VIEW.pastLineM, FINISH_VIEW.latM);
  const cam = makeCamera(
    base.x,
    base.y,
    FINISH_VIEW.heightM,
    -Math.cos(base.headingRad),
    -Math.sin(base.headingRad)
  );
  const depth = FINISH_VIEW.pastLineM;
  const ratio = isPortrait(width, height)
    ? FINISH_VIEW.portraitSkaterHeightRatio
    : FINISH_VIEW.skaterHeightRatio;
  const pxPerM = (ratio * height) / SKATER_HEIGHT_M;
  cam.focal = pxPerM * depth;
  cam.ox = width * 0.5;
  cam.oy = FINISH_VIEW.feetY * height - pxPerM * cam.hz;
  return {
    cam,
    pxPerM,
    horizonY: cam.oy,
    farBoardsY: cam.oy + (cam.focal * cam.hz) / (depth + FINISH_VIEW.rangeBackM),
  };
}

/** High behind the skater, looking along the lane; the skater stays centred. */
export function buildChaseCamera(
  width: number,
  height: number,
  geometry: TrackGeometry,
  playerS: number,
  playerLatM: number,
  zoom: number
): CameraRig {
  const eye = projectOvalPosition(geometry, playerS - CHASE_VIEW.backM, playerLatM);
  const playerPos = projectOvalPosition(geometry, playerS, playerLatM);
  const cam = makeCamera(
    eye.x,
    eye.y,
    CHASE_VIEW.heightM,
    Math.cos(eye.headingRad),
    Math.sin(eye.headingRad)
  );
  const depth = Math.max(1.5, (playerPos.x - cam.ex) * cam.fx + (playerPos.y - cam.ey) * cam.fy);
  const ratio = isPortrait(width, height)
    ? CHASE_VIEW.portraitSkaterHeightRatio
    : CHASE_VIEW.skaterHeightRatio;
  const pxPerM = ((ratio * height) / SKATER_HEIGHT_M) * zoom;
  const lateral = (playerPos.x - cam.ex) * cam.rx + (playerPos.y - cam.ey) * cam.ry;
  cam.focal = pxPerM * depth;
  cam.ox = width * 0.5 - (cam.focal * lateral) / depth;
  cam.oy = CHASE_VIEW.feetY * height - pxPerM * cam.hz;
  return {
    cam,
    pxPerM,
    horizonY: cam.oy,
    farBoardsY: cam.oy + (cam.focal * cam.hz) / (depth + CHASE_VIEW.rangeFwdM),
  };
}

/** Lens-to-skater distance of the broadcast camera for a skater in the outer lane. */
export function sideReferenceDepth(geometry: TrackGeometry): number {
  const laneW = geometry.laneWidthM;
  return (outerBoardLat(laneW) + SIDE_VIEW.camBeyondBoardsM - laneW) * Math.cos(SIDE_VIEW.yawRad);
}

/**
 * Broadcast camera: looks across the track from just outside the boards, yawed along
 * the travel. The lens follows the skater so he keeps his size in the frame; zooming
 * is about the frame centre, so zooming out to keep a distant rival in view pulls the
 * skater towards the middle, like a real TV zoom.
 */
export function buildSideCamera(
  width: number,
  height: number,
  geometry: TrackGeometry,
  playerS: number,
  playerLatM: number,
  zoom: number,
  anchorX: number,
  /** +1: yawed forward along the travel, −1: yawed back along it. */
  yawSign: number
): CameraRig {
  const portrait = isPortrait(width, height);
  const frame = sampleTrack(geometry, playerS);
  const playerPos = projectOvalPosition(geometry, playerS, playerLatM);
  const cosYaw = Math.cos(SIDE_VIEW.yawRad * yawSign);
  const sinYaw = Math.sin(SIDE_VIEW.yawRad * yawSign);
  const camLatM = outerBoardLat(geometry.laneWidthM) + SIDE_VIEW.camBeyondBoardsM;
  const cam = makeCamera(
    frame.x + frame.ox * camLatM,
    frame.y + frame.oy * camLatM,
    SIDE_VIEW.camHeightM,
    // Inward, yawed along the track so the ice recedes in a diagonal.
    -frame.ox * cosYaw + frame.hx * sinYaw,
    -frame.oy * cosYaw + frame.hy * sinYaw
  );

  const feetY = portrait ? SIDE_VIEW.portraitAnchorFeetY : SIDE_VIEW.anchorFeetY;
  const pxPerM =
    (((portrait ? SIDE_VIEW.portraitSkaterHeightRatio : SIDE_VIEW.skaterHeightRatio) * height) /
      SKATER_HEIGHT_M) *
    zoom;
  const depth = Math.max(1.5, (playerPos.x - cam.ex) * cam.fx + (playerPos.y - cam.ey) * cam.fy);
  const lateral = (playerPos.x - cam.ex) * cam.rx + (playerPos.y - cam.ey) * cam.ry;
  const horizonFull = feetY * height - (pxPerM / zoom) * cam.hz;

  cam.focal = pxPerM * depth;
  cam.ox = width * 0.5 + (anchorX * width - width * 0.5) * zoom - (cam.focal * lateral) / depth;
  cam.oy = height * 0.5 + (horizonFull - height * 0.5) * zoom;

  // The far boards sit where the opposite side of the oval is for a skater in the
  // outer lane, so the backdrop does not jump when the skater changes lanes.
  const farBoardsY = cam.oy + (pxPerM * sideReferenceDepth(geometry) * cam.hz) / FAR_STANDS_DEPTH_M;
  return { cam, pxPerM, horizonY: cam.oy, farBoardsY };
}

/**
 * Lens zoom that keeps every nearby rival inside the frame: the more a rival is
 * stretched away from the skater along the track, the wider the shot (within limits —
 * the HUD duel strip covers rivals that are too far).
 */
export function computeAutoZoom(
  rig: CameraRig,
  state: RaceSimulationState,
  player: RaceSkaterState,
  width: number,
  height: number,
  zoomCap: number,
  zoomMin: number
): number {
  const geom = state.geometry;
  const lapL = geom.lapLengthM;
  const cam = rig.cam;
  let zoom = zoomCap;

  for (const skater of state.skaters) {
    if (skater === player || skater.disqualReason !== null || skater.finishTimeSec !== null) continue;
    let gap = forwardSDistance(player.sAlongOval, skater.sAlongOval, lapL);
    if (gap > lapL * 0.5) gap -= lapL;
    if (Math.abs(gap) > AUTO_ZOOM_MAX_GAP_M) continue;
    const pos = projectOvalPosition(geom, skater.sAlongOval, skater.lateralOffsetM);
    const dx = pos.x - cam.ex;
    const dy = pos.y - cam.ey;
    const depth = dx * cam.fx + dy * cam.fy;
    // Skaters gliding right past the lens are out of any shot.
    if (depth <= 2.2) continue;
    const lateral = dx * cam.rx + dy * cam.ry;
    const x1 = cam.ox + (cam.focal * lateral) / depth;
    const y1 = cam.oy + (cam.focal * cam.hz) / depth;
    zoom = Math.min(zoom, ((0.5 - 0.07) * width) / Math.max(1, Math.abs(x1 - width * 0.5)));
    if (y1 > height * 0.5) {
      zoom = Math.min(zoom, (0.965 * height - height * 0.5) / Math.max(1, y1 - height * 0.5));
    }
  }
  return clamp(zoom, zoomMin, zoomCap);
}

/** Smooth heading around the tracked skater, preserving the projected feet and focal scale.
 * Rotate by the shortest arc even when the heading wraps across ±π. */
export function dampHeading(
  rig: CameraRig,
  anchor: { x: number; y: number },
  previous: number | null,
  amount: number
): number {
  const camera = rig.cam;
  const target = Math.atan2(camera.fy, camera.fx);
  if (previous === null) return target;
  const delta = target - previous;
  const angle = -(1 - amount) * Math.atan2(Math.sin(delta), Math.cos(delta));
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const dx = camera.ex - anchor.x,
    dy = camera.ey - anchor.y;
  camera.ex = anchor.x + dx * c - dy * s;
  camera.ey = anchor.y + dx * s + dy * c;
  camera.fx = Math.cos(target + angle);
  camera.fy = Math.sin(target + angle);
  camera.rx = camera.fy;
  camera.ry = -camera.fx;
  return target + angle;
}
