import { CURVE_BLOCK_STUMBLE_SEC } from '../config/balance';
import { DISTANCES_CONFIG } from '../config/distances';
import { FIELD } from '../config/raceRules';
import type { RaceSkaterState } from '../types/domain';
import { interpolateGhostDistanceAtTime } from './ghostRecorder';
import {
  evaluateCrossoverObstruction,
  isCrossoverRequiredOnPass,
  shouldDqOnMissedCrossover,
} from './isuRules';
import { oppositeLane, roundToCentisecond, type RaceStep } from './raceRuntime';
import { getLaneLateralOffsetM, isInCrossoverZone, normalizeS } from './trackGeometry';

export function applyCrossover(
  step: RaceStep,
  sk: RaceSkaterState,
  nextS: number,
  consumeSwap: boolean
): boolean {
  const { state, skaters, runtime, exactClockSec, events } = step;
  const rt = runtime[sk.id];
  const distCfg = DISTANCES_CONFIG[state.distanceId];
  // Crossover state machine
  if (distCfg.hasCrossovers) {
    const nextInZone = isInCrossoverZone(state.geometry, nextS);
    if (!rt.inCrossoverNow && nextInZone) {
      rt.crossoverPasses += 1;
      rt.inCrossoverNow = true;
      const required = isCrossoverRequiredOnPass(
        state.distanceId,
        rt.crossoverPasses,
        rt.pass1RemainingRatio
      );
      rt.mustSwapPass = required;
      if (required && sk.isPlayer) {
        events.push({
          type: 'crossover_enter',
          skaterId: sk.id,
          timeSec: roundToCentisecond(exactClockSec),
        });
      }
    }

    if (nextInZone && rt.mustSwapPass) {
      let wantsSwap = false;
      if (sk.isPlayer) {
        wantsSwap = consumeSwap;
      } else {
        const zoneProgress =
          (nextS - state.geometry.crossoverZone.startS) / state.geometry.straightLengthM;
        if (zoneProgress >= FIELD.swapProgress) {
          if (sk.lane === 'inner') {
            const outerOpp = skaters.find(
              (o) =>
                !o.isGhost &&
                o.id !== sk.id &&
                o.lane === 'outer' &&
                o.disqualReason === null &&
                o.finishTimeSec === null
            );
            if (outerOpp) {
              const obs = evaluateCrossoverObstruction(
                state.geometry,
                sk,
                outerOpp,
                rt.obstructionWarnings
              );
              wantsSwap = obs.outcome === 'none';
            } else {
              wantsSwap = true;
            }
          } else {
            wantsSwap = true;
          }
        }
      }

      if (wantsSwap) {
        if (sk.lane === 'inner') {
          const outerOpp = skaters.find(
            (o) =>
              !o.isGhost &&
              o.id !== sk.id &&
              o.lane === 'outer' &&
              o.disqualReason === null &&
              o.finishTimeSec === null
          );
          if (outerOpp) {
            const obs = evaluateCrossoverObstruction(
              state.geometry,
              sk,
              outerOpp,
              rt.obstructionWarnings
            );
            if (obs.outcome === 'dq') {
              rt.obstructionWarnings += 1;
              sk.warnings += 1;
              sk.disqualReason = 'race.dqObstruction';
              events.push({
                type: 'crossover_violation',
                skaterId: sk.id,
                timeSec: roundToCentisecond(exactClockSec),
                detail: 'obstruction',
              });
              events.push({
                type: 'dq',
                skaterId: sk.id,
                timeSec: roundToCentisecond(exactClockSec),
                detail: 'race.dqObstruction',
              });
              return false;
            }
            if (obs.outcome === 'penalty') {
              rt.obstructionWarnings += 1;
              sk.warnings += 1;
              rt.penaltyTimeSec += obs.penaltySec;
              sk.penaltyTimeSec = rt.penaltyTimeSec;
              sk.stumbleTimerSec = Math.max(sk.stumbleTimerSec, CURVE_BLOCK_STUMBLE_SEC);
              events.push({
                type: 'crossover_violation',
                skaterId: sk.id,
                timeSec: roundToCentisecond(exactClockSec),
                detail: 'obstruction',
              });
              // Defer swap: inner skater must yield
              wantsSwap = false;
            }
          }
        }

        if (wantsSwap) {
          const newLane = oppositeLane(sk.lane);
          sk.lane = newLane;
          rt.isSwappingLanes = true;
          rt.targetLaneBaseM = getLaneLateralOffsetM(state.geometry, newLane);
          rt.mustSwapPass = false;
          rt.completedPassIndex = rt.crossoverPasses;
          events.push({
            type: 'crossover_complete',
            skaterId: sk.id,
            timeSec: roundToCentisecond(exactClockSec),
            detail: newLane,
          });
        }
      }
    }

    if (rt.inCrossoverNow && !nextInZone) {
      rt.inCrossoverNow = false;
      if (rt.mustSwapPass && shouldDqOnMissedCrossover()) {
        rt.mustSwapPass = false;
        sk.disqualReason = 'race.dqCrossover';
        events.push({
          type: 'crossover_violation',
          skaterId: sk.id,
          timeSec: roundToCentisecond(exactClockSec),
          detail: 'missed',
        });
        events.push({
          type: 'dq',
          skaterId: sk.id,
          timeSec: roundToCentisecond(exactClockSec),
          detail: 'race.dqCrossover',
        });
        return false;
      }
      rt.mustSwapPass = false;
    }
  }

  return true;
}
export function advanceGhost(step: RaceStep, subDt: number) {
  const { state, skaters, runtime, exactClockSec } = step;
  const meta = state._internal;
  const distCfg = DISTANCES_CONFIG[state.distanceId];
  // Update Ghost skater position if present
  if (meta.ghostRun) {
    const ghostIdx = skaters.findIndex((s) => s.isGhost);
    if (ghostIdx >= 0) {
      const gSk = skaters[ghostIdx];
      const gRt = runtime[gSk.id];
      const prevGhostD = gSk.distanceM;
      const gDist = Math.min(
        gSk.targetDistanceM,
        interpolateGhostDistanceAtTime(meta.ghostRun, exactClockSec)
      );
      const dG = Math.max(0, gDist - prevGhostD);
      const targetCoveredS =
        gSk.targetDistanceM > 0 ? gRt.canonicalTotalS * (gDist / gSk.targetDistanceM) : 0;
      const dsG = Math.max(0, targetCoveredS - gRt.coveredCanonicalS);

      const nextGhostS = normalizeS(gSk.sAlongOval + dsG, state.geometry.lapLengthM);

      if (distCfg.hasCrossovers) {
        const nextInZone = isInCrossoverZone(state.geometry, nextGhostS);
        if (!gRt.inCrossoverNow && nextInZone) {
          gRt.crossoverPasses += 1;
          gRt.inCrossoverNow = true;
          gRt.mustSwapPass = isCrossoverRequiredOnPass(
            state.distanceId,
            gRt.crossoverPasses,
            gRt.pass1RemainingRatio
          );
        }
        if (nextInZone && gRt.mustSwapPass) {
          const zoneProgress =
            (nextGhostS - state.geometry.crossoverZone.startS) / state.geometry.straightLengthM;
          if (zoneProgress >= FIELD.swapProgress) {
            const newLane = oppositeLane(gSk.lane);
            gSk.lane = newLane;
            gRt.isSwappingLanes = true;
            gRt.targetLaneBaseM = getLaneLateralOffsetM(state.geometry, newLane);
            gRt.mustSwapPass = false;
            gRt.completedPassIndex = gRt.crossoverPasses;
          }
        }
        if (gRt.inCrossoverNow && !nextInZone) {
          gRt.inCrossoverNow = false;
          gRt.mustSwapPass = false;
        }
      }

      if (gRt.isSwappingLanes) {
        const swapSpeed = state.geometry.laneWidthM / FIELD.swapSec;
        const diff = gRt.targetLaneBaseM - gSk.lateralOffsetM;
        const step = Math.sign(diff) * Math.min(Math.abs(diff), swapSpeed * subDt);
        gSk.lateralOffsetM += step;
        if (Math.abs(gSk.lateralOffsetM - gRt.targetLaneBaseM) < 0.05) {
          gSk.lateralOffsetM = gRt.targetLaneBaseM;
          gRt.isSwappingLanes = false;
        }
      }

      const ghostFinished =
        gDist >= gSk.targetDistanceM - 1e-6 || targetCoveredS >= gRt.canonicalTotalS - 1e-6;
      gSk.distanceM = gDist;
      gRt.coveredCanonicalS = ghostFinished ? gRt.canonicalTotalS : targetCoveredS;
      gSk.sAlongOval = ghostFinished ? 0 : nextGhostS;
      gSk.speedMs = subDt > 0 ? dG / subDt : gSk.speedMs;
      gSk.lapProgress = ghostFinished ? 1 : gSk.sAlongOval / state.geometry.lapLengthM;
      if (ghostFinished && gSk.finishTimeSec === null) {
        gSk.finishTimeSec = roundToCentisecond(meta.ghostRun.finishTimeCs / 100);
      }
    }
  }
}
