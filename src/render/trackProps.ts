import { COACHES_CONFIG } from '../config/coaches';
import { DISTANCES_CONFIG } from '../config/distances';
import type { RaceSimulationState } from '../types/domain';
import { getArtImage } from './raceAssets';
import {
  MIN_DEPTH_M,
  isPreStart,
  lapShiftsNear,
  outerBoardLat,
  projectSample,
  sampleTrack,
  type SceneCamera,
  type Shot,
  type TrackRange,
  type TrackSample,
} from './sceneCamera';
import { drawRoundedRectPath } from './SkaterPainter';

import { eachLapCopy } from './trackPrimitives';
/** Track and arena props from `/race/props/`. */
export const RACE_PROPS = {
  curveBlock: './race/props/prop_curve_block.webp',
  photocellGate: './race/props/prop_photocell_gate.webp',
  finishArch: './race/props/prop_finish_arch.webp',
  crossoverCone: './race/props/prop_crossover_cone.webp',
  zamboni: './race/props/prop_zamboni.webp',
  rinksideCoach: './race/props/prop_rinkside_coach.webp',
  winterSpruce: './race/props/prop_winter_spruce.webp',
} as const;

export const RACE_PROP_SOURCES: readonly string[] = Object.values(RACE_PROPS);

export function paintProps(
  ctx: CanvasRenderingContext2D,
  cam: SceneCamera,
  state: RaceSimulationState,
  range: TrackRange,
  shot: Shot
): void {
  const geom = state.geometry;
  const laneW = geom.laneWidthM;
  const lapL = geom.lapLengthM;
  const { sLo, sHi } = range;
  const divider = laneW * 0.5;
  const boardsOuter = outerBoardLat(laneW);
  const player = state.skaters.find((s) => s.isPlayer) ?? state.skaters[0];
  const framed = shot === 'chase_cam' || shot === 'head-on';

  // Orange ISU blocks marking both lane lines through the turns.
  const { curveM, straightM } = geom.segmentLengthS;
  const blockLats = [-0.5, laneW * 1.5] as const;
  for (const curveStart of [0, curveM + straightM]) {
    for (let d = 2; d < curveM - 1; d += 4.6) {
      const sBase = curveStart + d;
      eachLapCopy(sBase, 0.01, sLo, sHi, lapL, (fromS) => {
        const t = sampleTrack(geom, fromS);
        // A block lights up right after the skater clips it.
        const lit = player.stumbleTimerSec > 0 && Math.abs(sBase - player.sAlongOval) < 6;
        for (const lat of blockLats) {
          const drawn = drawGroundSprite(ctx, cam, RACE_PROPS.curveBlock, t, lat, lit ? 0.44 : 0.36);
          if (!drawn) drawFallbackBlock(ctx, cam, t, lat, lit);
        }
      });
    }
  }

  // Finish arch spanning both lanes, and the photocell posts on the line.
  for (const s of lapShiftsNear(0, sLo, sHi, lapL)) {
    const t = sampleTrack(geom, s);
    drawGroundSprite(
      ctx,
      cam,
      RACE_PROPS.finishArch,
      t,
      divider * 1.5,
      11,
      undefined,
      framed ? 0 : 8,
      framed ? 0 : 13
    );
    for (const lat of [-0.9, boardsOuter - 0.15]) {
      drawGroundSprite(ctx, cam, RACE_PROPS.photocellGate, t, lat, 1.5);
    }
  }

  // Crossover cones marking the corridor ends.
  if (DISTANCES_CONFIG[state.distanceId].hasCrossovers) {
    for (const sZone of [geom.crossoverZone.startS, geom.crossoverZone.endS]) {
      for (const s of lapShiftsNear(sZone, sLo, sHi, lapL)) {
        drawGroundSprite(ctx, cam, RACE_PROPS.crossoverCone, sampleTrack(geom, s), divider, 0.7);
      }
    }
  }

  // The ice resurfacer waits in the infield while the skaters take the start.
  if (isPreStart(state.phase)) {
    for (const s of lapShiftsNear(lapL * 0.5, sLo, sHi, lapL)) {
      drawGroundSprite(ctx, cam, RACE_PROPS.zamboni, sampleTrack(geom, s), -6.5, 3.6);
    }
  }

  // Rinkside coach holding the live split board just before the lap line.
  const headCoach = COACHES_CONFIG[state.activeCoachId];
  const assistantCoach = state.assistantCoachId ? COACHES_CONFIG[state.assistantCoachId] : null;
  if (
    (headCoach?.hasSplitBoard || assistantCoach?.hasSplitBoard) &&
    state.coachSplitDeltaSec !== null
  ) {
    for (const s of lapShiftsNear(lapL - 28, sLo, sHi, lapL)) {
      const t = sampleTrack(geom, s);
      drawGroundSprite(ctx, cam, RACE_PROPS.rinksideCoach, t, -2.0, 1.95);
      const top = projectSample(cam, t, -2.0, 2.2);
      if (top.depth >= MIN_DEPTH_M) drawSplitBoard(ctx, top.x, top.y, state.coachSplitDeltaSec);
    }
  }
}

function drawFallbackBlock(
  ctx: CanvasRenderingContext2D,
  cam: SceneCamera,
  t: TrackSample,
  latM: number,
  lit: boolean
): void {
  const pt = projectSample(cam, t, latM);
  if (pt.depth < MIN_DEPTH_M) return;
  const size = Math.max(2, Math.min(30, 0.42 * pt.pxPerM));
  ctx.fillStyle = lit ? '#fef08a' : '#f97316';
  ctx.beginPath();
  ctx.moveTo(pt.x, pt.y - size * 1.2);
  ctx.lineTo(pt.x - size * 0.85, pt.y);
  ctx.lineTo(pt.x + size * 0.85, pt.y);
  ctx.closePath();
  ctx.fill();
}

/**
 * Blits a prop anchored to the ice. `focalOverride` lets background layers keep
 * their own scale while the lens zooms; `fadeNearM`/`fadeFarM` fade a prop out as
 * it closes on the lens (a billboard this close would blow up across the frame).
 * Returns false when the art is unavailable.
 */
export function drawGroundSprite(
  ctx: CanvasRenderingContext2D,
  cam: SceneCamera,
  src: string,
  t: TrackSample,
  latM: number,
  sizeM: number,
  focalOverride?: number,
  fadeNearM = 1.6,
  fadeFarM = 3.2
): boolean {
  const pt = projectSample(cam, t, latM);
  if (pt.depth < MIN_DEPTH_M) return false;
  const size = (sizeM * (focalOverride ?? cam.focal)) / pt.depth;
  if (size < 2.5 || size > 2600) return false;
  const img = getArtImage(src);
  if (!img) return false;

  const alpha =
    fadeFarM > fadeNearM
      ? Math.max(0, Math.min(1, (pt.depth - fadeNearM) / (fadeFarM - fadeNearM)))
      : 1;
  if (alpha <= 0.01) return false;
  ctx.globalAlpha = alpha;
  ctx.drawImage(img, pt.x - size * 0.5, pt.y - size, size, size);
  ctx.globalAlpha = 1;
  return true;
}

function drawSplitBoard(ctx: CanvasRenderingContext2D, x: number, y: number, deltaSec: number): void {
  const w = 56;
  const h = 20;
  ctx.fillStyle = 'rgba(2, 6, 23, 0.92)';
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 1.5;
  drawRoundedRectPath(ctx, x - w * 0.5, y - h, w, h, 5);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = deltaSec <= 0 ? '#4ade80' : '#f87171';
  ctx.font = '800 12px Montserrat, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${deltaSec <= 0 ? '' : '+'}${deltaSec.toFixed(2)}`, x, y - h * 0.5);
}
