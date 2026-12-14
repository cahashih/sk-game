import { describe, expect, it } from 'vitest';
import { SKATING_POSE as P, STRIDE } from '../src/config/animation';
import { dampHeading, makeCamera, project } from '../src/render/sceneCamera';
import { SkaterAnimation } from '../src/render/skaterAnimation';
import { drawSkater } from '../src/render/SkaterPainter';
import { skatingPose, type Joint } from '../src/render/skatingPose';
import { createInitialSimFromStore } from '../src/ui/race/prepareRace';

function pose(cycle: number, turn = 0, distance = 100, remaining = 400) {
  return skatingPose(
    { cycle, turn, lean: -P.turnBank * turn, tuck: 0, effort: 0, impulse: 0, burst: false },
    distance,
    remaining
  );
}
function length(a: Joint, b: Joint) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}
describe('skater biomechanics', () => {
  it('keeps at least one blade flat on the ice with fixed bone lengths in all phases', () => {
    for (const [turn, distance, remaining] of [
      [0, 0, 500],
      [0, 40, 460],
      [1, 200, 300],
      [0, 498, 2],
      [0, 500, 0],
    ]) {
      for (let i = 0; i < 120; i++) {
        const { left, right } = pose(i / 120, turn, distance, remaining);
        expect(left.contact || right.contact).toBe(true);
        for (const leg of [left, right]) {
          expect(length(leg.hip, leg.knee)).toBeCloseTo(P.thigh, 6);
          expect(length(leg.ankle, leg.knee)).toBeCloseTo(P.shin, 6);
          if (leg.contact) {
            expect(leg.pitch).toBe(0);
            expect(leg.ankle.z).toBeCloseTo(P.ankle, 8);
          } else expect(leg.ankle.z).toBeGreaterThanOrEqual(P.ankle);
        }
      }
    }
  });
  it('releases from a crouch on two blades with the forward hand low', () => {
    const start = pose(0.37, 0, 0, 500);
    expect(start.left.contact && start.right.contact).toBe(true);
    expect(start.leftArm.hand.z).toBeLessThan(start.hip.z);
    expect(start.rightArm.hand.x).toBeLessThan(start.hip.x);
  });
  it('shifts weight over the supporting skate and recovers the free leg', () => {
    const a = pose(0.2),
      b = pose(0.7);
    expect(a.hip.y).toBeLessThan(0);
    expect(a.right.ankle.z).toBeGreaterThan(P.ankle);
    expect(b.hip.y).toBeGreaterThan(0);
    expect(b.left.ankle.z).toBeGreaterThan(P.ankle);
    expect(a.rightArm.hand.x).toBeGreaterThan(b.rightArm.hand.x);
  });
  it('crosses the right skate ahead of the left only on the turn', () => {
    const straight = pose(0.5),
      curve = pose(0.5, 1);
    expect(straight.right.ankle.y).toBeGreaterThan(straight.left.ankle.y);
    expect(curve.right.ankle.y).toBeLessThan(curve.left.ankle.y);
    expect(curve.right.ankle.x).toBeGreaterThan(curve.left.ankle.x);
    expect(curve.head.y).toBeLessThan(curve.hip.y);
  });
  it('returns to the same pose without a jump at either leg’s cycle boundary', () => {
    for (const turn of [0, 1])
      for (const phase of [0.5, 1]) {
        const a = pose(phase - 1e-6, turn),
          b = pose(phase % 1, turn);
        for (const side of ['left', 'right'] as const) {
          expect(length(a[side].ankle, b[side].ankle)).toBeLessThan(0.0001);
          expect(length(a[side].knee, b[side].knee)).toBeLessThan(0.0001);
        }
        expect(length(a.head, b.head)).toBeLessThan(0.0001);
        expect(length(a.rightArm.hand, b.rightArm.hand)).toBeLessThan(0.0001);
      }
  });
  it('keeps the drive aligned with the two green windows independently of frame rate', () => {
    const player = {
      ...createInitialSimFromStore().sim.skaters[0],
      distanceM: 200,
      speedMs: 13,
      cadenceRpm: 57,
    };
    for (const fps of [30, 60, 120]) {
      const motion = new SkaterAnimation();
      for (let i = 0; i < 5 * fps; i++) {
        const now = i / fps,
          phase = (0.25 + now * 0.95) % 1;
        const { cycle } = motion.advance(player, 'running', false, now, false, phase);
        expect(cycle).toBeCloseTo((phase + STRIDE.pushOffset) % 1, 6);
      }
    }
  });
});
it('rotates through the short arc across the camera seam without moving the tracked feet', () => {
  const cam = makeCamera(10, 0, 3, -1, -0.01);
  const rig = { cam, pxPerM: 100, horizonY: 200, farBoardsY: 230 };
  const foot = project(cam, 0, 0);
  const angle = dampHeading(rig, { x: 0, y: 0 }, Math.PI - 0.01, 0.5);
  expect(Math.cos(angle)).toBeCloseTo(-1, 6);
  expect(Math.sin(angle)).toBeCloseTo(0, 5);
  const next = project(cam, 0, 0);
  expect(next.x).toBeCloseTo(foot.x, 6);
  expect(next.y).toBeCloseTo(foot.y, 6);
});

it('emits ice spray from the supporting blade and mirrors it with the skater', () => {
  const ctx = new Proxy(
    {},
    { get: () => () => ({ addColorStop: () => {} }) }
  ) as CanvasRenderingContext2D;
  const skater = {
    ...createInitialSimFromStore().sim.skaters[0],
    distanceM: 200,
    speedMs: 13,
    cadenceRpm: 57,
  };
  const paint = (cycle: number, facingRight = true) =>
    drawSkater(ctx, {
      skater,
      screenX: 400,
      screenY: 300,
      scale: 2,
      facingRight,
      isCurve: false,
      phase: 'running',
      renderClockSec: 1,
      animation: { cycle, turn: 0, lean: 0, tuck: 0, effort: 0, impulse: 0, burst: false },
    })!;
  const left = paint(0.3),
    right = paint(0.8),
    mirrored = paint(0.3, false);
  expect(left.side).toBe(-1);
  expect(right.side).toBe(1);
  expect(left.x).not.toBeCloseTo(right.x);
  expect(mirrored.x + left.x).toBeCloseTo(800);
  expect(mirrored.y).toBeCloseTo(left.y);
});
