import { readFileSync } from 'node:fs';
import { Box3, Mesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { STUDIO } from '../src/config/studioMotion';
import { bind, sampleStride, type Joint } from '../src/studio/stride';
import { skate } from '../src/studio/skate';
import { suit } from '../src/studio/suit';
import rig from '../src/studio/mesh/suit.json';
import locales from '../src/locales/studio.json';

describe('straightaway weight transfer', () => {
  it.each([0, 0.5, 1])(
    'collects each returning skate under the pelvis and rides the new edge (sprint=%s)',
    (sprint) => {
      for (const sign of [1, -1]) {
        const foot = sign > 0 ? 'left' : 'right';
        const other = sign > 0 ? 'right' : 'left';
        const sample = (p: number) => sampleStride((p + (sign > 0 ? 0 : 0.5)) % 1, 0, sprint);
        const returning = sample(0.86);
        const reach = sample(0.94);
        const touch = sample(0);
        const glide = sample(0.195);
        const low = sample(0.365);
        const transfer = sample(0.5);
        const release = sample(STUDIO.contactEnd);
        const distance = (f: ReturnType<typeof sample>) =>
          sign * (f[foot].origin.x - f.bones.hips.origin.x);
        expect(returning[foot].contact).toBe(false);
        expect(returning[other].contact).toBe(true);
        expect(returning[foot].origin.z).toBeLessThan(returning[other].origin.z);
        expect(Math.abs(distance(returning))).toBeLessThan(0.075);
        expect(Math.abs(distance(reach))).toBeLessThan(0.03);
        expect(touch[foot].contact && touch[other].contact).toBe(true);
        expect(Math.abs(distance(touch))).toBeLessThan(0.01);
        expect(Math.abs(touch[foot].ankle.x - touch.bones.hips.origin.x)).toBeLessThan(0.025);
        expect(glide[other].contact).toBe(false);
        expect(distance(glide)).toBeLessThan(0);
        expect(distance(glide)).toBeGreaterThan(-0.05);
        expect(sign * (glide.bones.hips.origin.x - touch.bones.hips.origin.x)).toBeGreaterThan(0.14);
        expect(sign * (glide.bones.hips.origin.x - glide.cameraX)).toBeGreaterThan(0.174);
        expect(glide.bones.hips.origin.y - low.bones.hips.origin.y).toBeGreaterThan(0.034);
        expect(distance(transfer)).toBeGreaterThan(0.5);
        expect(distance(release)).toBeGreaterThan(0.71);
        expect(release[foot].clap).toBeGreaterThan(0);
        const side = sign > 0 ? 'L' : 'R';
        const knee = release.bones['shin' + side].origin;
        const thigh = release.bones['thigh' + side].origin.clone().sub(knee);
        const shin = release[foot].ankle.clone().sub(knee);
        const angle = (thigh.angleTo(shin) * 180) / Math.PI;
        expect(angle).toBeGreaterThan(147);
        expect(angle).toBeLessThan(175);
      }
    }
  );

  it('brings both boots together while the free foot is still trailing', () => {
    for (const phase of [0.342, 0.365, 0.842, 0.865]) {
      const { left, right } = sampleStride(phase, 0, 0);
      const [support, free] = phase < 0.5 ? [left, right] : [right, left];
      expect(support.contact).toBe(true);
      expect(free.contact).toBe(false);
      expect(free.origin.z).toBeLessThan(support.origin.z - 0.18);
      expect(left.origin.x - right.origin.x).toBeLessThan(0.13);
      expect(Math.abs(left.ankle.x - right.ankle.x)).toBeLessThan(0.15);
    }
  });

  it('keeps a wide lateral transfer and a full outward push in distance skating', () => {
    const sample = (p: number) => sampleStride(p, 0, 0);
    const swing = sample(0.215).bones.hips.origin.x - sample(0.715).bones.hips.origin.x;
    expect(swing).toBeCloseTo(0.61, 2);
    const release = sample(STUDIO.contactEnd);
    expect(release.left.origin.x - release.bones.hips.origin.x).toBeGreaterThan(0.81);
  });

  it('keeps the blades and knees separate during the narrow recovery', () => {
    const edgeX = (boot: ReturnType<typeof sampleStride>['left'], z: number) =>
      boot.origin.x + new Vector3(0, 0, z).applyQuaternion(boot.q).x;
    let bladeGap = Infinity,
      kneeGap = Infinity;
    for (const sprint of [0, 0.5, 1]) {
      for (let n = 0; n < 480; n++) {
        const { left, right, bones } = sampleStride(n / 480, 0, sprint);
        const insideL = Math.min(edgeX(left, STUDIO.bladeFront), edgeX(left, STUDIO.bladeRear));
        const insideR = Math.max(edgeX(right, STUDIO.bladeFront), edgeX(right, STUDIO.bladeRear));
        bladeGap = Math.min(bladeGap, insideL - insideR);
        kneeGap = Math.min(kneeGap, bones.shinL.origin.x - bones.shinR.origin.x);
      }
    }
    expect(bladeGap).toBeGreaterThan(0.1);
    expect(kneeGap).toBeGreaterThan(0.13);
  });

  it('rolls from the outside edge to the inside and matches the tangent of the ice path', () => {
    for (const sprint of [0, 1]) {
      const sample = (p: number) => sampleStride(p, 0, sprint).left;
      const mode = sprint ? 'sprint' : 'glide';
      const advance = STUDIO.speed[mode] / STUDIO.rates[mode];
      const up = new Vector3(0, 1, 0);
      expect(up.clone().applyQuaternion(sample(0.08).q).x).toBeGreaterThan(0);
      expect(up.clone().applyQuaternion(sample(0.51).q).x).toBeLessThan(0);
      for (const p of [0.03, 0.12, 0.27, 0.38, 0.48, 0.56]) {
        const h = 1e-4;
        const motion = sample(p + h).origin.sub(sample(p - h).origin);
        motion.z += 2 * h * advance;
        const direction = new Vector3(0, 0, 1).applyQuaternion(sample(p).q);
        expect(motion.angleTo(direction)).toBeLessThan(0.0001);
      }
      const last = sample(1 - 1e-5),
        first = sample(0);
      expect(last.q.angleTo(first.q)).toBeLessThan(0.001);
      expect(last.origin.distanceTo(first.origin)).toBeLessThan(0.0001);
    }
  });
});

describe('clap skate', () => {
  it('builds a low, narrow boot on a long blade', () => {
    const { upper, root } = skate();
    const size = new Box3().setFromObject(upper, true).getSize(new Vector3());
    expect(size.x).toBeCloseTo(0.092, 2);
    expect(size.z).toBeCloseTo(0.266, 2);
    expect(size.y).toBeLessThan(0.12);
    const runner = new Box3().setFromObject(root, true);
    expect(runner.min.z).toBeCloseTo(STUDIO.bladeRear, 4);
    expect(runner.max.z).toBeCloseTo(STUDIO.bladeFront, 4);
  });

  it('batches rigid hardware without merging across the moving hinge', () => {
    const { root, upper } = skate();
    const parts = (group: typeof root) => group.children.filter((c) => c instanceof Mesh);
    expect(parts(root).length).toBeGreaterThan(0);
    expect(parts(upper).length).toBeGreaterThan(1);
    expect(parts(root).length + parts(upper).length).toBeLessThanOrEqual(8);
  });

  it('lights the instep from above with outward shell normals', () => {
    const { upper } = skate();
    const shell = upper.getObjectByName('boot-shell');
    if (!(shell instanceof Mesh)) throw new Error('Missing boot shell');
    const { position, normal } = shell.geometry.attributes;
    let count = 0;
    for (let i = 0; i < position.count; i++) {
      if (Math.abs(position.getX(i)) < 0.01 && position.getY(i) > 0.09 && position.getZ(i) > 0.1) {
        expect(normal.getY(i)).toBeGreaterThan(0.5);
        count++;
      }
    }
    expect(count).toBeGreaterThan(0);
  });

  it('holds the front pivot and ankle throughout lift and spring return', () => {
    const { upper, root, update } = skate();
    const separation = (z: number) => {
      const point = new Vector3(0, STUDIO.hingeHeight, z);
      return upper.localToWorld(point.clone()).distanceTo(root.localToWorld(point));
    };
    for (const phase of [0.5, 0.59, 0.6, 0.66, 0.73, 0.865]) {
      const boot = sampleStride(phase, 0, 0).left;
      update(boot);
      expect(separation(STUDIO.hinge)).toBeLessThan(1e-6);
      const ankle = upper.localToWorld(new Vector3(0, STUDIO.ankleHeight, 0));
      expect(ankle.distanceTo(boot.ankle)).toBeLessThan(1e-6);
      const heel = separation(-0.029);
      if (phase === 0.59 || phase === 0.6) expect(heel).toBeGreaterThan(0.05);
      else if (phase === 0.66) expect(heel).toBeCloseTo(0.027, 2);
      else expect(heel).toBeLessThan(1e-6);
    }
  });
});

describe('3D technique study', () => {
  it.each([[0, 0], [0, 1], [1, 0]])(
    'keeps the neck aligned with the upper back at turn=%s sprint=%s',
    (bend, sprint) => {
      const length = bind.head.distanceTo(bind.neck);
      for (let i = 0; i < 48; i++) {
        const { bones } = sampleStride(i / 48, bend, sprint);
        const shoulders = bones.armL.origin.clone().lerp(bones.armR.origin, 0.5);
        const axis = bones.head.origin.clone().sub(bones.neck.origin);
        const back = bones.neck.origin.clone().sub(bones.chest.origin);
        expect(axis.length()).toBeCloseTo(length, 6);
        expect(axis.angleTo(back)).toBeLessThan(0.42);
        expect(shoulders.distanceTo(bones.head.origin)).toBeLessThan(0.18);
        expect(shoulders.distanceTo(bones.head.origin)).toBeGreaterThan(0.14);
      }
    }
  );
  it.each(['L', 'R'] as const)(
    'drives the %s palm in front of the centre of the brow at sprint pace',
    (side) => {
      const phase = STUDIO.sprintArm.phaseLag / (2 * Math.PI) + (side === 'L' ? 0.5 : 0);
      const { bones } = sampleStride(phase, 0, 1);
      const hand = bones[`hand${side}`];
      const palm = bind[`finger${side}`]
        .clone()
        .sub(bind[`hand${side}`])
        .applyQuaternion(hand.q)
        .setLength(STUDIO.sprintArm.palm)
        .add(hand.origin)
        .sub(bones.head.origin);
      expect(Math.abs(palm.x)).toBeLessThan(0.01);
      expect(palm.y).toBeCloseTo(0.062, 2);
      expect(palm.z).toBeGreaterThan(0.28);
    }
  );
  it('ships a weighted, indexed suit with a named joint for every influence', () => {
    const bytes = readFileSync('src/studio/mesh/suit.bin');
    const mesh = suit(new Uint8Array(bytes).buffer);
    const geo = mesh.geometry;
    const frame = sampleStride(0, 0, 0);
    expect(mesh.skeleton.bones.map((b) => b.name)).toEqual(rig.bones);
    expect(Object.keys(frame.bones).sort()).toEqual([...rig.bones].sort());
    expect(geo.index!.count % 3).toBe(0);
    expect(Math.max(...geo.index!.array)).toBeLessThan(rig.vertices);
    expect(Math.max(...geo.attributes.skinIndex.array)).toBeLessThan(rig.bones.length);
    const weights = geo.attributes.skinWeight;
    let err = 0;
    for (let i = 0; i < rig.vertices; i++) {
      const sum = weights.getX(i) + weights.getY(i) + weights.getZ(i) + weights.getW(i);
      err = Math.max(err, Math.abs(sum - 1));
    }
    expect(err).toBeLessThan(0.008);
  });

  it.each([
    [0, 0],
    [1, 0],
    [0, 1],
    [0.5, 0.5],
    [0.5, 0],
    [0, 0.5],
  ])('keeps bone lengths, continuity and blade contact at turn=%s sprint=%s', (bend, sprint) => {
    let worst = 0,
      minHeight = 0,
      contactError = 0,
      maxAngle = 0,
      unsupported = 0;
    let previous = sampleStride(0, bend, sprint);
    for (let n = 1; n <= 240; n++) {
      const frame = sampleStride(n / 240, bend, sprint);
      const bones = frame.bones;
      if (!frame.left.contact && !frame.right.contact) unsupported++;
      for (const name of rig.bones) {
        maxAngle = Math.max(maxAngle, bones[name].q.angleTo(previous.bones[name].q));
      }
      function check(from: Joint, to: Joint, target = bones[to]?.origin) {
        const predicted = bind[to]
          .clone()
          .sub(bind[from])
          .applyQuaternion(bones[from].q)
          .add(bones[from].origin);
        worst = Math.max(worst, predicted.distanceTo(target));
      }
      for (const side of ['L', 'R'] as const) {
        const foot = side === 'L' ? frame.left : frame.right;
        check(`arm${side}`, `forearm${side}`);
        check(`forearm${side}`, `hand${side}`);
        check(`thigh${side}`, `shin${side}`);
        check(`shin${side}`, `ankle${side}`, foot.ankle);
        for (const z of [STUDIO.bladeFront, STUDIO.bladeRear]) {
          const h = new Vector3(0, 0, z).applyQuaternion(foot.q).add(foot.origin).y;
          minHeight = Math.min(minHeight, h);
          if (foot.contact) contactError = Math.max(contactError, Math.abs(h));
        }
      }
      previous = frame;
    }
    expect(unsupported).toBe(0);
    expect(minHeight).toBeGreaterThan(-1e-6);
    expect(contactError).toBeLessThan(1e-6);
    expect(worst).toBeLessThan(1e-5);
    expect(maxAngle).toBeLessThan(0.16);
    const first = sampleStride(0, bend, sprint);
    for (const key of rig.bones) {
      expect(previous.bones[key].origin.distanceTo(first.bones[key].origin)).toBeLessThan(1e-6);
      expect(previous.bones[key].q.angleTo(first.bones[key].q)).toBeLessThan(1e-6);
    }
  });
  it('distinguishes the glide, underpush and sprint', () => {
    const cruise = sampleStride(0.5, 0, 0),
      turn = sampleStride(0.5, 1, 0),
      sprint = sampleStride(0.5, 0, 1);
    expect(cruise.left.origin.x).toBeGreaterThan(cruise.right.origin.x);
    expect(turn.right.origin.x).toBeGreaterThan(turn.left.origin.x);
    expect(turn.right.origin.z).toBeGreaterThan(turn.left.origin.z);
    expect(cruise.bones.handL.origin.z).toBeLessThan(cruise.bones.chest.origin.z);
    expect(sprint.bones.handL.origin.z).toBeGreaterThan(sprint.bones.chest.origin.z);
    const release = sampleStride(0.575, 0, 0).left;
    expect(release.contact).toBe(true);
    expect(release.clap).toBeGreaterThan(0);
  });
  it('has labels for every control in all languages', () => {
    expect(Object.keys(locales.tr).sort()).toEqual(Object.keys(locales.ru).sort());
    expect(Object.keys(locales.en).sort()).toEqual(Object.keys(locales.ru).sort());
  });
});
