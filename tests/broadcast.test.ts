import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { SkatingSoundscape } from '../src/audio/SkatingSoundscape';
import { BROADCAST as B, SKATING_POSE } from '../src/config/animation';
import { MIX } from '../src/config/raceSound';
import { MOTION } from '../src/config/skatingMotion';
import { FinishReplay } from '../src/render/finishReplay';
import { resolveEffectiveCameraMode } from '../src/render/sceneCamera';
import { bankAngle, SkaterAnimation, type StridePose } from '../src/render/skaterAnimation';
import { skatingPose } from '../src/render/skatingPose';
import type { RaceSimulationState } from '../src/types/domain';
import { RaceHud } from '../src/ui/RaceHud';
import { cameraForDistance, nextCamera } from '../src/ui/race/cameraOptions';
import { createInitialSimFromStore } from '../src/ui/race/prepareRace';

const { sim } = createInitialSimFromStore();
const player = {
  ...sim.skaters.find((sk) => sk.isPlayer)!,
  distanceM: 200,
  speedMs: 12.5,
  cadenceRpm: 57,
  lactatePct: 0,
  targetDistanceM: 500,
};
const rival = { ...player, isPlayer: false, id: 'rival_1' };
const race: RaceSimulationState = {
  ...sim,
  phase: 'running',
  distanceId: '500m',
  timeScale: 1,
  cameraPref: 'auto',
  skaters: [player, rival],
};
const stride: StridePose = {
  cycle: 0.52,
  turn: 0,
  lean: 0,
  effort: 0,
  tuck: 0,
  impulse: 0,
  burst: false,
};

describe('finish clock', () => {
  it('uses the official time on both displays, never a previous result while racing', () => {
    const render = (phase: 'running' | 'finished', officialTime?: number) =>
      renderToStaticMarkup(
        createElement(RaceHud, {
          simState: {
            ...race,
            phase,
            raceClockSec: 49.83,
            skaters: [{ ...player, finishTimeSec: phase === 'finished' ? 49.82 : null }, rival],
          },
          raceOver: phase === 'finished',
          officialTime,
          lang: 'en',
          paceMode: 'cruise',
          activeGhost: null,
          rhythmBanner: '',
          warningBanner: null,
          isPaused: false,
          soundMuted: false,
          effectiveMuted: false,
          cameraPref: 'auto',
          isMobileViewport: false,
          onPush: vi.fn(),
          onSwapLane: vi.fn(),
          onPaceChange: vi.fn(),
          onSteerChange: vi.fn(),
          onTogglePause: vi.fn(),
          onToggleMute: vi.fn(),
          onToggleCamera: vi.fn(),
          onExitRace: vi.fn(),
        })
      );
    expect(render('running', 37)).toContain('data-testid="race-timer">0:49.83');
    expect(render('finished').match(/>0:49\.82</g)).toHaveLength(2);
    expect(render('finished', 50.21).match(/>0:50\.21</g)).toHaveLength(2);
  });
});

describe('skater motion and cameras', () => {
  it('banks more at speed and in tighter turns, with a limited lean', () => {
    expect(bankAngle(0, 25)).toBe(0);
    expect(bankAngle(12.5, 25)).toBeCloseTo(0.567, 2);
    expect(bankAngle(12.5, 20)).toBeGreaterThan(bankAngle(12.5, 30));
    expect(bankAngle(30, 12)).toBe(MOTION.maxBank);
    const motion = new SkaterAnimation();
    motion.advance(player, 'running', false, 0);
    const entering = motion.advance(player, 'running', true, 0.016);
    const apex = motion.advance(player, 'running', true, 1);
    const exit = motion.advance(player, 'running', false, 2);
    expect(entering.lean).toBeLessThan(0);
    expect(apex.lean).toBeLessThan(entering.lean);
    expect(exit.lean).toBeCloseTo(0, 2);
  });
  it('keeps individual timing for the field and relaxes the posture with fatigue', () => {
    const motion = new SkaterAnimation();
    const pack = Array.from({ length: 5 }, (_, i) =>
      motion.advance({ ...rival, id: 'rival_' + (i + 1) }, 'running', false, 0)
    );
    expect(new Set(pack.map((m) => m.style)).size).toBe(5);
    expect(new Set(pack.map((m) => m.cycle)).size).toBe(5);
    expect(pack[0].frequency).toBeGreaterThan(pack[1].frequency!);
    motion.advance(player, 'running', false, 0);
    const tired = motion.advance({ ...player, lactatePct: 100 }, 'running', false, 2);
    expect(tired.fatigue).toBeGreaterThan(0.95);
    const pose = (fatigue: number) => skatingPose({ ...stride, fatigue }, 200, 300);
    expect(pose(1).head.z).toBeGreaterThan(pose(0).head.z);
    expect(pose(1).left.ankle.x).toBeGreaterThan(pose(0).left.ankle.x);
  });
  it('opens the heel while the runner is still flat and closes it during recovery', () => {
    const drive = skatingPose(stride, 100, 400).left;
    expect(drive.contact).toBe(true);
    expect(drive.pitch).toBe(0);
    expect(drive.clap).toBeGreaterThan(0);
    const lifted = skatingPose({ ...stride, cycle: 0.74 }, 100, 400).left;
    expect(lifted.contact).toBe(false);
    expect(lifted.ankle.z).toBeGreaterThan(SKATING_POSE.ankle);
    expect(lifted.clap).toBe(0);
  });
  it('releases the finish lunge, raising a hand only after a win', () => {
    const line = skatingPose(stride, 500, 0);
    const coast = skatingPose({ ...stride, coast: 1 }, 500, 0);
    const win = skatingPose({ ...stride, coast: 1, won: true }, 500, 0);
    expect(coast.head.z).toBeGreaterThan(line.head.z);
    expect(coast.leftArm.hand.z).toBeLessThan(coast.hip.z);
    expect(win.leftArm.hand.z).toBeGreaterThan(win.head.z);
    expect(win.left.contact && win.right.contact).toBe(true);
  });
  it('uses the banked cameras only inside turns and always gives priority to the line', () => {
    const first = { ...player, sAlongOval: B.enterCurveM + 3 };
    expect(resolveEffectiveCameraMode(race, first)).toBe('chase_cam');
    expect(
      resolveEffectiveCameraMode(race, {
        ...first,
        sAlongOval: first.sAlongOval + race.geometry.lapLengthM / 2,
      })
    ).toBe('ice_level');
    expect(resolveEffectiveCameraMode(race, { ...first, distanceM: 480 })).toBe('tv_oval');
    const manual = { ...race, cameraPref: 'ice_level' as const };
    expect(resolveEffectiveCameraMode(manual, first)).toBe('ice_level');
    expect(resolveEffectiveCameraMode(manual, { ...first, distanceM: 500 })).toBe('photofinish');
  });
});

it('offers the low camera on distance races without cycling into an unsupported shot', () => {
  expect(cameraForDistance('5000m', 'chase_cam')).toBe('tv_oval');
  expect(nextCamera('5000m', 'auto')).toBe('ice_level');
  expect(nextCamera('500m', 'auto')).toBe('chase_cam');
  expect(nextCamera('500m', 'chase_cam')).toBe('ice_level');
  expect(nextCamera('5000m', 'ice_level')).toBe('tv_oval');
  expect(nextCamera('5000m', 'tv_oval')).toBe('auto');
});

describe('finish replay', () => {
  const lap = race.geometry.lapLengthM;
  const snapshot = (raceClockSec: number, sAlongOval: number): RaceSimulationState => ({
    ...race,
    raceClockSec,
    skaters: [
      { ...player, distanceM: 450 + raceClockSec, sAlongOval },
      { ...rival, distanceM: 440 + raceClockSec, sAlongOval: lap - 20 + raceClockSec },
    ],
  });
  it('wraps track positions and stride phases over their shortest arcs without replaying events', () => {
    const record = new FinishReplay();
    const poses = new Map([[player.id, { ...stride, cycle: 0.98 }]]);
    record.capture(snapshot(2, lap - 1), poses);
    poses.set(player.id, { ...stride, cycle: 0.02 });
    record.capture(snapshot(2.2, 1), poses);
    poses.clear();
    const mid = record.at(0.1);
    expect(mid.state.skaters[0].sAlongOval).toBeCloseTo(0, 4);
    expect(mid.poses.get(player.id)!.cycle).toBeCloseTo(0, 4);
    expect(record.at(0).poses.get(player.id)!.cycle).toBe(0.98);
    expect(mid.state.events).toEqual([]);
  });
  it('recognises the rounded slider maximum as the exact end, so play restarts the replay', () => {
    const record = new FinishReplay();
    record.capture(snapshot(44.91, lap - 50), new Map());
    record.capture({ ...snapshot(48.49, 0), phase: 'finished' }, new Map());
    expect(record.duration).toBeGreaterThan(3.58);
    expect(record.seekTime(3.58)).toBe(record.duration);
    expect(record.seekTime(3.579)).toBe(3.579);
    expect(record.seekTime(0)).toBe(0);
  });
  it('keeps the finish when two frames round to the same hundredth', () => {
    const record = new FinishReplay();
    record.capture(snapshot(2, lap - 1), new Map());
    record.capture(snapshot(2.1, lap - 0.02), new Map());
    record.capture({ ...snapshot(2.1, 0), phase: 'finished' }, new Map());
    expect(record.at(Infinity).state.skaters[0].sAlongOval).toBe(0);
    expect(record.at(0.05).state.skaters[0].sAlongOval).toBeCloseTo(lap - 0.5, 6);
  });
  it('limits recording to the final approach and rejects duplicate or late frames', () => {
    const record = new FinishReplay();
    for (const raceClockSec of [1, 2]) record.capture({ ...race, raceClockSec }, new Map());
    expect(record.duration).toBe(0);
    for (let i = 0; i < 100; i++) record.capture(snapshot(i / 20, i), new Map());
    record.capture(snapshot(4.95, 123), new Map());
    expect(record.at(Infinity).state.skaters[0].sAlongOval).toBe(99);
    const finish = snapshot(5, 100);
    finish.phase = 'finished';
    finish.skaters[1].distanceM = 500;
    record.capture(finish, new Map());
    record.capture(snapshot(5.1, 101), new Map());
    expect(record.duration).toBeLessThanOrEqual(B.replaySec);
    expect(record.duration).toBeGreaterThan(B.replaySec - 0.1);
    expect(record.at(Infinity).state.raceClockSec).toBe(5);
    expect(record.at(Infinity).state.skaters[1].distanceM).toBeCloseTo(
      444.95 + 0.05 * rival.speedMs,
      4
    );
    expect(finish.skaters[1].distanceM).toBe(500);
    expect(finish.phase).toBe('finished');
  });
});

it('pans edge sounds on each transfer, cues a pass once and disconnects the mix', () => {
  const param = () => ({ value: 0, setTargetAtTime: vi.fn() });
  const node = () => ({ connect: vi.fn(), disconnect: vi.fn() });
  const pans = [
    { ...node(), pan: param() },
    { ...node(), pan: param() },
  ];
  const source = { ...node(), start: vi.fn(), stop: vi.fn() };
  let n = 0;
  const audio = {
    sampleRate: 100,
    currentTime: 1,
    createBuffer: () => ({ getChannelData: () => new Float32Array(150) }),
    createBufferSource: () => source,
    createGain: () => ({ ...node(), gain: param() }),
    createBiquadFilter: () => ({ ...node(), frequency: param(), Q: param() }),
    createStereoPanner: () => pans[n++],
  };
  const cue = vi.fn();
  const mix = new SkatingSoundscape(
    audio as unknown as AudioContext,
    node() as unknown as AudioNode,
    cue
  );
  function update(cycle: number, gap: number) {
    audio.currentTime += 0.1;
    mix.update(
      { ...race, skaters: [player, { ...rival, distanceM: player.distanceM + gap }] },
      new Map([[player.id, { ...stride, cycle }]])
    );
  }
  update(0.3, 1);
  expect(pans[0].pan.setTargetAtTime).toHaveBeenLastCalledWith(
    -MIX.pan,
    audio.currentTime,
    MIX.attack
  );
  update(0.8, -1);
  expect(pans[0].pan.setTargetAtTime).toHaveBeenLastCalledWith(
    MIX.pan,
    audio.currentTime,
    MIX.attack
  );
  update(0.81, 1);
  update(0.82, -1);
  expect(cue.mock.calls.map((args) => args[1])).toEqual([false, true]);
  mix.stop();
  expect(source.stop).toHaveBeenCalledOnce();
  expect(source.disconnect).toHaveBeenCalledOnce();
  for (const pan of pans) expect(pan.disconnect).toHaveBeenCalledOnce();
});
