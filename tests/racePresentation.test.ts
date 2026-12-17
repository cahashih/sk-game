import { describe, expect, it } from 'vitest';
import { createHomeCareer } from '../src/config/athlete';
import { TRACK_SCENE as T, laneEdges } from '../src/config/trackScene';
import { computeTrackGeometry, getLaneLateralOffsetM } from '../src/engine/trackGeometry';
import {
  broadcastAngle,
  buildSideCamera,
  projectSample,
  sampleTrack,
} from '../src/render/sceneCamera';
import { finishSupports } from '../src/render/finishGantry';
import { sanitizeCareerState } from '../src/sdk/platform';
import { createInitialSimFromStore } from '../src/ui/race/prepareRace';
import { useGameStore } from '../src/store/gameStore';
import { raceStride } from '../src/render/raceStride';
import { STUDIO } from '../src/config/studioMotion';

describe('race presentation', () => {
  it('starts fresh and legacy careers on sprung heels and honours the training lock', () => {
    const original = useGameStore.getState().career;
    const home = createHomeCareer();
    try {
      for (const lock of [undefined, false, true]) {
        const career = sanitizeCareerState({ ...home, starterHeelLocked: lock }, home);
        useGameStore.setState({ career });
        const { art } = createInitialSimFromStore();
        expect(art.fixedBlade).toBe(lock === true);
        const pose = {
          cycle: STUDIO.contactEnd,
          burst: false,
          lean: 0,
          turn: 0,
          effort: 1,
          tuck: 0,
          impulse: 0,
        };
        const { left } = raceStride(pose, 150, 350, art.fixedBlade).frame;
        expect(left.clap).toBeCloseTo(lock ? 0 : STUDIO.clapAngle);
      }
      useGameStore.setState({
        career: {
          ...home,
          starterHeelLocked: true,
          equippedGear: { ...home.equippedGear, blades: 'blades_t2_viking' },
        },
      });
      expect(createInitialSimFromStore().art.fixedBlade).toBe(false);
    } finally {
      useGameStore.setState({ career: original });
    }
  });

  it.each([333, 400, 450, 500])(
    'centres both lanes and clears both runners on a %i m oval',
    (lap) => {
      const geom = computeTrackGeometry(lap);
      const w = geom.laneWidthM;
      const { inner, divider, outer, innerBoard, outerBoard } = laneEdges(w);
      expect(divider - inner).toBe(w);
      expect(outer - divider).toBe(w);
      expect((inner + divider) / 2).toBe(getLaneLateralOffsetM(geom, 'inner'));
      expect((divider + outer) / 2).toBe(getLaneLateralOffsetM(geom, 'outer'));
      expect(T.redWidth).toBeLessThanOrEqual(0.05);
      const [a, b] = finishSupports(w);
      expect(a - T.gateFoot / 2).toBeGreaterThan(innerBoard);
      expect(a + T.gateFoot / 2).toBeLessThan(inner);
      expect(b - T.gateFoot / 2).toBeGreaterThan(outer);
      expect(b + T.gateFoot / 2).toBeLessThan(outerBoard);
      const gate = sampleTrack(geom, 0);
      for (const yaw of [-1, 1]) {
        const { cam } = buildSideCamera(1280, 720, geom, 0, 0, 1, 0.43, yaw);
        for (const x of [a, b]) {
          const base = projectSample(cam, gate, x);
          const top = projectSample(cam, gate, x, T.gateHeight);
          expect(top.x).toBeCloseTo(base.x);
          expect(top.y).toBeLessThan(base.y);
        }
      }
    }
  );
  it('keeps the TV lens continuous over the lap seam and releases the gate zoom', () => {
    const g = computeTrackGeometry(400);
    const before = broadcastAngle(g, 399.999, 399.999);
    const after = broadcastAngle(g, 0.001, 400.001);
    expect(before.yaw).toBeCloseTo(after.yaw, 3);
    expect(after.gate).toBeCloseTo(1);
    expect(broadcastAngle(g, 30, 430).gate).toBe(0);
    expect(broadcastAngle(g, 30, 430).turn).toBeCloseTo(1);
  });
});
