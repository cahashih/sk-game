import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createHomeCareer } from '../src/config/athlete';
import { FACES, heroPath, portraitPath } from '../src/config/appearance';
import { HOME_RINK } from '../src/config/stadiums';
import { STEADY } from '../src/config/endurance';
import { buildPlayerSkaterProfile } from '../src/meta/careerLogic';
import { createRaceSimulation, stepRaceSimulation } from '../src/engine/raceSimulation';
import { cruisePreset } from '../src/engine/powerControl';
import { distanceEffort } from '../src/engine/endurance';
import { computeEffectiveModifiers } from '../src/engine/physics';
import { sanitizeCareerState } from '../src/sdk/platform';
import { SkaterAnimation } from '../src/render/skaterAnimation';
import { athlete } from '../src/studio/athlete';
import type { DistanceId, RaceSimulationState } from '../src/types/domain';

const profile = buildPlayerSkaterProfile(createHomeCareer(), HOME_RINK);
const mods = computeEffectiveModifiers(profile, HOME_RINK, 'veteran_mentor');
function initial(distanceId: DistanceId) {
  return createRaceSimulation({
    distanceId,
    stadium: HOME_RINK,
    trackLengthOverrideM: 400,
    playerStartLane: 'inner',
    playerProfile: profile,
    opponentProfile: { ...profile, id: 'opp' },
    category: 'men',
    cameraPref: 'auto',
    coachId: 'veteran_mentor',
    seed: 777,
  });
}
const player = (s: RaceSimulationState) => s.skaters.find((sk) => sk.isPlayer)!;
function run(distance: DistanceId, full: boolean) {
  let s = initial(distance);
  for (let i = 0; i < 20000 && !player(s).finishTimeSec && s.phase !== 'dq'; i++) {
    s = stepRaceSimulation(s, 0.1, {
      pushTriggered: s.control?.turn === 'open',
      swapLaneRequested: s.mustSwapThisStraight,
      paceMode: 'cruise',
      steerLateral: 0,
      powerPct: full ? 100 : (player(s).steadyPower ?? 70),
    });
  }
  expect(s.phase).toBe('finished');
  return player(s);
}

describe('distance effort', () => {
  it('keeps recovery and cruising shortcuts distinct under fatigue', () => {
    expect(cruisePreset(45)).toBe(70);
    expect(cruisePreset(42)).toBe(70);
    expect(cruisePreset(62)).toBe(62);
  });
  it.each(['3000m', '5000m', '10000m'] as const)(
    'rewards pacing over holding 100%% for %s',
    (distance) => {
      const sprint = run(distance, true),
        paced = run(distance, false);
      expect(sprint.finishTimeSec!).toBeGreaterThan(paced.finishTimeSec! * 1.1);
      expect(sprint.isBonked).toBe(true);
      expect(sprint.deliveredPower!).toBeLessThan(50);
      expect(paced.staminaPct!).toBeGreaterThan(0);
      expect(paced.staminaPct!).toBeLessThan(60);
      expect(sprint.cadenceRpm).toBeLessThan(paced.cadenceRpm);
    }
  );
  it('lets legs recover without regenerating endurance', () => {
    const sk = player(initial('5000m'));
    const effort = (power: number) => distanceEffort(sk, power, 69, 0, mods, 1);
    expect(effort(100).output.lactateRatePerSec).toBeGreaterThan(0);
    const spent = sk.staminaPct!;
    expect(effort(45).output.lactateRatePerSec).toBeLessThan(0);
    expect(sk.staminaPct!).toBeLessThan(spent);
    sk.staminaPct = 0;
    effort(100);
    expect(sk.deliveredPower!).toBeLessThan(45);
  });
  it('responds to wind and drafting', () => {
    const sample = (wind: number, inDraft = false) => {
      const sk = { ...player(initial('10000m')), inDraft };
      distanceEffort(sk, 70, 62, wind, mods, 10);
      return sk;
    };
    expect(sample(-3).staminaPct!).toBeGreaterThan(sample(3).staminaPct!);
    expect(sample(-3).steadyPower!).toBeLessThan(sample(0).steadyPower!);
    expect(sample(1, true).steadyPower!).toBeGreaterThan(sample(1).steadyPower!);
  });
  it('rests both arms when depleted and restores a sprint only with available power', () => {
    const sk = {
      ...player(initial('5000m')),
      distanceM: 200,
      paceMode: 'spurt' as const,
      steadyPower: 69,
    };
    const animation = new SkaterAnimation();
    const sample = (actual: number, time: number) =>
      animation.advance(
        { ...sk, deliveredPower: actual },
        'running',
        false,
        time,
        false,
        undefined,
        25,
        '5000m',
        100
      );
    expect(sample(100, 0).arms).toBe(2);
    expect(sample(46, 2).arms!).toBeLessThan(0.01);
    expect(sample(46, 3).effort).toBeLessThan(0.01);
    expect(STEADY['500m']).toBeUndefined();
  });
});

describe('athlete identity', () => {
  it('preserves independent faces, handles old and invalid saves', () => {
    const career = createHomeCareer();
    const clean = (faces: typeof career.faces) => sanitizeCareerState({ ...career, faces }, career);
    expect(clean({ men: 2, women: 7 }).faces).toEqual({ men: 2, women: 7 });
    expect(clean({ women: 100 }).faces?.women).toBe(0);
    expect(clean(undefined).faces?.men).toBe(0);
  });
  it.each(['mass_start', 'team_pursuit'] as const)(
    'gives each %s skater a distinct face',
    (mode) => {
      const ids = initial(mode).skaters.map((sk) => sk.faceId);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids).toEqual(initial(mode).skaters.map((sk) => sk.faceId));
    }
  );
  it('switches real geometry and binds every portrait to its profile', () => {
    const model = athlete(new Uint8Array(readFileSync('src/studio/mesh/suit.bin')).buffer);
    const geo = model.body.geometry;
    const delta = geo.getAttribute('femaleDelta');
    expect(delta.count).toBe(geo.attributes.position.count);
    expect(Math.max(...delta.array)).toBeGreaterThan(0.015);
    for (const category of ['men', 'women'] as const)
      for (const id of FACES.keys()) {
        model.appearance(category === 'women', id);
        expect(model.body.material.uniforms.division.value).toBe(Number(category === 'women'));
        for (const pose of ['', 'win', 'rest', 'race'] as const)
          expect(existsSync('public/' + portraitPath(category, id, pose))).toBe(true);
        expect(existsSync('public/' + heroPath(category, id))).toBe(true);
      }
    model.dispose();
  });
});
