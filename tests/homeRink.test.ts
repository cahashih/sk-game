import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import { createHomeCareer } from '../src/config/athlete';
import { HOME_RINK, MAP_STADIUMS, STADIUMS_CONFIG } from '../src/config/stadiums';
import { VENUE_VIEWS } from '../src/config/raceArt';
import { horizonShift } from '../src/render/backdrop';
import { makeCamera } from '../src/render/sceneCamera';
import { buildPlayerSkaterProfile } from '../src/meta/careerLogic';
import { createRaceSimulation, stepRaceSimulation } from '../src/engine/raceSimulation';
import { skate } from '../src/studio/skate';
import { Mesh, Vector3 } from 'three';
import { ART } from '../src/ui/art';
import { EQUIPMENT_ITEMS } from '../src/config/equipment';
import { STUDIO } from '../src/config/studioMotion';
import { raceStride } from '../src/render/raceStride';
import { SkatingSoundscape } from '../src/audio/SkatingSoundscape';
import type { SkateSamples, SkateCue } from '../src/audio/SkateSamples';

describe('home rink', () => {
  const push = {
    cycle: STUDIO.contactEnd,
    burst: false,
    lean: 0,
    turn: 0,
    tuck: 0,
    effort: 0,
    impulse: 0,
  };
  it('pivots the fixed skate on its toe while a clap skate leaves its runner flat', () => {
    for (const turn of [0, 0.5, 1]) {
      const { left: rigid } = raceStride({ ...push, turn }, 100, 400, true).frame;
      const { left: clap } = raceStride({ ...push, turn }, 100, 400, false).frame;
      expect(clap.clap).toBeCloseTo(STUDIO.clapAngle);
      expect(clap.origin.y).toBeCloseTo(0);
      expect(rigid.clap).toBe(0);
      expect(rigid.origin.y).toBeGreaterThan(0);
      const toe = new Vector3(0, 0, STUDIO.bladeFront).applyQuaternion(rigid.q).add(rigid.origin);
      expect(toe.y).toBeGreaterThanOrEqual(-1e-8);
      expect(toe.y).toBeLessThan(0.002);
    }
  });
  it('keeps both edge and plant samples on fixed runners and closes only a sprung heel', () => {
    const career = createHomeCareer();
    const playerProfile = buildPlayerSkaterProfile(career, HOME_RINK);
    const state = createRaceSimulation({
      distanceId: '500m',
      stadium: HOME_RINK,
      playerProfile,
      opponentProfile: { ...playerProfile, id: 'opponent' },
      category: 'men',
      cameraPref: 'auto',
      coachId: career.activeCoachId,
      seed: 1,
    });
    state.skaters[0].speedMs = 12;
    const node = () => ({
      connect() {},
      start() {},
      gain: { setTargetAtTime() {} },
      frequency: { setTargetAtTime() {} },
      Q: { value: 0 },
    });
    const audio = {
      currentTime: 1,
      sampleRate: 100,
      createBuffer: () => ({ getChannelData: () => new Float32Array(150) }),
      createBufferSource: node,
      createGain: node,
      createBiquadFilter: node,
    };
    const events: SkateCue[] = [];
    const sampler = {
      play(cue: SkateCue) {
        events.push(cue);
        return true;
      },
    };
    const mix = new SkatingSoundscape(
      audio as unknown as AudioContext,
      node() as unknown as AudioNode,
      () => {},
      sampler as unknown as SkateSamples
    );
    for (const fixed of [true, false]) {
      events.length = 0;
      for (let i = 0; i <= 100; i++)
        mix.update(
          state,
          new Map([['player', { ...push, supportSide: 1, cycle: (i % 100) / 100 }]]),
          fixed
        );
      expect(events.filter((c) => c === 'plant')).toHaveLength(2);
      expect(events.filter((c) => c === 'edge')).toHaveLength(2);
      expect(events.filter((c) => c === 'clap')).toHaveLength(fixed ? 0 : 2);
    }
  });
  it('starts on 400 m with matched blades and preserves every arena in map order', () => {
    const state = createHomeCareer();
    expect(state.cameraPref).toBe('tv_oval');
    expect(state.selectedStadiumId).toBe('vologda_lokomotiv');
    expect(state.unlockedStadiumIds).toContain(state.selectedStadiumId);
    expect(state.selectedTrackLengthM).toBe(400);
    expect(state.bladeBend).toBe(HOME_RINK.iceHardness);
    expect(MAP_STADIUMS[0]).toBe(HOME_RINK);
    expect(new Set(MAP_STADIUMS)).toEqual(new Set(STADIUMS_CONFIG));
    expect(HOME_RINK.media.sourceUrl).not.toContain('Dynamo');
  });
  it('ships a local view for each venue and separate views for opposite straights', () => {
    const paths = new Set<string>();
    for (const stadium of MAP_STADIUMS) {
      for (const path of VENUE_VIEWS[stadium.id]) {
        expect(existsSync('public/' + path)).toBe(true);
        expect(paths.has(path)).toBe(false);
        paths.add(path);
      }
    }
    expect(VENUE_VIEWS[HOME_RINK.id]).toHaveLength(2);
    const shift = (angle: number) =>
      horizonShift(makeCamera(0, 0, 1, Math.sin(angle), Math.cos(angle)), 1024, 640);
    expect(shift(Math.PI) - shift(0)).toBeCloseTo(1024);
    expect(shift(Math.PI - 1e-8) - shift(-Math.PI + 1e-8)).toBeCloseTo(2048);
  });
  it('has a separate image for each item and resets boot finish between atlas draws', () => {
    const icons = EQUIPMENT_ITEMS.map((i) => ART.gear(i.id));
    expect(new Set(icons).size).toBe(icons.length);
    for (const icon of icons) expect(existsSync('public/' + icon)).toBe(true);
    const boot = skate();
    const shell = boot.upper.getObjectByName('boot-shell') as Mesh;
    for (const tier of [1, 2, 3, 0]) {
      boot.dress(tier);
      expect((shell.material as import('three').ShaderMaterial).uniforms.bootTier.value).toBe(tier);
    }
  });
  it.each(['mass_start', 'team_pursuit'] as const)(
    'has a playable first race on home ice in %s',
    (distanceId) => {
      const career = createHomeCareer();
      const playerProfile = buildPlayerSkaterProfile(career, HOME_RINK);
      let s = createRaceSimulation({
        distanceId,
        stadium: HOME_RINK,
        playerProfile,
        opponentProfile: { ...playerProfile, id: 'opponent', name: 'Rival' },
        category: 'men',
        cameraPref: 'auto',
        coachId: career.activeCoachId,
        seed: 1234,
      });
      let launch = false,
        draft = false,
        seconds = 0,
        last = -1;
      const limit = distanceId === 'team_pursuit' ? 240 : 25;
      for (; seconds < limit && s.phase !== 'finished'; seconds += 0.05) {
        const start = !launch && s.phase === 'running' && s.raceClockSec >= 0.15;
        if (start) launch = true;
        const push =
          start ||
          (launch &&
            s.timeScale === 1 &&
            seconds - last > 0.32 &&
            Math.abs(s.rhythmCursor - s.rhythmWindow.center) < s.rhythmWindow.halfWidth * 0.65);
        if (push) last = seconds;
        s = stepRaceSimulation(s, 0.05, {
          paceMode: 'cruise',
          steerLateral: 0,
          swapLaneRequested: false,
          pushTriggered: push,
        });
        draft ||= s.skaters[0].inDraft;
      }
      if (distanceId === 'mass_start') expect(draft).toBe(true);
      else {
        expect(s.phase).toBe('finished');
        const team = s.skaters.filter((sk) => sk.teamId === 'player');
        expect(team).toHaveLength(3);
        expect(team.every((sk) => sk.finishTimeSec !== null)).toBe(true);
      }
    }
  );
});
