import { useMemo } from 'react';
import { getOvalSegmentAtS, normalizeS, projectOvalPosition } from '../../engine/trackGeometry';
import { t, type SupportedLang } from '../../i18n';
import type { RaceSkaterState, TrackGeometry } from '../../types/domain';
import { computeTrackProgress, type OvalSegmentId } from './trackProgress';

export interface TrackProgressProps {
  geometry: TrackGeometry;
  player: Pick<RaceSkaterState, 'sAlongOval' | 'lateralOffsetM'>;
  rival: Pick<RaceSkaterState, 'sAlongOval' | 'lateralOffsetM'> | null;
  remainingToFinishM: number;
  lang: SupportedLang;
}

interface MiniOvalMap {
  segments: Record<OvalSegmentId, string>;
  finishLine: { x1: number; y1: number; x2: number; y2: number };
  toSvg: (s: number, lat: number) => { x: number; y: number };
}

const SVG_W = 120;
const SVG_H = 56;
const SVG_PAD = 8;

function buildMiniOvalMap(geom: TrackGeometry): MiniOvalMap {
  const midLat = geom.laneWidthM * 0.5;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const boundSamples = 64;
  for (let i = 0; i < boundSamples; i += 1) {
    const s = (i / boundSamples) * geom.lapLengthM;
    const p = projectOvalPosition(geom, s, midLat);
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const scale = Math.min((SVG_W - SVG_PAD * 2) / spanX, (SVG_H - SVG_PAD * 2) / spanY);
  const cxW = (minX + maxX) * 0.5;
  const cyW = (minY + maxY) * 0.5;

  const projectPoint = (x: number, y: number): { x: number; y: number } => ({
    x: Number((SVG_W * 0.5 + (x - cxW) * scale).toFixed(2)),
    y: Number((SVG_H * 0.5 - (y - cyW) * scale).toFixed(2)),
  });

  const toSvg = (s: number, lat: number): { x: number; y: number } => {
    const p = projectOvalPosition(geom, normalizeS(s, geom.lapLengthM), lat);
    return projectPoint(p.x, p.y);
  };

  const buildPath = (startS: number, endS: number, steps: number): string => {
    const parts: string[] = [];
    for (let i = 0; i <= steps; i += 1) {
      const s = startS + ((endS - startS) * i) / steps;
      const pt = projectOvalPosition(geom, s, midLat);
      const mapped = projectPoint(pt.x, pt.y);
      parts.push(`${i === 0 ? 'M' : 'L'}${mapped.x},${mapped.y}`);
    }
    return parts.join(' ');
  };

  const { curveM, straightM } = geom.segmentLengthS;
  const c2Start = curveM + straightM;
  const hStart = 2 * curveM + straightM;
  const segments: Record<OvalSegmentId, string> = {
    curve1: buildPath(0, curveM, 18),
    crossover_straight: buildPath(curveM, c2Start, 4),
    curve2: buildPath(c2Start, hStart, 18),
    home_straight: buildPath(hStart, geom.lapLengthM, 4),
  };

  const fInner = projectOvalPosition(geom, 0, -1.2);
  const fOuter = projectOvalPosition(geom, 0, geom.laneWidthM + 1.2);
  const f1 = projectPoint(fInner.x, fInner.y);
  const f2 = projectPoint(fOuter.x, fOuter.y);

  return {
    segments,
    finishLine: { x1: f1.x, y1: f1.y, x2: f2.x, y2: f2.y },
    toSvg,
  };
}

/**
 * Compact HUD indicator showing a live mini-oval, current segment ('straight' | 'curve'),
 * and distance in metres to the next turn, straight, or finish line.
 */
export function TrackProgress({
  geometry,
  player,
  rival,
  remainingToFinishM,
  lang,
}: TrackProgressProps) {
  const progress = computeTrackProgress(
    geometry,
    player.sAlongOval,
    player.lateralOffsetM,
    remainingToFinishM
  );
  const activeSegId = getOvalSegmentAtS(geometry, normalizeS(player.sAlongOval, geometry.lapLengthM));
  const roundedMeters = Math.max(0, Math.round(progress.metersToNext));

  const map = useMemo(
    () => buildMiniOvalMap(geometry),
    [
      geometry.lapLengthM,
      geometry.straightLengthM,
      geometry.innerCurveRadiusM,
      geometry.laneWidthM,
    ]
  );

  const playerDot = map.toSvg(player.sAlongOval, player.lateralOffsetM);
  const rivalDot = rival ? map.toSvg(rival.sAlongOval, rival.lateralOffsetM) : null;

  const segLabel = t(lang, progress.segment === 'straight' ? 'race.segStraight' : 'race.segCurve');
  const nextKey =
    progress.next === 'finish'
      ? 'race.toFinish'
      : progress.next === 'curve'
        ? 'race.toCurve'
        : 'race.toStraight';
  const nextLabel = t(lang, nextKey, { m: roundedMeters });

  return (
    <div
      className="track-progress"
      data-testid="track-progress"
      data-segment={progress.segment}
      data-next={progress.next}
      data-meters={String(roundedMeters)}
    >
      <svg
        className="track-progress__oval"
        viewBox={`0 0 ${SVG_W} ${SVG_H}`}
        aria-hidden="true"
      >
        {(Object.keys(map.segments) as OvalSegmentId[]).map((segId) => (
          <path
            key={segId}
            d={map.segments[segId]}
            className={`track-progress__seg${segId === activeSegId ? ' is-active' : ''}`}
          />
        ))}
        <line
          className="track-progress__finish"
          x1={map.finishLine.x1}
          y1={map.finishLine.y1}
          x2={map.finishLine.x2}
          y2={map.finishLine.y2}
        />
        {rivalDot && (
          <circle
            className="track-progress__dot track-progress__dot--rival"
            cx={rivalDot.x}
            cy={rivalDot.y}
            r={3.1}
          />
        )}
        <circle
          className="track-progress__dot track-progress__dot--player"
          cx={playerDot.x}
          cy={playerDot.y}
          r={3.9}
        />
      </svg>
      <div className="track-progress__meta">
        <span className="track-progress__seg-name">{segLabel}</span>
        <span className="track-progress__next tabular-nums">{nextLabel}</span>
      </div>
      <div className="track-progress__bar" aria-hidden="true">
        <i style={{ transform: `scaleX(${progress.fraction.toFixed(3)})` }} />
      </div>
    </div>
  );
}
