import { laneEdges, TRACK_SCENE as T } from '../config/trackScene';
import { COACHES_CONFIG } from '../config/coaches';
import { DISTANCES_CONFIG } from '../config/distances';
import { computeDistanceRaceLayout, normalizeS } from '../engine/trackGeometry';
import type { RacePanoramaId, RaceSimulationState, StadiumConfig } from '../types/domain';
import {
  lapShiftsNear,
  MIN_DEPTH_M,
  projectSample,
  sampleTrack,
  sampleTrackRange,
  type CameraRig,
  type ProjPoint,
  type SceneCamera,
  type Shot,
  type TrackRange,
  type TrackSample,
} from './sceneCamera';
import {
  eachLapCopy,
  fillBand,
  hash01,
  LINE_HZ,
  paintBoardWall,
  paintDashedLine,
  paintLine,
  subSamples,
} from './trackPrimitives';
import { paintProps } from './trackProps';
import { paintInfield } from './infield';
import { isOutdoorsPanorama } from './backdrop';

export { defaultPanorama, isOutdoorsPanorama, paintBackdrop, panoramaPath } from './backdrop';
export { drawGroundSprite, paintProps, RACE_PROP_SOURCES, RACE_PROPS } from './trackProps';
/* ---------------------------------------------------------------------------------------------
   Palettes
   ------------------------------------------------------------------------------------------ */
const RED_LINE = '#c23c43';
export function resolveIceColors(hardness: StadiumConfig['iceHardness']): {
  far: string;
  mid: string;
  near: string;
} {
  if (hardness === 'hard') return { far: '#f6fdff', mid: '#d9f1fd', near: '#aacce0' };
  if (hardness === 'medium') return { far: '#f0faff', mid: '#d3e6ee', near: '#a6c4dc' };
  return { far: '#e9f5fc', mid: '#c6dce9', near: '#9ab6cf' };
}

/* ---------------------------------------------------------------------------------------------
   Track: ice sheet (linear gradient 3 of 3), markings and props
   ------------------------------------------------------------------------------------------ */
export function paintTrack(
  ctx: CanvasRenderingContext2D,
  rig: CameraRig,
  width: number,
  height: number,
  state: RaceSimulationState,
  stadium: StadiumConfig,
  panorama: RacePanoramaId,
  shot: Shot
): TrackSample | undefined {
  const cam = rig.cam;
  const geom = state.geometry;
  const player = state.skaters.find((s) => s.isPlayer) ?? state.skaters[0];
  const range = sampleTrackRange(shot, geom, player.sAlongOval);
  const { samples } = range;
  if (samples.length < 2) return;

  const laneW = geom.laneWidthM;
  const { innerBoard: boardsInner, outerBoard: boardsOuter } = laneEdges(laneW);
  const framed = shot === 'chase_cam' || shot === 'head-on';

  // From the ice, both boards run away from the camera behind the skaters.
  if (framed) {
    paintBoardWall(ctx, cam, samples, boardsOuter);
    paintBoardWall(ctx, cam, samples, boardsInner);
  }

  // (3 of 3) The ice sheet.
  const ice = resolveIceColors(stadium.iceHardness);
  const iceGrad = ctx.createLinearGradient(0, cam.oy, 0, height);
  iceGrad.addColorStop(0, ice.far);
  iceGrad.addColorStop(0.45, ice.mid);
  iceGrad.addColorStop(1, ice.near);
  const iceOuterLat = framed ? boardsOuter : boardsOuter + 10;
  ctx.save();
  ctx.beginPath();
  const horizon = Math.max(0, rig.farBoardsY);
  ctx.rect(0, horizon, width, height - horizon);
  ctx.clip();
  if (!framed && isOutdoorsPanorama(panorama)) paintInfield(ctx, cam, geom, width, height);
  fillBand(ctx, cam, samples, boardsInner, 0, iceOuterLat, 0, iceGrad);

  if (!framed) {
    // Snow banks soften the edge between the racing ice and the infield / apron.
    fillBand(ctx, cam, samples, boardsInner - 0.34, 0, boardsInner, 0, '#f4f9fe');
    fillBand(ctx, cam, samples, boardsInner - 0.07, 0, boardsInner, 0, '#bfd3e4');
    fillBand(ctx, cam, samples, boardsOuter, 0, boardsOuter + 1.2, 0, 'rgba(255, 255, 255, 0.8)');
  }

  paintIceTexture(ctx, cam, state, range, width);
  paintMarkings(ctx, cam, state, range);
  ctx.restore();
  return paintProps(ctx, cam, state, range);
}

/** Skate scratches and snow dust fixed to the ice: they stream past and sell the speed. */
function paintIceTexture(
  ctx: CanvasRenderingContext2D,
  cam: SceneCamera,
  state: RaceSimulationState,
  range: TrackRange,
  width: number
): void {
  const geom = state.geometry;
  const lapL = geom.lapLengthM;
  const { sLo, sHi } = range;
  const inFrame = (pt: ProjPoint): boolean =>
    pt.depth >= MIN_DEPTH_M &&
    pt.x > -40 &&
    pt.x < width + 40 &&
    pt.y > cam.oy - 2 &&
    pt.y < cam.oy + cam.focal * 4;

  // Pairs of diffuse floodlight reflections are tied to the boards.
  const pools = Math.round(lapL / 16);
  for (let i = 0; i < pools; i++) {
    const s = (i * lapL) / pools;
    if (!lapShiftsNear(s, sLo, sHi, lapL).length) continue;
    const light = projectSample(
      cam,
      sampleTrack(geom, s),
      i % 2 === 0 ? 0.37 : geom.laneWidthM + 0.41
    );
    if (!inFrame(light) || light.depth < 2.8) continue;
    ctx.save();
    ctx.translate(light.x, light.y);
    const size = Math.min(width * 0.24, light.pxPerM * 1.86);
    ctx.scale(size, size * 0.41);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, '#ffffff95');
    g.addColorStop(0.33, '#f9ffff57');
    g.addColorStop(1, '#e5ffff00');
    ctx.fillStyle = g;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }

  // Ribbons of shallow, scored ice. Stable world seeds keep the highlights
  // attached to the surface during acceleration, replay and lane changes.
  const segments = Math.ceil(lapL / T.frostPitch);
  const step = lapL / segments;
  ctx.lineCap = 'round';
  ctx.lineWidth = 0.85;
  for (const shade of [0, 1]) {
    ctx.strokeStyle = shade ? 'rgba(255,255,255,.45)' : 'rgba(47,94,137,.115)';
    ctx.beginPath();
    for (let k = Math.floor(sLo / step); k <= sHi / step; k++) {
      const row = ((k % segments) + segments) % segments;
      const a = sampleTrack(geom, k * step);
      const b = sampleTrack(geom, (k + 1) * step);
      for (let j = 0; j < T.frostCount; j++) {
        const seed = row * T.frostCount + j;
        const lat = (hash01(seed * 3.73) * 2.26 - 0.63) * geom.laneWidthM + shade * 0.018;
        const p = projectSample(cam, a, lat);
        const q = projectSample(cam, b, lat + (hash01(seed * 7.1) - 0.5) * 0.75);
        if (p.depth < MIN_DEPTH_M || q.depth < MIN_DEPTH_M || (!inFrame(p) && !inFrame(q)))
          continue;
        const start = hash01(seed * 5.2) * 0.68;
        const end = start + 0.05 + hash01(seed * 2.4) * 0.46;
        ctx.moveTo(p.x + start * (q.x - p.x), p.y + start * (q.y - p.y));
        ctx.lineTo(p.x + end * (q.x - p.x), p.y + end * (q.y - p.y));
      }
    }
    ctx.stroke();
  }
  for (let i = 0; i < 150; i += 1) {
    const lat = -0.3 + hash01(i * 7.7) * 6.1;
    const len = 1.2 + hash01(i * 5.3) * 3.8;
    for (const s of lapShiftsNear(hash01(i * 3.1) * lapL, sLo, sHi, lapL)) {
      const a = projectSample(cam, sampleTrack(geom, s), lat);
      const b = projectSample(cam, sampleTrack(geom, s + len), lat);
      if (!inFrame(a) || !inFrame(b)) continue;
      ctx.strokeStyle = `rgba(255, 255, 255, ${(0.2 + hash01(i * 11.9) * 0.22).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.55, Math.min(1.5, a.pxPerM * 0.012));
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }

  for (let i = 0; i < 80; i += 1) {
    const lat = -0.4 + hash01(i * 4.31 + 1) * 6.6;
    for (const s of lapShiftsNear(hash01(i * 9.13 + 4) * lapL, sLo, sHi, lapL)) {
      const pt = projectSample(cam, sampleTrack(geom, s), lat);
      if (!inFrame(pt)) continue;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, Math.max(0.7, Math.min(1.35, pt.pxPerM * 0.008)), 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** ISU lane lines, start and finish lines and the crossover corridor. */
function paintMarkings(
  ctx: CanvasRenderingContext2D,
  cam: SceneCamera,
  state: RaceSimulationState,
  range: TrackRange
): void {
  const geom = state.geometry;
  const laneW = geom.laneWidthM;
  const lapL = geom.lapLengthM;
  const { samples, sLo, sHi } = range;
  const { inner: lineInner, divider, outer: lineOuter } = laneEdges(laneW);
  paintLine(ctx, cam, samples, lineInner, T.redWidth, RED_LINE);
  paintLine(ctx, cam, samples, lineOuter, T.redWidth, RED_LINE);
  if (DISTANCES_CONFIG[state.distanceId].hasCrossovers) {
    paintDashedLine(ctx, cam, geom, divider, T.dividerWidth, '#c94349', sLo, sHi, 1.5, 1.1);
  } else {
    paintLine(ctx, cam, samples, divider, T.dividerWidth, 'rgba(255,255,255,.62)');
  }

  paintIdealLine(ctx, cam, state, range);

  // Staggered start lines (skipped where a start shares the finish line).
  const layout = computeDistanceRaceLayout(geom, state.distanceId, state.category);
  if (layout.innerStartS !== layout.outerStartS) {
    for (const s of lapShiftsNear(layout.innerStartS, sLo, sHi, lapL)) {
      if (normalizeS(s, lapL) < 0.6) continue;
      fillBand(
        ctx,
        cam,
        subSamples(geom, s - T.redWidth / 2, s + T.redWidth / 2),
        lineInner,
        LINE_HZ,
        divider,
        LINE_HZ,
        RED_LINE
      );
    }
    for (const s of lapShiftsNear(layout.outerStartS, sLo, sHi, lapL)) {
      if (normalizeS(s, lapL) < 0.6) continue;
      fillBand(
        ctx,
        cam,
        subSamples(geom, s - T.redWidth / 2, s + T.redWidth / 2),
        divider,
        LINE_HZ,
        lineOuter,
        LINE_HZ,
        RED_LINE
      );
    }
  }

  // A single timing plane shared with the two photo sensors and gantry.
  for (const s of lapShiftsNear(0, sLo, sHi, lapL)) {
    const stripe = subSamples(geom, s - T.redWidth / 2, s + T.redWidth / 2);
    fillBand(ctx, cam, stripe, lineInner, LINE_HZ, lineOuter, LINE_HZ, RED_LINE);
  }

  paintCrossoverCorridor(ctx, cam, state, range);
}

/** Biomechanic perk: the ideal line through both curves for the skater's lane. */
export function paintIdealLine(
  ctx: CanvasRenderingContext2D,
  cam: SceneCamera,
  state: RaceSimulationState,
  range: TrackRange
): void {
  const headCoach = COACHES_CONFIG[state.activeCoachId];
  const assistantCoach = state.assistantCoachId ? COACHES_CONFIG[state.assistantCoachId] : null;
  if (!headCoach?.hasIdealLineOverlay && !assistantCoach?.hasIdealLineOverlay) return;

  const geom = state.geometry;
  const player = state.skaters.find((s) => s.isPlayer) ?? state.skaters[0];
  const baseLat = player.lane === 'outer' ? geom.laneWidthM : 0;
  const { curveM, straightM } = geom.segmentLengthS;
  for (const curveStart of [0, curveM + straightM]) {
    eachLapCopy(curveStart, curveM, range.sLo, range.sHi, geom.lapLengthM, (fromS, toS) => {
      paintDashedLine(
        ctx,
        cam,
        geom,
        baseLat - 0.2,
        T.redWidth,
        'rgba(52, 211, 153, 0.92)',
        fromS,
        toS,
        1.2,
        1.0
      );
    });
  }
}

export function paintCrossoverCorridor(
  ctx: CanvasRenderingContext2D,
  cam: SceneCamera,
  state: RaceSimulationState,
  range: TrackRange
): void {
  const geom = state.geometry;
  const distCfg = DISTANCES_CONFIG[state.distanceId];
  if (!distCfg.hasCrossovers) return;
  const isActive = state.mustSwapThisStraight;
  const isOmittedRule =
    distCfg.omitFirstStraightCrossover &&
    !state.mustSwapThisStraight &&
    state.crossoverCompletedForLap === 0;
  if (!isActive && !isOmittedRule) return;

  const laneW = geom.laneWidthM;
  const { sLo, sHi } = range;
  const { startS, endS } = geom.crossoverZone;
  const { inner, outer } = laneEdges(laneW);
  const edgeLats = [inner, outer];
  const fill = isActive ? 'rgba(34, 211, 238, 0.052)' : 'rgba(148, 163, 184, 0.028)';

  for (const s of lapShiftsNear(startS, sLo, sHi, geom.lapLengthM)) {
    const corridorLenM = endS - startS;
    const corridor = subSamples(geom, s, s + corridorLenM);
    fillBand(ctx, cam, corridor, edgeLats[0], 0.009, edgeLats[1], 0.009, fill);

    // Glowing rails along both edges of the corridor.
    ctx.strokeStyle = isActive ? 'rgba(34, 211, 238, 0.85)' : 'rgba(148, 163, 184, 0.6)';
    ctx.lineWidth = 0.8;
    ctx.setLineDash(isActive ? [] : [8, 7]);
    for (const lat of edgeLats) {
      let started = false;
      ctx.beginPath();
      for (const t of corridor) {
        const pt = projectSample(cam, t, lat, 0.009);
        if (pt.depth < MIN_DEPTH_M) {
          started = false;
          continue;
        }
        if (!started) {
          ctx.moveTo(pt.x, pt.y);
          started = true;
        } else {
          ctx.lineTo(pt.x, pt.y);
        }
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);
    if (isActive) paintCorridorChevrons(ctx, cam, state, s, corridorLenM, laneW);
  }
}

/** Golden chevrons running along the corridor in the travel direction. */
function paintCorridorChevrons(
  ctx: CanvasRenderingContext2D,
  cam: SceneCamera,
  state: RaceSimulationState,
  corridorStartS: number,
  corridorLenM: number,
  laneW: number
): void {
  const geom = state.geometry;
  const chevronLenM = 2.6;
  const shift = (state.raceClockSec * 1.7) % 1;
  const chevron = (tipS: number): void => {
    const left = projectSample(cam, sampleTrack(geom, tipS - chevronLenM), -laneW * 0.32);
    const tip = projectSample(cam, sampleTrack(geom, tipS), laneW * 0.5);
    const right = projectSample(cam, sampleTrack(geom, tipS - chevronLenM), laneW * 1.4);
    if (left.depth < MIN_DEPTH_M || tip.depth < MIN_DEPTH_M || right.depth < MIN_DEPTH_M) return;
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.88)';
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(left.x, left.y);
    ctx.lineTo(tip.x, tip.y);
    ctx.lineTo(right.x, right.y);
    ctx.stroke();
  };
  for (let i = 0; i < 5; i += 1) {
    const tipS = corridorStartS + ((i + shift) / 5) * corridorLenM;
    if (tipS - chevronLenM < corridorStartS || tipS > corridorStartS + corridorLenM) continue;
    chevron(tipS);
  }
}

/** Volumetric props from `/race/props/`, anchored to the ice. */
