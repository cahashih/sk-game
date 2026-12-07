import {
  DEFAULT_LANE_WIDTH_M,
  STANDARD_TRACK_LENGTH_M,
  TRACK_MAX_LENGTH_M,
  TRACK_MIN_LENGTH_M,
  TRACK_PRESETS,
} from '../config/tracks';
import { DISTANCES_CONFIG } from '../config/distances';
import type {
  DistanceId,
  LaneId,
  SkaterCategory,
  TrackGeometry,
} from '../types/domain';

export type OvalSegmentKind =
  | 'curve1'
  | 'crossover_straight'
  | 'curve2'
  | 'home_straight';

export interface OvalProjection {
  x: number;
  y: number;
  headingRad: number;
  segment: OvalSegmentKind;
  isCurve: boolean;
  inCrossoverZone: boolean;
  localRadiusM: number;
}

export interface InitialZoneCrossoverOverride {
  crossoverPasses: number;
  mustSwapPass: boolean;
}

export interface DistanceRaceLayout {
  targetDistanceM: number;
  totalLaps: number;
  exactLaps: number;
  innerStartS: number;
  outerStartS: number;
  staggerOffsetM: number;
  innerCanonicalTotalS: number;
  outerCanonicalTotalS: number;
  innerInitialZoneOverride?: InitialZoneCrossoverOverride;
  outerInitialZoneOverride?: InitialZoneCrossoverOverride;
  intermediateSprintLaps: number[];
}

/**
 * Clamps a track lap length smoothly to [333, 500] m while preserving valid float values
 * (e.g. 333.5 m) and falling back to 400 m for NaN / non-finite inputs.
 */
export function clampTrackLengthFloat(lapLengthM: number): number {
  if (!Number.isFinite(lapLengthM)) return STANDARD_TRACK_LENGTH_M;
  return Math.min(TRACK_MAX_LENGTH_M, Math.max(TRACK_MIN_LENGTH_M, lapLengthM));
}

function computeInnerCurveRadiusForFloatLap(clampedLapM: number): number {
  const exactPreset = TRACK_PRESETS.find(
    (p) => Math.abs(p.lengthM - clampedLapM) < 1e-6
  );
  if (exactPreset) return exactPreset.baseCurveRadiusM;
  return Math.max(
    18,
    Number((25 * (clampedLapM / STANDARD_TRACK_LENGTH_M)).toFixed(2))
  );
}

/**
 * Solves exact parametric oval dimensions for any lap length in [333..500] m.
 * Coordinate convention (CCW, s = 0 at Finish Line = end of home_straight):
 *   [0, curveM)                         -> curve1 (right semicircle)
 *   [curveM, curveM + straightM)        -> crossover_straight (back straight, endS === L/2)
 *   [curveM + straightM, L/2 + curveM)  -> curve2 (left semicircle)
 *   [L/2 + curveM, L)                   -> home_straight (finish straight)
 */
export function computeTrackGeometry(
  lapLengthM: number,
  laneWidthM: number = DEFAULT_LANE_WIDTH_M
): TrackGeometry {
  const safeLapM = clampTrackLengthFloat(lapLengthM);
  const safeLaneWidthM =
    Number.isFinite(laneWidthM) && laneWidthM > 0
      ? laneWidthM
      : DEFAULT_LANE_WIDTH_M;

  const innerCurveRadiusM = computeInnerCurveRadiusForFloatLap(safeLapM);
  const outerCurveRadiusM = innerCurveRadiusM + safeLaneWidthM;
  const curveM = Math.PI * innerCurveRadiusM;
  const straightLengthM = Math.max(0.01, (safeLapM - 2 * curveM) / 2);
  const innerLapM = 2 * straightLengthM + 2 * Math.PI * innerCurveRadiusM;
  const outerLapM = 2 * straightLengthM + 2 * Math.PI * outerCurveRadiusM;

  return {
    lapLengthM: safeLapM,
    laneWidthM: safeLaneWidthM,
    straightLengthM,
    innerCurveRadiusM,
    outerCurveRadiusM,
    innerLapM,
    outerLapM,
    crossoverZone: {
      startS: curveM,
      endS: curveM + straightLengthM,
    },
    segmentLengthS: {
      straightM: straightLengthM,
      curveM,
    },
  };
}

export function normalizeS(s: number, lapLengthM: number): number {
  if (!Number.isFinite(s) || !Number.isFinite(lapLengthM) || lapLengthM <= 0) {
    return 0;
  }
  let mod = s % lapLengthM;
  if (mod < 0) mod += lapLengthM;
  if (Math.abs(mod) < 1e-9 || mod >= lapLengthM - 1e-9) {
    return 0;
  }
  return mod;
}

export function getOvalSegmentAtS(
  geometry: TrackGeometry,
  sAlongOval: number
): OvalSegmentKind {
  const s = normalizeS(sAlongOval, geometry.lapLengthM);
  const { curveM, straightM } = geometry.segmentLengthS;
  if (s < curveM) return 'curve1';
  if (s < curveM + straightM) return 'crossover_straight';
  if (s < 2 * curveM + straightM) return 'curve2';
  return 'home_straight';
}

export function isInCrossoverZone(
  geometry: TrackGeometry,
  sAlongOval: number
): boolean {
  const s = normalizeS(sAlongOval, geometry.lapLengthM);
  return s >= geometry.crossoverZone.startS && s < geometry.crossoverZone.endS;
}

export function getLaneLateralOffsetM(
  geometry: TrackGeometry,
  lane: LaneId
): number {
  return lane === 'outer' ? geometry.laneWidthM : 0;
}

export function cyclicSDistance(
  sA: number,
  sB: number,
  lapLengthM: number
): number {
  const diff = Math.abs(normalizeS(sA, lapLengthM) - normalizeS(sB, lapLengthM));
  return Math.min(diff, lapLengthM - diff);
}

/**
 * Forward signed distance from sFrom to sTo along CCW track in [0, lapLengthM).
 */
export function forwardSDistance(
  sFrom: number,
  sTo: number,
  lapLengthM: number
): number {
  return normalizeS(sTo - sFrom, lapLengthM);
}

interface ExactLaneStartSolution {
  startS: number;
  canonicalTotalS: number;
  curveCount: number;
  initialZoneOverride?: InitialZoneCrossoverOverride;
}

interface WalkSegment {
  kind: 'home' | 'curve2' | 'cross' | 'curve1';
  physLen: number;
  canonLen: number;
  lane: LaneId;
}

interface BackwardWalkResult {
  canonicalTotalS: number;
  currentLane: LaneId;
  curveCount: number;
  passCountFromFinish: number;
  segments: WalkSegment[];
}

function walkBackwardWithOmissions(
  geometry: TrackGeometry,
  targetDistanceM: number,
  finishLane: LaneId,
  omitPassesFromFinish: ReadonlySet<number>
): BackwardWalkResult {
  const { innerCurveRadiusM, outerCurveRadiusM, segmentLengthS } = geometry;
  const { straightM } = segmentLengthS;

  // Walk backwards segment by segment from finish (s = lapLengthM ≡ 0):
  //   0: home_straight (straightM)
  //   1: curve2 (curveM)
  //   2: crossover_straight (straightM)
  //   3: curve1 (curveM)
  let remainingPhys = targetDistanceM;
  let canonicalTotalS = 0;
  let currentLane: LaneId = finishLane;
  let segOffset = 0;
  let curveCount = 0;
  let passCountFromFinish = 0;
  const segments: WalkSegment[] = [];

  while (remainingPhys > 1e-9) {
    const mod = segOffset % 4;
    if (mod === 0) {
      const take = Math.min(remainingPhys, straightM);
      segments.push({ kind: 'home', physLen: take, canonLen: take, lane: currentLane });
      canonicalTotalS += take;
      remainingPhys -= take;
    } else if (mod === 1) {
      curveCount += 1;
      const r = currentLane === 'outer' ? outerCurveRadiusM : innerCurveRadiusM;
      const take = Math.min(remainingPhys, Math.PI * r);
      const canon = take * (innerCurveRadiusM / r);
      segments.push({ kind: 'curve2', physLen: take, canonLen: canon, lane: currentLane });
      canonicalTotalS += canon;
      remainingPhys -= take;
    } else if (mod === 2) {
      passCountFromFinish += 1;
      const take = Math.min(remainingPhys, straightM);
      if (!omitPassesFromFinish.has(passCountFromFinish)) {
        currentLane = currentLane === 'inner' ? 'outer' : 'inner';
      }
      segments.push({ kind: 'cross', physLen: take, canonLen: take, lane: currentLane });
      canonicalTotalS += take;
      remainingPhys -= take;
    } else {
      curveCount += 1;
      const r = currentLane === 'outer' ? outerCurveRadiusM : innerCurveRadiusM;
      const take = Math.min(remainingPhys, Math.PI * r);
      const canon = take * (innerCurveRadiusM / r);
      segments.push({ kind: 'curve1', physLen: take, canonLen: canon, lane: currentLane });
      canonicalTotalS += canon;
      remainingPhys -= take;
    }
    segOffset += 1;
  }

  return {
    canonicalTotalS,
    currentLane,
    curveCount,
    passCountFromFinish,
    segments,
  };
}

function computeSnappedStartS(
  geometry: TrackGeometry,
  canonicalTotalS: number,
  firstSegKind: WalkSegment['kind'] | undefined
): number {
  const { lapLengthM, crossoverZone } = geometry;
  let startS = normalizeS(
    lapLengthM - normalizeS(canonicalTotalS, lapLengthM),
    lapLengthM
  );
  if (
    firstSegKind === 'curve2' &&
    startS < crossoverZone.endS &&
    crossoverZone.endS - startS < 1e-7
  ) {
    startS = crossoverZone.endS;
  } else if (
    firstSegKind === 'cross' &&
    startS >= crossoverZone.endS &&
    startS - crossoverZone.endS < 1e-7
  ) {
    startS = Math.max(crossoverZone.startS, crossoverZone.endS - 1e-9);
  } else if (
    firstSegKind === 'cross' &&
    startS < crossoverZone.startS &&
    crossoverZone.startS - startS < 1e-7
  ) {
    startS = crossoverZone.startS;
  } else if (
    firstSegKind === 'curve1' &&
    startS >= crossoverZone.startS &&
    startS - crossoverZone.startS < 1e-7
  ) {
    startS = Math.max(0, crossoverZone.startS - 1e-9);
  }
  return startS;
}

/**
 * Exact forward solver from a known startLane, guaranteeing 100% consistency
 * between startS, lane crossovers, and forward race simulation.
 */
function solveExactStartForLane(
  geometry: TrackGeometry,
  targetDistanceM: number,
  startLane: LaneId,
  hasCrossovers: boolean,
  omitFirstStraightCrossover: boolean
): ExactLaneStartSolution {
  if (!hasCrossovers) {
    const laneRadius =
      startLane === 'outer'
        ? geometry.outerCurveRadiusM
        : geometry.innerCurveRadiusM;
    // Integrate backwards without crossovers
    let remaining = targetDistanceM;
    let canonical = 0;
    let seg = 0;
    let curves = 0;
    while (remaining > 1e-9) {
      if (seg % 2 === 0) {
        const take = Math.min(remaining, geometry.straightLengthM);
        canonical += take;
        remaining -= take;
      } else {
        curves += 1;
        const fullCurvePhys = Math.PI * laneRadius;
        const take = Math.min(remaining, fullCurvePhys);
        canonical += take * (geometry.innerCurveRadiusM / laneRadius);
        remaining -= take;
      }
      seg += 1;
    }
    const startS = normalizeS(
      geometry.lapLengthM - normalizeS(canonical, geometry.lapLengthM),
      geometry.lapLengthM
    );
    return { startS, canonicalTotalS: canonical, curveCount: curves };
  }

  const { straightM } = geometry.segmentLengthS;
  const finishCandidates: LaneId[] = ['inner', 'outer'];

  // Phase 1: Exact match under standard isCrossoverRequiredOnPass semantics
  for (const finishLane of finishCandidates) {
    const base = walkBackwardWithOmissions(
      geometry,
      targetDistanceM,
      finishLane,
      new Set()
    );
    const K = base.passCountFromFinish;

    const candidates: Array<{ w: BackwardWalkResult; assumePass1Omitted: boolean }> = [];
    for (const k of [K - 1, K, K + 1]) {
      if (k < 1) continue;
      const wOmit = walkBackwardWithOmissions(
        geometry,
        targetDistanceM,
        finishLane,
        new Set([k])
      );
      if (wOmit.passCountFromFinish === k) {
        candidates.push({ w: wOmit, assumePass1Omitted: true });
      }
    }
    candidates.push({ w: base, assumePass1Omitted: false });

    for (const { w, assumePass1Omitted } of candidates) {
      if (w.passCountFromFinish === 0 && assumePass1Omitted) continue;
      if (w.currentLane !== startLane) continue;

      const forwardSegs = [...w.segments].reverse();
      let simLane: LaneId = startLane;
      let crossPass = 0;
      let valid = true;

      for (let i = 0; i < forwardSegs.length; i += 1) {
        const seg = forwardSegs[i];
        if (seg.kind === 'cross') {
          crossPass += 1;
          const isPartialStart = i === 0 && seg.physLen < straightM - 1e-6;
          const isTinyStub = isPartialStart && seg.physLen < straightM * 0.5;
          const omitted =
            (crossPass === 1 && omitFirstStraightCrossover) ||
            (crossPass === 1 && isTinyStub);

          if (crossPass === 1 && omitted !== assumePass1Omitted) {
            valid = false;
            break;
          }
          if (!omitted) {
            simLane = simLane === 'inner' ? 'outer' : 'inner';
          }
        }
      }

      if (valid && simLane === finishLane) {
        const startS = computeSnappedStartS(
          geometry,
          w.canonicalTotalS,
          forwardSegs[0]?.kind
        );
        return {
          startS,
          canonicalTotalS: w.canonicalTotalS,
          curveCount: w.curveCount,
        };
      }
    }
  }

  // Phase 2: Topological crossover-threshold gap fallback (e.g. 1500m@420m inner)
  // Occurs when the start position straddles a Math.PI * laneWidthM (12.57m) jump
  // at L/2 (inZone boundary) or 0.5 * straightM (pass1RemainingRatio boundary).
  let bestPhase2:
    | {
        stubOmitted: boolean;
        deviation: number;
        solution: ExactLaneStartSolution;
      }
    | null = null;

  for (const finishLane of finishCandidates) {
    const base = walkBackwardWithOmissions(
      geometry,
      targetDistanceM,
      finishLane,
      new Set()
    );
    const K = base.passCountFromFinish;

    if (omitFirstStraightCrossover) {
      for (const k of [K - 1, K, K + 1]) {
        if (k < 2) continue;
        const w = walkBackwardWithOmissions(
          geometry,
          targetDistanceM,
          finishLane,
          new Set([k, k - 1])
        );
        if (w.passCountFromFinish !== k || w.currentLane !== startLane) continue;
        const forwardSegs = [...w.segments].reverse();
        if (forwardSegs[0]?.kind !== 'cross') continue;
        const stubRatio = forwardSegs[0].physLen / straightM;
        if (stubRatio >= 0.5) continue;

        let simLane: LaneId = startLane;
        let crossPass = 0;
        for (const seg of forwardSegs) {
          if (seg.kind === 'cross') {
            crossPass += 1;
            if (crossPass > 2) {
              simLane = simLane === 'inner' ? 'outer' : 'inner';
            }
          }
        }
        if (simLane === finishLane) {
          const deviation = stubRatio;
          if (!bestPhase2 || deviation < bestPhase2.deviation) {
            bestPhase2 = {
              stubOmitted: true,
              deviation,
              solution: {
                startS: computeSnappedStartS(geometry, w.canonicalTotalS, 'cross'),
                canonicalTotalS: w.canonicalTotalS,
                curveCount: w.curveCount,
                initialZoneOverride: {
                  crossoverPasses: 0,
                  mustSwapPass: false,
                },
              },
            };
          }
        }
      }
    } else {
      const subCandidates: Array<{ w: BackwardWalkResult; stubOmitted: boolean }> = [
        { w: base, stubOmitted: false },
      ];
      for (const k of [K - 1, K, K + 1]) {
        if (k < 1) continue;
        const wOmit = walkBackwardWithOmissions(
          geometry,
          targetDistanceM,
          finishLane,
          new Set([k])
        );
        if (wOmit.passCountFromFinish === k) {
          subCandidates.push({ w: wOmit, stubOmitted: true });
        }
      }

      for (const { w, stubOmitted } of subCandidates) {
        if (w.currentLane !== startLane) continue;
        const forwardSegs = [...w.segments].reverse();
        if (forwardSegs[0]?.kind !== 'cross') continue;
        const stubRatio = forwardSegs[0].physLen / straightM;
        if (!stubOmitted && stubRatio < 0.2) continue;

        let simLane: LaneId = startLane;
        let crossPass = 0;
        for (const seg of forwardSegs) {
          if (seg.kind === 'cross') {
            crossPass += 1;
            if (crossPass === 1 && stubOmitted) continue;
            simLane = simLane === 'inner' ? 'outer' : 'inner';
          }
        }
        if (simLane === finishLane) {
          const deviation = Math.abs(stubRatio - 0.5);
          const isBetter =
            !bestPhase2 ||
            (stubOmitted !== bestPhase2.stubOmitted
              ? stubOmitted
              : deviation < bestPhase2.deviation);
          if (isBetter) {
            bestPhase2 = {
              stubOmitted,
              deviation,
              solution: {
                startS: computeSnappedStartS(geometry, w.canonicalTotalS, 'cross'),
                canonicalTotalS: w.canonicalTotalS,
                curveCount: w.curveCount,
                initialZoneOverride: {
                  crossoverPasses: 1,
                  mustSwapPass: !stubOmitted,
                },
              },
            };
          }
        }
      }
    }
  }

  if (bestPhase2) {
    return bestPhase2.solution;
  }

  // Last-resort geometric fallback (unreachable for valid [333..500] tracks)
  const fallback = walkBackwardWithOmissions(
    geometry,
    targetDistanceM,
    startLane,
    new Set()
  );
  return {
    startS: computeSnappedStartS(
      geometry,
      fallback.canonicalTotalS,
      fallback.segments[fallback.segments.length - 1]?.kind
    ),
    canonicalTotalS: fallback.canonicalTotalS,
    curveCount: fallback.curveCount,
  };
}

export function computeDistanceRaceLayout(
  geometry: TrackGeometry,
  distanceId: DistanceId,
  category: SkaterCategory
): DistanceRaceLayout {
  const cfg = DISTANCES_CONFIG[distanceId];
  const nominalM =
    category === 'women' ? cfg.nominalMetersWomen : cfg.nominalMetersMen;

  if (distanceId === 'mass_start') {
    const totalLaps =
      Math.abs(geometry.lapLengthM - STANDARD_TRACK_LENGTH_M) < 1e-6
        ? cfg.fixedLapCount?.[category] ?? 16
        : Math.max(4, Math.round(nominalM / geometry.lapLengthM));
    const targetDistanceM = totalLaps * geometry.lapLengthM;
    const intermediateSprintLaps =
      totalLaps === 16
        ? [...cfg.intermediateSprintLaps]
        : [
            Math.max(1, Math.round(totalLaps * 0.25)),
            Math.max(2, Math.round(totalLaps * 0.5)),
            Math.max(3, Math.round(totalLaps * 0.75)),
          ];

    return {
      targetDistanceM,
      totalLaps,
      exactLaps: totalLaps,
      innerStartS: 0,
      outerStartS: 0,
      staggerOffsetM: 0,
      innerCanonicalTotalS: targetDistanceM,
      outerCanonicalTotalS: targetDistanceM,
      intermediateSprintLaps,
    };
  }

  if (distanceId === 'team_pursuit') {
    const totalLaps = cfg.fixedLapCount?.[category] ?? (category === 'women' ? 6 : 8);
    const targetDistanceM = totalLaps * geometry.lapLengthM;
    return {
      targetDistanceM,
      totalLaps,
      exactLaps: totalLaps,
      innerStartS: 0,
      outerStartS: 0,
      staggerOffsetM: 0,
      innerCanonicalTotalS: targetDistanceM,
      outerCanonicalTotalS: targetDistanceM,
      intermediateSprintLaps: [],
    };
  }

  // Individual pair distances (500m..10000m)
  const targetDistanceM = nominalM;
  const exactLaps = targetDistanceM / geometry.lapLengthM;
  const totalLaps = Math.ceil(exactLaps);

  const innerSol = solveExactStartForLane(
    geometry,
    targetDistanceM,
    'inner',
    cfg.hasCrossovers,
    cfg.omitFirstStraightCrossover
  );
  const outerSol = solveExactStartForLane(
    geometry,
    targetDistanceM,
    'outer',
    cfg.hasCrossovers,
    cfg.omitFirstStraightCrossover
  );

  const staggerOffsetM = normalizeS(
    outerSol.startS - innerSol.startS,
    geometry.lapLengthM
  );

  return {
    targetDistanceM,
    totalLaps,
    exactLaps,
    innerStartS: innerSol.startS,
    outerStartS: outerSol.startS,
    staggerOffsetM,
    innerCanonicalTotalS: innerSol.canonicalTotalS,
    outerCanonicalTotalS: outerSol.canonicalTotalS,
    ...(innerSol.initialZoneOverride
      ? { innerInitialZoneOverride: innerSol.initialZoneOverride }
      : {}),
    ...(outerSol.initialZoneOverride
      ? { outerInitialZoneOverride: outerSol.initialZoneOverride }
      : {}),
    intermediateSprintLaps: [],
  };
}

export function computeStaggerOffsetM(
  geometry: TrackGeometry,
  distanceId: DistanceId,
  category: SkaterCategory
): number {
  return computeDistanceRaceLayout(geometry, distanceId, category).staggerOffsetM;
}

export function getCurveCountForDistance(
  geometry: TrackGeometry,
  distanceId: DistanceId,
  category: SkaterCategory
): number {
  const cfg = DISTANCES_CONFIG[distanceId];
  if (distanceId === 'mass_start' || distanceId === 'team_pursuit') {
    const layout = computeDistanceRaceLayout(geometry, distanceId, category);
    return layout.totalLaps * 2;
  }
  const nominalM =
    category === 'women' ? cfg.nominalMetersWomen : cfg.nominalMetersMen;
  return solveExactStartForLane(
    geometry,
    nominalM,
    'inner',
    cfg.hasCrossovers,
    cfg.omitFirstStraightCrossover
  ).curveCount;
}

/**
 * C¹-continuous 2D/2.5D oval projection in meters centered at (0, 0).
 * Counter-clockwise travel:
 *   s = 0 is Finish Line (exit of home_straight / entry to curve1).
 *   +x right, +y top (backstraight), -y bottom (home straight).
 */
export function projectOvalPosition(
  geometry: TrackGeometry,
  sAlongOval: number,
  lateralOffsetM: number = 0
): OvalProjection {
  const s = normalizeS(sAlongOval, geometry.lapLengthM);
  const { straightLengthM, innerCurveRadiusM, segmentLengthS } = geometry;
  const { curveM, straightM } = segmentLengthS;
  const halfS = straightLengthM / 2;
  const r = Math.max(1, innerCurveRadiusM + lateralOffsetM);
  const inCrossoverZone = isInCrossoverZone(geometry, s);

  if (s < curveM) {
    const theta = -Math.PI / 2 + (s / curveM) * Math.PI;
    return {
      x: halfS + r * Math.cos(theta),
      y: r * Math.sin(theta),
      headingRad: normalizeAngleRad(theta + Math.PI / 2),
      segment: 'curve1',
      isCurve: true,
      inCrossoverZone,
      localRadiusM: r,
    };
  }

  if (s < curveM + straightM) {
    const u = (s - curveM) / straightM;
    return {
      x: halfS - u * straightLengthM,
      y: r,
      headingRad: Math.PI,
      segment: 'crossover_straight',
      isCurve: false,
      inCrossoverZone,
      localRadiusM: Number.POSITIVE_INFINITY,
    };
  }

  if (s < 2 * curveM + straightM) {
    const theta = Math.PI / 2 + ((s - curveM - straightM) / curveM) * Math.PI;
    return {
      x: -halfS + r * Math.cos(theta),
      y: r * Math.sin(theta),
      headingRad: normalizeAngleRad(theta + Math.PI / 2),
      segment: 'curve2',
      isCurve: true,
      inCrossoverZone,
      localRadiusM: r,
    };
  }

  const u = (s - 2 * curveM - straightM) / straightM;
  return {
    x: -halfS + u * straightLengthM,
    y: -r,
    headingRad: 0,
    segment: 'home_straight',
    isCurve: false,
    inCrossoverZone,
    localRadiusM: Number.POSITIVE_INFINITY,
  };
}

function normalizeAngleRad(rad: number): number {
  const twoPi = Math.PI * 2;
  const mod = rad % twoPi;
  return mod < 0 ? mod + twoPi : mod;
}
