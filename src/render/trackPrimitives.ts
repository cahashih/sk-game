import type { TrackGeometry } from '../types/domain';
import {
  BOARD_HEIGHT_M,
  MIN_DEPTH_M,
  SAMPLE_STEP_M,
  projectSample,
  sampleTrack,
  type ProjPoint,
  type SceneCamera,
  type TrackSample,
} from './sceneCamera';

/** Height of painted lines above the ice, so they stay in front of the ice sheet. */
export const LINE_HZ = 0.004;

export function hash01(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/* ---------------------------------------------------------------------------------------------
   Sampling helpers
   ------------------------------------------------------------------------------------------ */
/** Samples a short exact stretch of track (both ends included), e.g. a painted line. */
export function subSamples(geometry: TrackGeometry, sFrom: number, sTo: number): TrackSample[] {
  const count = Math.max(1, Math.ceil((sTo - sFrom) / SAMPLE_STEP_M));
  const out: TrackSample[] = [];
  for (let i = 0; i <= count; i += 1) {
    out.push(sampleTrack(geometry, sFrom + ((sTo - sFrom) * i) / count));
  }
  return out;
}

/** Calls back with every lap copy of `[sStart, sStart + sLen]` clipped to `[sLo, sHi]`. */
export function eachLapCopy(
  sStart: number,
  sLen: number,
  sLo: number,
  sHi: number,
  lapL: number,
  fn: (fromS: number, toS: number) => void
): void {
  for (let k = -2; k <= 2; k += 1) {
    const fromS = Math.max(sLo, sStart + k * lapL);
    const toS = Math.min(sHi, sStart + k * lapL + sLen);
    if (toS > fromS) fn(fromS, toS);
  }
}

/**
 * Fills the quad strip between two lateral lines over a set of samples. Edges that
 * slip behind the camera are pulled onto the near plane, so the strip stays closed
 * right up to the lens and breaks only where the whole cross-section is behind it.
 */
export function fillBand(
  ctx: CanvasRenderingContext2D,
  cam: SceneCamera,
  samples: readonly TrackSample[],
  latA: number,
  wzA: number,
  latB: number,
  wzB: number,
  style: string | CanvasGradient
): void {
  let runA: ProjPoint[] = [];
  let runB: ProjPoint[] = [];
  const flush = (): void => {
    if (runA.length > 1) {
      ctx.beginPath();
      ctx.moveTo(runA[0].x, runA[0].y);
      for (let i = 1; i < runA.length; i += 1) ctx.lineTo(runA[i].x, runA[i].y);
      for (let i = runB.length - 1; i >= 0; i -= 1) ctx.lineTo(runB[i].x, runB[i].y);
      ctx.closePath();
      ctx.fillStyle = style;
      ctx.fill();
    }
    runA = [];
    runB = [];
  };

  for (const t of samples) {
    // Depth is independent of height and linear in the lateral offset.
    const depthBase = (t.x - cam.ex) * cam.fx + (t.y - cam.ey) * cam.fy;
    const depthPerLat = t.ox * cam.fx + t.oy * cam.fy;
    const depthA = depthBase + latA * depthPerLat;
    const depthB = depthBase + latB * depthPerLat;
    if (depthA < MIN_DEPTH_M && depthB < MIN_DEPTH_M) {
      flush();
      continue;
    }
    let aLat = latA;
    let bLat = latB;
    if (depthA < MIN_DEPTH_M) aLat = (MIN_DEPTH_M - depthBase) / depthPerLat;
    else if (depthB < MIN_DEPTH_M) bLat = (MIN_DEPTH_M - depthBase) / depthPerLat;
    runA.push(projectSample(cam, t, aLat, wzA));
    runB.push(projectSample(cam, t, bLat, wzB));
  }
  flush();
}

/** A painted line on the ice, drawn as a thin band so it tapers with distance. */
export function paintLine(
  ctx: CanvasRenderingContext2D,
  cam: SceneCamera,
  samples: readonly TrackSample[],
  latM: number,
  widthM: number,
  color: string
): void {
  const half = widthM * 0.5;
  fillBand(ctx, cam, samples, latM - half, LINE_HZ, latM + half, LINE_HZ, color);
}

export function paintDashedLine(
  ctx: CanvasRenderingContext2D,
  cam: SceneCamera,
  geometry: TrackGeometry,
  latM: number,
  widthM: number,
  color: string,
  sLo: number,
  sHi: number,
  dashOnM: number,
  dashOffM: number
): void {
  const period = dashOnM + dashOffM;
  for (let s = Math.ceil(sLo / period) * period; s < sHi; s += period) {
    const sTo = Math.min(sHi, s + dashOnM);
    if (sTo > s) paintLine(ctx, cam, subSamples(geometry, s, sTo), latM, widthM, color);
  }
}

/** Dasher board: white wall with a blue stripe and a pale top rail. */
export function paintBoardWall(
  ctx: CanvasRenderingContext2D,
  cam: SceneCamera,
  samples: readonly TrackSample[],
  latM: number
): void {
  fillBand(ctx, cam, samples, latM, 0, latM, BOARD_HEIGHT_M, '#f4f9fe');
  fillBand(
    ctx,
    cam,
    samples,
    latM,
    BOARD_HEIGHT_M * 0.6,
    latM,
    BOARD_HEIGHT_M * 0.8,
    'rgba(37, 99, 235, 0.82)'
  );
  fillBand(ctx, cam, samples, latM, BOARD_HEIGHT_M * 0.93, latM, BOARD_HEIGHT_M, '#dbeafe');

  // Panel joints.
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.42)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < samples.length; i += 4) {
    const t = samples[i];
    const depth = (t.x - cam.ex) * cam.fx + (t.y - cam.ey) * cam.fy;
    if (depth < MIN_DEPTH_M) continue;
    const base = projectSample(cam, t, latM, 0);
    const top = projectSample(cam, t, latM, BOARD_HEIGHT_M * 0.93);
    ctx.moveTo(top.x, top.y);
    ctx.lineTo(base.x, base.y);
  }
  ctx.stroke();
}
