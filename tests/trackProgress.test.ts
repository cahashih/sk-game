import { describe, expect, it } from 'vitest';
import { computeTrackGeometry, getLaneLateralOffsetM } from '../src/engine/trackGeometry';
import { computeTrackProgress } from '../src/ui/race/trackProgress';

describe('computeTrackProgress', () => {
  const geom = computeTrackGeometry(400);
  const { curveM, straightM } = geom.segmentLengthS;
  const innerLat = getLaneLateralOffsetM(geom, 'inner');
  const outerLat = getLaneLateralOffsetM(geom, 'outer');

  it('reports straight middle progress and remaining metres to curve on 400m oval', () => {
    const s = curveM + straightM * 0.5;
    const res = computeTrackProgress(geom, s, innerLat, 600);
    expect(res.segment).toBe('straight');
    expect(res.next).toBe('curve');
    expect(res.fraction).toBeCloseTo(0.5, 4);
    expect(res.metersToNext).toBeCloseTo(straightM * 0.5, 4);
  });

  it('scales remaining curve metres by outer lane radius', () => {
    const s = curveM * 0.25;
    const innerRes = computeTrackProgress(geom, s, innerLat, 600);
    const outerRes = computeTrackProgress(geom, s, outerLat, 600);

    const expectedOuter =
      curveM * 0.75 * ((geom.innerCurveRadiusM + outerLat) / geom.innerCurveRadiusM);
    expect(outerRes.segment).toBe('curve');
    expect(outerRes.next).toBe('straight');
    expect(outerRes.fraction).toBeCloseTo(0.25, 4);
    expect(outerRes.metersToNext).toBeCloseTo(expectedOuter, 4);
    expect(outerRes.metersToNext).toBeGreaterThan(innerRes.metersToNext);
  });

  it('switches next target to finish on the final straight when finish is closer than curve', () => {
    const s = 2 * curveM + straightM + 20;
    const earlierLap = computeTrackProgress(geom, s, innerLat, 450);
    expect(earlierLap.segment).toBe('straight');
    expect(earlierLap.next).toBe('curve');

    const finalApproach = computeTrackProgress(geom, s, innerLat, 25);
    expect(finalApproach.segment).toBe('straight');
    expect(finalApproach.next).toBe('finish');
    expect(finalApproach.metersToNext).toBeCloseTo(25, 4);
  });

  it('wraps cleanly across s = lapLength boundary', () => {
    const beforeWrap = computeTrackProgress(geom, geom.lapLengthM - 0.1, innerLat, 200);
    expect(beforeWrap.segment).toBe('straight');
    expect(beforeWrap.next).toBe('curve');
    expect(beforeWrap.metersToNext).toBeCloseTo(0.1, 3);
    expect(beforeWrap.fraction).toBeGreaterThan(0.99);

    const afterWrap = computeTrackProgress(geom, geom.lapLengthM + 0.1, innerLat, 200);
    expect(afterWrap.segment).toBe('curve');
    expect(afterWrap.next).toBe('straight');
    expect(afterWrap.fraction).toBeLessThan(0.01);
  });
});
