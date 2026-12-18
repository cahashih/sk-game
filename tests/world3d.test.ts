import { Matrix4, Vector4 } from 'three';
import { describe, expect, it } from 'vitest';
import { laneEdges } from '../src/config/trackScene';
import { WORLD3D } from '../src/config/world3d';
import { computeTrackGeometry, projectOvalPosition } from '../src/engine/trackGeometry';
import { buildChaseCamera, buildSideCamera, project } from '../src/render/sceneCamera';
import { sceneProjectionMatrix, sceneViewMatrix } from '../src/render/world3d/projection';
import { WorldQualityController } from '../src/render/world3d/quality';
import { buildTrackRing, sampleOvalRingS } from '../src/render/world3d/trackMeshes';

function deterministic(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

describe('world3d projection, geometry and quality controller', () => {
  it('matches SceneCamera pinhole projection within 1e-3 px for 50 world points', () => {
    const geom = computeTrackGeometry(400);
    const rigs = [
      { ...buildSideCamera(1280, 720, geom, 320, 0, 1.05, 0.435, -1), w: 1280, h: 720 },
      { ...buildSideCamera(390, 844, geom, 35, 4, 0.92, 0.44, 1, false, 0, 1), w: 390, h: 844 },
      { ...buildChaseCamera(1280, 720, geom, 180, 0, 1.0), w: 1280, h: 720 },
    ];

    let checked = 0;
    let seed = 1;
    while (checked < 50) {
      const rig = rigs[checked % rigs.length];
      const { cam, w, h } = rig;
      const depth = 0.8 + deterministic(seed++) * 95;
      const right = (deterministic(seed++) - 0.5) * depth * 0.9;
      const wz = deterministic(seed++) * 14 - 1;
      const wx = cam.ex + cam.fx * depth + cam.rx * right;
      const wy = cam.ey + cam.fy * depth + cam.ry * right;

      const view = new Matrix4().fromArray(sceneViewMatrix(cam));
      const proj = new Matrix4().fromArray(
        sceneProjectionMatrix(cam, w, h, WORLD3D.near, WORLD3D.far)
      );
      const clip = new Vector4(wx, wy, wz, 1).applyMatrix4(view).applyMatrix4(proj);
      const sx = ((clip.x / clip.w) * 0.5 + 0.5) * w;
      const sy = (0.5 - (clip.y / clip.w) * 0.5) * h;

      const ref = project(cam, wx, wy, wz);
      expect(Math.abs(sx - ref.x)).toBeLessThan(1e-3);
      expect(Math.abs(sy - ref.y)).toBeLessThan(1e-3);
      checked += 1;
    }
  });

  it('closes buildTrackRing seamlessly and bounds UV v inside [latFrom, latTo]', () => {
    const geom = computeTrackGeometry(400);
    const { innerBoard, outerBoard } = laneEdges(geom.laneWidthM);
    const samples = sampleOvalRingS(geom);
    const ring = buildTrackRing(geom, innerBoard, outerBoard, 0, samples);

    const pos = ring.getAttribute('position');
    const uv = ring.getAttribute('uv');
    expect(pos.count).toBe((samples.length + 1) * 2);

    // First cross-section (inner/outer) coincides with final cross-section within 1e-6 m
    const lastBase = samples.length * 2;
    for (const pairOffset of [0, 1]) {
      const i0 = pairOffset;
      const i1 = lastBase + pairOffset;
      const dist = Math.hypot(
        pos.getX(i0) - pos.getX(i1),
        pos.getY(i0) - pos.getY(i1),
        pos.getZ(i0) - pos.getZ(i1)
      );
      expect(dist).toBeLessThan(1e-6);
    }

    // All v coordinates sit strictly in [innerBoard, outerBoard]
    for (let i = 0; i < uv.count; i += 1) {
      const v = uv.getY(i);
      expect(v).toBeGreaterThanOrEqual(innerBoard - 1e-6);
      expect(v).toBeLessThanOrEqual(outerBoard + 1e-6);
    }

    // Samples cover segment boundaries identically
    const fin = projectOvalPosition(geom, 0, innerBoard);
    expect(Math.hypot(pos.getX(0) - fin.x, pos.getY(0) - fin.y)).toBeLessThan(1e-5);
  });

  it('steps down quality tiers after warmup on slow frames and falls back to 2D on sustained overload', () => {
    const q = WORLD3D.quality;
    const ctrl = new WorldQualityController(false);
    expect(ctrl.getTierIndex()).toBe(0);
    expect(ctrl.isDisabled()).toBe(false);

    // Slow frames during warmup must never change tier
    let elapsed = 0;
    while (elapsed < q.warmupSec) {
      ctrl.noteFrame(q.fallbackFrameSec * 1.4);
      elapsed += q.fallbackFrameSec * 1.4;
    }
    expect(ctrl.getTierIndex()).toBe(0);
    expect(ctrl.isDisabled()).toBe(false);

    // 3 seconds at steady 60 fps keeps top tier
    for (let i = 0; i < 180; i += 1) {
      ctrl.noteFrame(0.016);
    }
    expect(ctrl.getTierIndex()).toBe(0);
    expect(ctrl.isDisabled()).toBe(false);

    // Sustained frames above downgrade threshold for > downgradeAfterSec -> tier 1
    const slowDt = q.downgradeFrameSec * 1.3;
    elapsed = 0;
    while (elapsed < q.downgradeAfterSec + 0.7) {
      ctrl.noteFrame(slowDt);
      elapsed += slowDt;
    }
    expect(ctrl.getTierIndex()).toBe(1);
    expect(ctrl.isDisabled()).toBe(false);

    // Sustained slow frames again -> lowest tier
    elapsed = 0;
    while (elapsed < q.downgradeAfterSec + 0.7) {
      ctrl.noteFrame(slowDt);
      elapsed += slowDt;
    }
    expect(ctrl.getTierIndex()).toBe(q.tiers.length - 1);
    expect(ctrl.isDisabled()).toBe(false);

    // Sustained frames above fallback threshold for > fallbackAfterSec -> 2D fallback disabled
    const stallDt = q.fallbackFrameSec * 1.25;
    elapsed = 0;
    while (elapsed < q.fallbackAfterSec + 0.8) {
      ctrl.noteFrame(stallDt);
      elapsed += stallDt;
    }
    expect(ctrl.isDisabled()).toBe(true);
  });
});
