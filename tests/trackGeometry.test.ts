import { describe, expect, it } from 'vitest';
import {
  computeDistanceRaceLayout,
  computeStaggerOffsetM,
  computeTrackGeometry,
  getCurveCountForDistance,
  getLaneLateralOffsetM,
  getOvalSegmentAtS,
  isInCrossoverZone,
  normalizeS,
  projectOvalPosition,
} from '../src/engine/trackGeometry';
import { isCrossoverRequiredOnPass } from '../src/engine/isuRules';
import { computeCanonicalDs } from '../src/engine/physics';
import type { DistanceId, LaneId } from '../src/types/domain';

describe('Parametric Track Geometry (333–500 m)', () => {
  it('computes exact preset ovals (333, 400, 450, 500) and lane circumference deltas', () => {
    for (const lapLengthM of [333, 400, 450, 500]) {
      const geo = computeTrackGeometry(lapLengthM);
      expect(geo.lapLengthM).toBe(lapLengthM);
      expect(geo.innerLapM).toBeCloseTo(lapLengthM, 6);
      expect(geo.straightLengthM).toBeGreaterThan(0);
      expect(geo.innerCurveRadiusM).toBeGreaterThanOrEqual(18);
      expect(geo.outerCurveRadiusM).toBeCloseTo(
        geo.innerCurveRadiusM + geo.laneWidthM,
        6
      );
      expect(
        2 * geo.straightLengthM + 2 * Math.PI * geo.innerCurveRadiusM
      ).toBeCloseTo(lapLengthM, 6);
      expect(
        2 * geo.segmentLengthS.straightM + 2 * geo.segmentLengthS.curveM
      ).toBeCloseTo(lapLengthM, 6);
      expect(geo.outerLapM - geo.innerLapM).toBeCloseTo(
        2 * Math.PI * geo.laneWidthM,
        6
      );
    }

    const std400 = computeTrackGeometry(400);
    expect(std400.innerCurveRadiusM).toBe(25);
    expect(std400.outerCurveRadiusM).toBe(29);
    expect(std400.outerLapM - std400.innerLapM).toBeCloseTo(
      2 * Math.PI * 4.0,
      6
    );
  });

  it('handles intermediate float track lengths and safely clamps out-of-range inputs', () => {
    const g375 = computeTrackGeometry(375);
    const g420 = computeTrackGeometry(420);
    const g3335 = computeTrackGeometry(333.5);

    expect(g375.lapLengthM).toBe(375);
    expect(g375.innerLapM).toBeCloseTo(375, 6);
    expect(g375.straightLengthM).toBeGreaterThan(0);
    expect(g375.innerCurveRadiusM).toBeGreaterThanOrEqual(18);

    expect(g420.lapLengthM).toBe(420);
    expect(g420.innerLapM).toBeCloseTo(420, 6);

    expect(g3335.lapLengthM).toBeCloseTo(333.5, 6);
    expect(g3335.innerLapM).toBeCloseTo(333.5, 6);

    expect(computeTrackGeometry(250).lapLengthM).toBe(333);
    expect(computeTrackGeometry(650).lapLengthM).toBe(500);
    expect(computeTrackGeometry(Number.NaN).lapLengthM).toBe(400);
    expect(computeTrackGeometry(Number.POSITIVE_INFINITY).lapLengthM).toBe(400);
  });

  it('partitions segments and places crossoverZone cleanly on the backstraight', () => {
    for (const lapLengthM of [333, 400, 450, 500]) {
      const geo = computeTrackGeometry(lapLengthM);
      expect(geo.crossoverZone.startS).toBeCloseTo(geo.segmentLengthS.curveM, 6);
      expect(geo.crossoverZone.endS).toBeCloseTo(lapLengthM / 2, 6);
      expect(geo.crossoverZone.endS - geo.crossoverZone.startS).toBeCloseTo(
        geo.straightLengthM,
        6
      );

      expect(getOvalSegmentAtS(geo, 1)).toBe('curve1');
      expect(
        getOvalSegmentAtS(geo, geo.crossoverZone.startS + 1)
      ).toBe('crossover_straight');
      expect(
        isInCrossoverZone(geo, geo.crossoverZone.startS + 1)
      ).toBe(true);
      expect(isInCrossoverZone(geo, 1)).toBe(false);
      expect(getOvalSegmentAtS(geo, lapLengthM / 2 + 1)).toBe('curve2');
      expect(getOvalSegmentAtS(geo, lapLengthM - 1)).toBe('home_straight');
    }
  });

  it('computes fractional lap counts and stagger offsets across distances and ovals', () => {
    const g400 = computeTrackGeometry(400);
    const g333 = computeTrackGeometry(333);
    const g500 = computeTrackGeometry(500);

    const layout500on400 = computeDistanceRaceLayout(g400, '500m', 'men');
    expect(layout500on400.exactLaps).toBeCloseTo(1.25, 6);
    expect(layout500on400.totalLaps).toBe(2);
    // 500m on 400m has 2 curves (1 inner + 1 outer for both starters) -> 0 stagger
    expect(layout500on400.staggerOffsetM).toBeCloseTo(0, 4);

    const layout500on333 = computeDistanceRaceLayout(g333, '500m', 'men');
    expect(layout500on333.exactLaps).toBeCloseTo(500 / 333, 6);
    expect(layout500on333.totalLaps).toBe(2);
    // 500m on 333m starts inside partial curve2 -> exact partial-curve stagger (> 8 m)
    expect(layout500on333.staggerOffsetM).toBeGreaterThan(8);
    expect(layout500on333.staggerOffsetM).toBeLessThan(Math.PI * g333.laneWidthM);

    const layout500on500 = computeDistanceRaceLayout(g500, '500m', 'men');
    expect(layout500on500.exactLaps).toBeCloseTo(1.0, 6);
    expect(layout500on500.totalLaps).toBe(1);

    const layout1000on400 = computeDistanceRaceLayout(g400, '1000m', 'men');
    expect(layout1000on400.exactLaps).toBeCloseTo(2.5, 6);
    expect(layout1000on400.totalLaps).toBe(3);
    // 1000m on 400m has 5 curves (pass #1 omitted, pass #2 swaps -> 3-curve outer differential)
    expect(computeStaggerOffsetM(g400, '1000m', 'men')).toBeCloseTo(30.7659, 3);
    expect(computeStaggerOffsetM(g400, '1000m', 'men')).toBeLessThan(
      3 * Math.PI * g400.laneWidthM + 1e-6
    );

    expect(getCurveCountForDistance(g400, '500m', 'men')).toBe(2);
    expect(getCurveCountForDistance(g400, '1000m', 'men')).toBe(5);
    expect(getCurveCountForDistance(g400, '1500m', 'men')).toBe(7);

    const mass400 = computeDistanceRaceLayout(g400, 'mass_start', 'men');
    expect(mass400.totalLaps).toBe(16);
    expect(mass400.intermediateSprintLaps).toEqual([4, 8, 12]);

    const mass500 = computeDistanceRaceLayout(g500, 'mass_start', 'men');
    expect(mass500.totalLaps).toBe(13);
    expect(mass500.intermediateSprintLaps).toHaveLength(3);

    const pursuitMen = computeDistanceRaceLayout(g400, 'team_pursuit', 'men');
    const pursuitWomen = computeDistanceRaceLayout(g400, 'team_pursuit', 'women');
    expect(pursuitMen.totalLaps).toBe(8);
    expect(pursuitWomen.totalLaps).toBe(6);

    // Verify inner & outer staggers equalize physical curve+straight finish distance on 1000m/400m
    expect(
      normalizeS(layout1000on400.innerStartS + layout1000on400.innerCanonicalTotalS, 400)
    ).toBeCloseTo(0, 4);
    expect(
      normalizeS(layout1000on400.outerStartS + layout1000on400.outerCanonicalTotalS, 400)
    ).toBeCloseTo(0, 4);
  });

  it('provides C1-continuous 2D/2.5D projection and accurate outer lane normal offset', () => {
    const geo = computeTrackGeometry(400);
    const joinPoints = [
      0,
      geo.segmentLengthS.curveM,
      geo.segmentLengthS.curveM + geo.straightLengthM,
      2 * geo.segmentLengthS.curveM + geo.straightLengthM,
    ];

    for (const sJoin of joinPoints) {
      const before = projectOvalPosition(geo, normalizeS(sJoin - 1e-5, 400), 0);
      const after = projectOvalPosition(geo, normalizeS(sJoin + 1e-5, 400), 0);
      expect(before.x).toBeCloseTo(after.x, 3);
      expect(before.y).toBeCloseTo(after.y, 3);

      const angleDiff = Math.abs(
        Math.atan2(
          Math.sin(before.headingRad - after.headingRad),
          Math.cos(before.headingRad - after.headingRad)
        )
      );
      expect(angleDiff).toBeLessThan(1e-3);
    }

    const inner0 = projectOvalPosition(geo, 0, getLaneLateralOffsetM(geo, 'inner'));
    const outer0 = projectOvalPosition(geo, 0, getLaneLateralOffsetM(geo, 'outer'));
    const radialDist = Math.hypot(outer0.x - inner0.x, outer0.y - inner0.y);
    expect(radialDist).toBeCloseTo(geo.laneWidthM, 5);
  });

  it('clamps normalizeS strictly to [0, lapLengthM) at IEEE-754 boundaries and keeps staggerOffsetM in [0, L)', () => {
    expect(normalizeS(-1e-13, 450)).toBe(0);
    expect(normalizeS(-1e-15, 400)).toBe(0);
    expect(normalizeS(450 - 1e-12, 450)).toBe(0);
    expect(normalizeS(1e-12, 400)).toBe(0);
    expect(Object.is(normalizeS(-0, 400), -0)).toBe(false);

    const distances: DistanceId[] = ['500m', '1000m', '1500m', '3000m', '5000m', '10000m'];
    for (const L of [333, 333.5, 375, 400, 420, 450, 500]) {
      const geo = computeTrackGeometry(L);
      for (const distId of distances) {
        const layout = computeDistanceRaceLayout(geo, distId, 'men');
        expect(layout.staggerOffsetM).toBeGreaterThanOrEqual(0);
        expect(layout.staggerOffsetM).toBeLessThan(L);
      }
    }
  });

  it('guarantees zero-drift forward closure (< 0.1m) and exact normalized closure across 333..500m and all individual distances', () => {
    const individualDistances: DistanceId[] = [
      '500m',
      '1000m',
      '1500m',
      '3000m',
      '5000m',
      '10000m',
    ];

    // Sweep all 2028 combinations (333..500 integer + 333.5 x 6 distances x 2 lanes) for canonical closure
    const allTrackLengths: number[] = [333.5];
    for (let L = 333; L <= 500; L += 1) {
      allTrackLengths.push(L);
    }

    for (const L of allTrackLengths) {
      const geo = computeTrackGeometry(L);
      for (const distId of individualDistances) {
        const layout = computeDistanceRaceLayout(geo, distId, 'men');
        expect(layout.staggerOffsetM).toBeGreaterThanOrEqual(0);
        expect(layout.staggerOffsetM).toBeLessThan(L);
        const inRem = normalizeS(
          layout.innerStartS + layout.innerCanonicalTotalS,
          L
        );
        const outRem = normalizeS(
          layout.outerStartS + layout.outerCanonicalTotalS,
          L
        );
        expect(Math.min(inRem, L - inRem)).toBeLessThan(1e-6);
        expect(Math.min(outRem, L - outRem)).toBeLessThan(1e-6);
      }
    }

    // Zero-drift forward simulation parity check on key presets including 1000m/1500m & 420m topological gap
    for (const L of [333, 333.5, 375, 400, 420, 450, 500]) {
      const geo = computeTrackGeometry(L);
      for (const distId of individualDistances) {
        const layout = computeDistanceRaceLayout(geo, distId, 'men');
        for (const startLane of ['inner', 'outer'] as const) {
          let lane: LaneId = startLane;
          let s = startLane === 'inner' ? layout.innerStartS : layout.outerStartS;
          const expectedCanS =
            startLane === 'inner'
              ? layout.innerCanonicalTotalS
              : layout.outerCanonicalTotalS;
          const override =
            startLane === 'inner'
              ? layout.innerInitialZoneOverride
              : layout.outerInitialZoneOverride;

          let inZone = isInCrossoverZone(geo, s);
          let passes = override ? override.crossoverPasses : inZone ? 1 : 0;
          const pass1Ratio =
            passes === 0 || !inZone
              ? null
              : (geo.crossoverZone.endS - s) / geo.straightLengthM;
          let mustSwap = override
            ? override.mustSwapPass
            : inZone && isCrossoverRequiredOnPass(distId, 1, pass1Ratio);

          let physRemaining = layout.targetDistanceM;
          let canonCovered = 0;
          while (physRemaining > 1e-6) {
            const dPhys = Math.min(0.05, physRemaining);
            const lat = getLaneLateralOffsetM(geo, lane);
            const ds = computeCanonicalDs(geo, s, lane, lat, dPhys);
            canonCovered += ds;
            physRemaining -= dPhys;
            s = normalizeS(s + ds, L);

            const nextInZone = isInCrossoverZone(geo, s);
            if (!inZone && nextInZone) {
              passes += 1;
              inZone = true;
              mustSwap = isCrossoverRequiredOnPass(distId, passes, pass1Ratio);
            }
            if (nextInZone && mustSwap) {
              const zp = (s - geo.crossoverZone.startS) / geo.straightLengthM;
              if (zp >= 0.35) {
                lane = lane === 'inner' ? 'outer' : 'inner';
                mustSwap = false;
              }
            }
            if (inZone && !nextInZone) {
              inZone = false;
              mustSwap = false;
            }
          }

          expect(Math.min(s, L - s)).toBeLessThan(0.1);
          expect(Math.abs(canonCovered - expectedCanS)).toBeLessThan(0.1);
        }
      }
    }
  });

  it('prevents Phase-2 start collisions (mustSwapPass: true at gap <= 2.5m) across 333..500m and separates 3000m@379 / 10000m@349', () => {
    const individualDistances: DistanceId[] = [
      '500m',
      '1000m',
      '1500m',
      '3000m',
      '5000m',
      '10000m',
    ];
    const trackLengths: number[] = [333.5];
    for (let L = 333; L <= 500; L += 1) {
      trackLengths.push(L);
    }

    for (const category of ['men', 'women'] as const) {
      for (const L of trackLengths) {
        const geo = computeTrackGeometry(L);
        for (const distId of individualDistances) {
          const layout = computeDistanceRaceLayout(geo, distId, category);
          const inZoneIn = isInCrossoverZone(geo, layout.innerStartS);
          const inZoneOut = isInCrossoverZone(geo, layout.outerStartS);
          if (inZoneIn && inZoneOut) {
            const rawDiff = Math.abs(layout.innerStartS - layout.outerStartS);
            const gap = Math.min(rawDiff, L - rawDiff);
            const pass1In = (geo.crossoverZone.endS - layout.innerStartS) / geo.straightLengthM;
            const mustIn = layout.innerInitialZoneOverride
              ? layout.innerInitialZoneOverride.mustSwapPass
              : isCrossoverRequiredOnPass(distId, 1, pass1In);

            if (gap <= 2.5) {
              // Inner skater yields to outer under ISU rules; must never be forced to swap into outer at <= 2.5m gap
              expect(mustIn).toBe(false);
            }
          }
        }
      }
    }

    for (const [L, distId] of [
      [379, '3000m'],
      [349, '10000m'],
    ] as const) {
      const geo = computeTrackGeometry(L);
      const layout = computeDistanceRaceLayout(geo, distId, 'men');
      const rawDiff = Math.abs(layout.innerStartS - layout.outerStartS);
      const gap = Math.min(rawDiff, L - rawDiff);
      expect(gap).toBeCloseTo(Math.PI * geo.laneWidthM, 2);
      expect(layout.innerInitialZoneOverride?.mustSwapPass ?? false).toBe(false);
      expect(layout.outerInitialZoneOverride?.mustSwapPass ?? false).toBe(false);
    }
  });
});
