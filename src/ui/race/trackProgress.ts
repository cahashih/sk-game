import { getOvalSegmentAtS, normalizeS } from '../../engine/trackGeometry';
import type { TrackGeometry } from '../../types/domain';

export type OvalSegmentId = ReturnType<typeof getOvalSegmentAtS>;
export type TrackProgressSegment = 'straight' | 'curve';
export type TrackProgressNext = 'curve' | 'straight' | 'finish';

export interface TrackProgressInfo {
  segment: TrackProgressSegment;
  next: TrackProgressNext;
  metersToNext: number;
  fraction: number;
}

function getSegmentBounds(
  geom: TrackGeometry,
  segId: OvalSegmentId
): { segment: TrackProgressSegment; startS: number; lengthS: number; nextKind: 'curve' | 'straight' } {
  const { curveM, straightM } = geom.segmentLengthS;
  switch (segId) {
    case 'curve1':
      return { segment: 'curve', startS: 0, lengthS: curveM, nextKind: 'straight' };
    case 'crossover_straight':
      return { segment: 'straight', startS: curveM, lengthS: straightM, nextKind: 'curve' };
    case 'curve2':
      return { segment: 'curve', startS: curveM + straightM, lengthS: curveM, nextKind: 'straight' };
    case 'home_straight': {
      const startS = 2 * curveM + straightM;
      return {
        segment: 'straight',
        startS,
        lengthS: Math.max(0.01, geom.lapLengthM - startS),
        nextKind: 'curve',
      };
    }
  }
}

/**
 * Computes current oval segment ('straight' | 'curve'), upcoming transition or finish,
 * remaining physical meters along the skater's lane radius, and 0..1 segment fraction.
 */
export function computeTrackProgress(
  geom: TrackGeometry,
  sAlongOval: number,
  lateralOffsetM: number,
  remainingToFinishM: number
): TrackProgressInfo {
  const s = normalizeS(sAlongOval, geom.lapLengthM);
  const segId = getOvalSegmentAtS(geom, s);
  const { segment, startS, lengthS, nextKind } = getSegmentBounds(geom, segId);

  const inSeg = Math.max(0, Math.min(lengthS, s - startS));
  const remainingCanonical = Math.max(0, lengthS - inSeg);
  const curveScale =
    segment === 'curve' && geom.innerCurveRadiusM > 0
      ? Math.max(0.5, (geom.innerCurveRadiusM + lateralOffsetM) / geom.innerCurveRadiusM)
      : 1;
  const remainingSegmentM = remainingCanonical * curveScale;
  const safeFinishM = Math.max(0, remainingToFinishM);

  const fraction = lengthS > 0 ? Math.max(0, Math.min(1, inSeg / lengthS)) : 0;

  // On the final approach to the line, show finish distance instead of the next curve.
  if (safeFinishM <= remainingSegmentM + 0.5) {
    return {
      segment,
      next: 'finish',
      metersToNext: safeFinishM,
      fraction,
    };
  }

  return {
    segment,
    next: nextKind,
    metersToNext: remainingSegmentM,
    fraction,
  };
}
