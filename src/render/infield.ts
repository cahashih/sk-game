import { laneEdges } from '../config/trackScene';
import { MIN_DEPTH_M, projectSample, sampleTrack, type SceneCamera } from './sceneCamera';
import { hash01 } from './trackPrimitives';
import type { TrackGeometry } from '../types/domain';

// Keep patches on the ground through a pan. A single immutable scatter per
// geometry avoids regenerating tracks and snow ridges on every animation frame.
function snowField(geom: TrackGeometry) {
  const rows = [];
  const { innerBoard } = laneEdges(geom.laneWidthM);
  const n = Math.round(geom.lapLengthM);
  for (let i = 0; i < n; i++) {
    const t = sampleTrack(geom, (i * geom.lapLengthM) / n);
    const patches = [];
    for (let j = 0; j < 7; j++) {
      const seed = i * 7 + j;
      const reach = j < 2 ? 1.15 : geom.innerCurveRadiusM - 3;
      patches.push({
        lat: innerBoard - hash01(seed + 1) * reach,
        length: 0.3 + hash01(2.61 * seed) * 2.1,
        width: 0.05 + hash01(3.43 * seed) * 0.35,
      });
    }
    rows.push({ t, patches });
  }
  return rows;
}

const fields = new WeakMap<TrackGeometry, ReturnType<typeof snowField>>();

export function paintInfield(
  ctx: CanvasRenderingContext2D,
  cam: SceneCamera,
  geom: TrackGeometry,
  width: number,
  height: number
) {
  let field = fields.get(geom);
  if (!field) {
    field = snowField(geom);
    fields.set(geom, field);
  }
  ctx.save();
  ctx.lineWidth = 1;
  for (const { t, patches } of field) {
    // The projected tangent narrows when pointing towards the lens.
    const side = cam.rx * t.hx + cam.ry * t.hy;
    const forward = cam.fx * t.hx + cam.fy * t.hy;
    for (const patch of patches) {
      const p = projectSample(cam, t, patch.lat);
      if (
        p.depth < MIN_DEPTH_M ||
        p.y > height ||
        p.x < -p.pxPerM * 3 ||
        p.x > width + p.pxPerM * 3
      )
        continue;
      const u = patch.length * p.pxPerM;
      const dx = u * (side - (forward * (p.x - cam.ox)) / cam.focal);
      const dy = (-u * forward * (p.y - cam.oy)) / cam.focal;
      const h = Math.min(9, (patch.width * p.pxPerM * cam.hz) / p.depth);
      if (h < 0.24) continue;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.quadraticCurveTo(p.x + dx * 0.42, p.y + dy * 0.42 - h, p.x + dx, p.y + dy);
      ctx.quadraticCurveTo(p.x + dx * 0.51, p.y + dy * 0.51 + h * 0.86, p.x, p.y);
      ctx.fillStyle = 'rgba(114,146,177,.11)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.24)';
      ctx.stroke();
    }
  }
  ctx.restore();
}
