import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { BROADCAST } from '../src/config/animation';
import { KITS } from '../src/config/skatingKits';
import { STUDIO } from '../src/config/studioMotion';
import { projectOvalPosition } from '../src/engine/trackGeometry';
import { buildSideCamera, foregroundOpacity, project } from '../src/render/sceneCamera';
import { SKATER_HEIGHT_M } from '../src/render/SkaterPainter';
import { raceStride } from '../src/render/raceStride';
import { RaceModels, warmModels } from '../src/render/raceModels';
import { bankAngle, type StridePose } from '../src/render/skaterAnimation';
import { athlete } from '../src/studio/athlete';
import { bind, sampleStride } from '../src/studio/stride';
import { createInitialSimFromStore } from '../src/ui/race/prepareRace';

const pose: StridePose = {
  cycle: 0.865,
  lean: 0,
  turn: 0,
  effort: 0,
  impulse: 0,
  tuck: 0,
  burst: false,
};
const data = () => new Uint8Array(readFileSync('src/studio/mesh/suit.bin')).buffer;

describe('live model and replay', () => {
  it.each([
    [0, 0],
    [0, 2],
    [1, 1],
  ])('uses the approved studio stride at turn %s effort %s', (turn, effort) => {
    const lean = -turn * bankAngle(STUDIO.speed.bend, STUDIO.turnRadius);
    const { frame } = raceStride({ ...pose, lean, turn, effort }, 125, 375);
    const reference = sampleStride(pose.cycle, turn, (1 - turn) * Math.min(1, effort));
    for (const bone of Object.keys(reference.bones)) {
      expect(frame.bones[bone].origin.distanceTo(reference.bones[bone].origin)).toBeLessThan(1e-6);
    }
    expect(frame.left.origin.toArray()).toEqual(reference.left.origin.toArray());
    expect(frame.right.origin.toArray()).toEqual(reference.right.origin.toArray());
  });

  it('pins both skates while settling into the blocks and lunging at the line', () => {
    const marks = raceStride({ ...pose, settle: 0 }, 0, 500).frame;
    const ready = raceStride({ ...pose, settle: 1 }, 0, 500).frame;
    const finish = raceStride(pose, 500, 0).frame;
    expect(marks.bones.head.origin.y).toBeGreaterThan(ready.bones.head.origin.y);
    for (const foot of ['left', 'right'] as const) {
      expect(marks[foot].origin).toEqual(ready[foot].origin);
      expect(ready[foot].contact).toBe(true);
      expect(finish[foot].contact).toBe(true);
      expect(finish[foot].origin.y).toBe(0);
    }
    expect(finish.left.origin.z).toBeGreaterThan(ready.left.origin.z);
    const winner = raceStride({ ...pose, won: true, coast: 1 }, 500, 0).frame;
    const second = raceStride({ ...pose, coast: 1 }, 500, 0).frame;
    expect(winner.bones.handR.origin.y).toBeGreaterThan(winner.bones.head.origin.y);
    expect(second.bones.handR.origin.y).toBeLessThan(second.bones.head.origin.y);
  });

  it('keeps real leg lengths and support on the ice across the full bank and effort envelope', () => {
    let stretch = 0,
      deepest = 0,
      airborne = 0;
    for (const [d, remaining, coast] of [
      [0.38, 499, 0],
      [85, 415, 0],
      [498, 2, 0],
      [500, 0, 0.62],
    ]) {
      for (const turn of [0, 0.5, 1])
        for (const effort of [0, 2])
          for (let i = 0; i < 120; i++) {
            const { frame, support } = raceStride(
              {
                ...pose,
                cycle: i / 120,
                turn,
                lean: -0.83 * turn,
                effort,
                coast,
                breath: 1,
                fatigue: 1,
              },
              d,
              remaining
            );
            if (!support.contact) airborne++;
            for (const s of ['L', 'R'] as const) {
              const boot = s === 'L' ? frame.left : frame.right;
              const hip = frame.bones['thigh' + s].origin,
                knee = frame.bones['shin' + s].origin;
              stretch = Math.max(
                stretch,
                Math.abs(hip.distanceTo(knee) - bind[`thigh${s}`].distanceTo(bind[`shin${s}`])),
                Math.abs(
                  knee.distanceTo(boot.ankle) - bind[`shin${s}`].distanceTo(bind[`ankle${s}`])
                )
              );
              for (const z of [STUDIO.bladeFront, STUDIO.bladeRear]) {
                const h = new Vector3(0, 0, z).applyQuaternion(boot.q).add(boot.origin).y;
                deepest = Math.max(deepest, boot.contact ? Math.abs(h) : -h);
              }
            }
          }
    }
    expect(stretch).toBeLessThan(1e-6);
    expect(deepest).toBeLessThan(1e-6);
    expect(airborne).toBe(0);
  });

  it('selects the pushing edge through double support and is independent of seek direction', () => {
    const pick = (cycle: number) => raceStride({ ...pose, cycle }, 70, 430);
    const before = pick(0.085);
    expect(before.side).toBe(1);
    expect(before.drive).toBeGreaterThan(0.99);
    expect(pick(0.095).side).toBe(-1);
    expect(pick(0.585).side).toBe(-1);
    expect(pick(0.595).side).toBe(1);
    expect(pick(0.085)).toEqual(before);
  });

  it.each([
    [1280, 720],
    [390, 844],
  ])('separates adjacent lanes at ice level at %i × %i', (w, h) => {
    const g = createInitialSimFromStore().sim.geometry;
    for (const lat of [0, g.laneWidthM]) {
      const { cam } = buildSideCamera(w, h, g, 0, lat, 1, 0.5, BROADCAST.lowYaw, true);
      const body = (lane: number) => {
        const pos = projectOvalPosition(g, 0, lane);
        const p = project(cam, pos.x, pos.y);
        return { ...p, heightPx: p.pxPerM * SKATER_HEIGHT_M };
      };
      const player = body(lat);
      const rival = body(g.laneWidthM - lat);
      expect(player.x).toBeCloseTo(w / 2);
      expect(Math.abs(player.x - rival.x)).toBeGreaterThan((player.heightPx + rival.heightPx) / 2);
      expect(foregroundOpacity(player, rival)).toBe(1);
    }
  });

  it('only fades the foreground opponent when their silhouettes overlap', () => {
    const player = { x: 640, y: 460, heightPx: 200, depth: 12 };
    const rival = { x: 640, y: 485, heightPx: 250, depth: 10 };
    expect(foregroundOpacity(player, rival)).toBeCloseTo(BROADCAST.foreground.opacity);
    expect(foregroundOpacity(rival, player)).toBe(1);
    expect(foregroundOpacity(player, { ...rival, x: 770 })).toBeGreaterThan(
      BROADCAST.foreground.opacity
    );
    expect(foregroundOpacity(player, { ...rival, x: 770 })).toBeLessThan(1);
    expect(foregroundOpacity(player, { ...rival, x: 910 })).toBe(1);
    expect(foregroundOpacity(player, { ...rival, depth: 12 })).toBe(1);
  });

  it('shows all six starts in distinct columns on the narrowest portrait screen', () => {
    const g = createInitialSimFromStore().sim.geometry;
    const { cam } = buildSideCamera(
      360,
      640,
      g,
      0,
      0,
      1,
      BROADCAST.packOpening.portrait,
      -1,
      false,
      1
    );
    const coords = Array.from({ length: 6 }, (_, i) => {
      const pos = projectOvalPosition(g, 0, i * 0.45);
      return project(cam, pos.x, pos.y).x;
    });
    for (let i = 1; i < coords.length; i++) expect(coords[i - 1] - coords[i]).toBeGreaterThan(25);
    expect(Math.max(...coords)).toBeLessThan(340);
    expect(Math.min(...coords)).toBeGreaterThan(20);
  });

  it('keeps team palettes local across two independent renderers', () => {
    const one = athlete(data()),
      two = athlete(data());
    one.dress(KITS.player);
    two.dress(KITS.rival);
    const head = (model: typeof one) =>
      model.root.children[1].children[0] as import('three').Mesh<
        import('three').BufferGeometry,
        import('three').MeshStandardMaterial
      >;
    expect(head(one).material.color.getHexString()).toBe(KITS.player.suit.slice(1));
    expect(head(two).material.color.getHexString()).toBe(KITS.rival.suit.slice(1));
    one.dispose();
    two.dispose();
  });

  it('carries only glasses at the temples and leaves the crown uncovered', async () => {
    const { Box3 } = await import('three');
    const model = athlete(data());
    const frames = model.root.getObjectByName('glasses')!;
    const bounds = new Box3().setFromObject(frames);
    expect(bounds.max.y).toBeLessThan(0.065);
    expect(bounds.min.z).toBeGreaterThan(-0.05);
    expect(bounds.min.x).toBeLessThan(-0.07);
    expect(bounds.max.x).toBeGreaterThan(0.07);
    for (const cycle of [0.057, 0.365, 0.865]) {
      const pose = sampleStride(cycle, 0, 1);
      model.update(pose);
      expect(frames.position).toEqual(pose.bones.head.origin);
      expect(frames.quaternion.toArray()).toEqual(pose.bones.head.q.toArray());
    }
    model.dispose();
  });
});

describe('optional WebGL layer', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  it('never requests a mesh without WebGL2', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('WebGL2RenderingContext', undefined);
    vi.stubGlobal('fetch', fetch);
    await expect(warmModels()).resolves.toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
  it('retries a failed download, shares a pending request and ignores a disposed race', async () => {
    vi.stubGlobal('WebGL2RenderingContext', class {});
    const fetch = vi
      .fn()
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({ ok: true, arrayBuffer: data });
    vi.stubGlobal('fetch', fetch);
    expect(await warmModels()).toBeNull();
    const session = new RaceModels();
    const pending = session.prepare();
    const resources = warmModels();
    session.dispose();
    const context = vi.fn();
    vi.stubGlobal('document', { createElement: () => ({ getContext: context }) });
    await pending;
    expect((await resources)?.data.byteLength).toBe(data().byteLength);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(context).not.toHaveBeenCalled();
    await session.prepare();
    expect(context).toHaveBeenCalledTimes(1);
    session.dispose();
  });
});
