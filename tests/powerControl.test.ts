import { describe, expect, it } from 'vitest';
import { createHomeCareer } from '../src/config/athlete';
import { POWER, TURN } from '../src/config/raceControl';
import { DISTANCE_ORDER } from '../src/config/distances';
import { skatingPose } from '../src/render/skatingPose';
import { HOME_RINK } from '../src/config/stadiums';
import { buildPlayerSkaterProfile } from '../src/meta/careerLogic';
import { normalizePower, powerOutput } from '../src/engine/powerControl';
import { createRaceSimulation, stepRaceSimulation } from '../src/engine/raceSimulation';
import { armDrive, fallPose, SkaterAnimation } from '../src/render/skaterAnimation';
import { raceStride } from '../src/render/raceStride';
import type { DistanceId, RaceSimulationState, LaneId } from '../src/types/domain';

const profile = buildPlayerSkaterProfile(createHomeCareer(), HOME_RINK);
function initial(distanceId: DistanceId = '500m', length = 400, lane: LaneId = 'inner') {
  return createRaceSimulation({
    distanceId,
    stadium: HOME_RINK,
    trackLengthOverrideM: length,
    playerStartLane: lane,
    playerProfile: profile,
    opponentProfile: { ...profile, id: 'opp' },
    category: 'men',
    cameraPref: 'auto',
    coachId: 'veteran_mentor',
    seed: 777,
  });
}
function step(s: RaceSimulationState, push = false, power = 70, swap = false, dt = 0.05) {
  return stepRaceSimulation(s, dt, {
    pushTriggered: push,
    paceMode: 'cruise',
    swapLaneRequested: swap,
    steerLateral: 0,
    powerPct: power,
  });
}
function until(s: RaceSimulationState, done: (s: RaceSimulationState) => boolean) {
  for (let i = 0; i < 1000; i++) {
    if (done(s)) return s;
    s = step(s);
  }
  throw Error('Condition never reached ' + s.phase);
}
const player = (s: RaceSimulationState) => s.skaters.find((sk) => sk.isPlayer)!;

describe('one-button launch and player power', () => {
  it('keeps false-start rules and clears taps when the gun is recalled', () => {
    const marks = until(initial(), (s) => s.phase === 'marks');
    const reset = step(marks, true);
    expect(player(reset).falseStarts).toBe(1);
    expect(reset.control).toBeUndefined();
    expect(step(reset, true).phase).toBe('dq');
  });

  it('rewards four fast taps, then glides without taps or any passive rhythm penalty', () => {
    const gun = until(initial(), (s) => s.phase === 'running');
    let fast = gun,
      slow = gun;
    for (let i = 0; i < 80; i++) {
      fast = step(fast, [3, 8, 13, 18].includes(i));
      slow = step(slow);
    }
    expect(player(fast).distanceM).toBeGreaterThan(player(slow).distanceM + 1);
    expect(fast.control?.taps).toBe(POWER.launchTaps);
    expect(fast.control?.starting).toBe(false);
    expect(slow.control?.starting).toBe(false);
    const tap = step(fast, true);
    expect(tap.skaters).toEqual(step(fast).skaters);
    expect(tap.events).toEqual(fast.events);
    expect(player(step(tap, true)).lactatePct).toBeGreaterThan(player(tap).lactatePct);
  });

  it('interpolates within a single band and affects speed, pulse and fatigue', () => {
    expect(normalizePower(NaN)).toBe(POWER.cruise);
    expect(normalizePower(140)).toBe(POWER.spurt);
    expect(normalizePower(0)).toBe(POWER.min);
    for (let i = POWER.min; i < 100; i++)
      expect(powerOutput(i + 1).powerMult).toBeGreaterThan(powerOutput(i).powerMult);
    const base = until(initial(), (s) => s.raceClockSec > 3);
    let low = base,
      high = base;
    for (let i = 0; i < 45; i++) {
      low = step(low, false, 72);
      high = step(high, false, 81);
    }
    for (const prop of ['speedMs', 'lactatePct', 'heartRateBpm'] as const) {
      expect(player(high)[prop]).toBeGreaterThan(player(low)[prop]);
    }
    expect(player(high).paceMode).toBe(player(low).paceMode);
  });
});

describe('single turn window per straight', () => {
  it('never auto-books early presses and recovers from a single fall', () => {
    let race = until(initial(), (s) => s.control?.turn === 'approach');
    race = step(race, true);
    expect(race.control?.turn).toBe('approach');
    expect(race.events.at(-1)?.type).toBe('push_miss');
    const open = until(race, (s) => s.control?.turn === 'open');
    let missed = until(open, (s) => s.control?.turn === 'fall');
    expect(player(missed).speedMs).toBeLessThan(player(open).speedMs / 2);
    expect(step(missed, false, 70, false, 0)).toBe(missed);
    missed = until(missed, (s) => s.control?.turn === 'idle');
    expect(missed.events.filter((e) => e.type === 'turn_fall')).toHaveLength(1);
    expect(player(step(missed)).cadenceRpm).toBeGreaterThan(0);
    expect(player(step(missed)).speedMs).toBeGreaterThan(player(missed).speedMs);
    expect(step(open, true).control?.turn).toBe('locked');
    expect(step(open, true)).toEqual(step(open, true));
    expect(step(step(open, true), true).events.filter((e) => e.type === 'turn_enter')).toHaveLength(
      1
    );
  });

  it.each([
    ['500m', 400, 'inner', 2],
    ['500m', 400, 'outer', 2],
    ['500m', 500, 'inner', 1],
    ['1000m', 400, 'inner', 4],
    ['1500m', 333.5, 'outer', null],
    ['3000m', 400, 'inner', null],
    ['mass_start', 400, 'inner', 31],
    ['team_pursuit', 400, 'inner', null],
  ] as const)('handles %s on a %s m oval starting %s', (distance, length, lane, turns) => {
    let s = initial(distance, length, lane);
    let badSpeed = false;
    for (let i = 0; i < 16000 && s.phase !== 'finished' && s.phase !== 'dq'; i++) {
      const open = s.control?.turn === 'open';
      if (open && s.timeScale !== 1) badSpeed = true;
      s = step(s, open, 70, s.mustSwapThisStraight, 0.1);
    }
    const events = s.events.filter((e) => e.skaterId === 'player');
    expect(s.phase).toBe('finished');
    expect(badSpeed).toBe(false);
    expect(events.filter((e) => e.type === 'turn_fall')).toHaveLength(0);
    const entries = events.filter((e) => e.type === 'turn_enter').length;
    if (turns) expect(entries).toBe(turns);
    else expect(entries).toBeGreaterThan(0);
    if (distance === '500m' && length === 400)
      expect(events.filter((e) => e.type === 'crossover_complete')).toHaveLength(1);
  });
});

describe('sprint technique and fall pose', () => {
  it.each(DISTANCE_ORDER)('keeps the left glove at the waist and swings the right on %s turns', distance => {
    for (const power of [25, 70, 100]) {
      const arms = armDrive(distance, 200, power, 1);
      const right: number[] = [];
      const canvasRight: number[] = [];
      for (let i = 0; i < 24; i++) {
        const pose = { arms, turn: 1, lean: -0.5, cycle: i / 24, effort: power / 100,
          tuck: 0, impulse: 0, burst: false };
        const { bones } = raceStride(pose, 200, 300).frame;
        const local = bones.handL.origin.clone().sub(bones.hips.origin)
          .applyQuaternion(bones.waist.q.clone().invert());
        expect(local.z).toBeCloseTo(-0.134, 3);
        right.push(bones.handR.origin.z);
        const flat = skatingPose(pose, 200, 300);
        expect(flat.leftArm.hand.x).toBeLessThan(flat.chest.x);
        canvasRight.push(flat.rightArm.hand.x);
      }
      for (const z of [right, canvasRight])
        expect(Math.max(...z) - Math.min(...z)).toBeGreaterThan(0.35);
    }
  });
  it('keeps both arms for 500 and changes from two to one on 1000 only after launch', () => {
    for (const bend of [0, 1]) {
      expect(armDrive('500m', 210, 25, bend)).toBe(2);
      expect(armDrive('1000m', 0, 25, bend)).toBe(2);
      expect(armDrive('1000m', 210, 25, bend)).toBe(1);
      expect(armDrive('1000m', 210, 70, bend)).toBe(1);
      expect(armDrive('1000m', 210, 82, bend)).toBeCloseTo(1.5);
      expect(armDrive('1000m', 210, 100, bend)).toBe(2);
      expect(armDrive('5000m', 210, 25, bend)).toBe(bend);
    }
  });
  it('opens the inside arm gradually and plants the glove while sliding', () => {
    const motion = new SkaterAnimation();
    const sk = { ...player(initial()), distanceM: 200, speedMs: 12, cadenceRpm: 60 };
    const sample = (now: number, power: number, slide = 0) =>
      motion.advance(sk, 'running', true, now, false, undefined, 25, '1000m', power, slide);
    const easy = sample(0, 70);
    const transition = sample(0.1, 100);
    expect(transition.arms!).toBeGreaterThan(1);
    expect(transition.arms!).toBeLessThan(2);
    expect(sample(1.8, 100).arms).toBeCloseTo(2);
    const fallen = sample(2.4, 100, TURN.fallSec / 2);
    expect(fallPose(0)).toBe(0);
    expect(fallPose(TURN.fallSec)).toBe(0);
    const { frame, drive } = raceStride(fallen, 200, 800);
    expect(drive).toBe(0);
    expect(frame.bones.hips.origin.y).toBeLessThan(0.25);
    expect(frame.bones.handL.origin.y).toBeCloseTo(0.055);
    expect(raceStride(easy, 200, 800).frame.bones.hips.origin.y).toBeGreaterThan(0.48);
  });
});

describe('line choice and energy', () => {
  it('cuts early, holds a clean arc on green and travels farther when late', () => {
    const approach = until(initial(), (s) => s.control?.turn === 'approach');
    const take = (seconds: number) => {
      const gate = until(approach, (s) => s.control!.seconds <= seconds);
      let race = step(gate, true);
      expect(race.control?.turn).toBe('locked');
      race = until(race, (s) => s.control?.turn === 'idle');
      for (let i = 0; i < 16; i++) race = step(race);
      return player(race);
    };
    const early = take(1.2),
      clean = take(0.55),
      late = take(0.18);
    expect([early.turnLine, clean.turnLine, late.turnLine]).toEqual(['cut', 'clean', 'wide']);
    expect(early.lateralOffsetM).toBeLessThan(clean.lateralOffsetM);
    expect(early.speedMs).toBeLessThan(clean.speedMs);
    expect(late.lateralOffsetM).toBeGreaterThan(clean.lateralOffsetM);
    expect(late.distanceM).toBeLessThan(clean.distanceM);
  });
  it('lets the athlete recover at low power after exhaustion', () => {
    let race = initial('mass_start');
    for (let i = 0; i < 420 && !player(race).isBonked; i++)
      race = step(race, race.control?.turn === 'open', 100, false, 0.1);
    expect(player(race).lactatePct).toBe(100);
    for (let i = 0; i < 120; i++) race = step(race, race.control?.turn === 'open', 45, false, 0.1);
    expect(player(race).isBonked).toBe(false);
    expect(player(race).lactatePct).toBeLessThan(80);
  });
  it('maintains speed longer at reduced power with a tailwind', () => {
    const base = until(initial(), (s) => s.raceClockSec > 4);
    const ride = (seed: number) => {
      let s = structuredClone(base);
      (s as import('../src/engine/raceRuntime').InternalRaceSimulationState)._internal.seed = seed;
      player(s).lactatePct = 40;
      player(s).speedMs = 11;
      for (let i = 0; i < 20; i++) s = step(s, false, 55);
      return player(s);
    };
    const head = ride(0),
      tail = ride(180);
    expect(head.windHeadMs).toBeGreaterThan(0);
    expect(tail.windHeadMs).toBeLessThan(0);
    expect(tail.speedMs).toBeGreaterThan(head.speedMs);
    expect(tail.lactatePct).toBeLessThan(head.lactatePct);
  });
  it('steps faster on launch and transitions to a full stride', () => {
    const motion = new SkaterAnimation();
    const sk = { ...player(initial()), speedMs: 7, cadenceRpm: 60 };
    const rate = (distanceM: number, now: number) =>
      motion.advance({ ...sk, distanceM }, 'running', false, now, false, 0, 25, '500m').frequency!;
    expect(rate(1, 0)).toBeGreaterThan(rate(36, 1) + 0.4);
  });
});
