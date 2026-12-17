import { AI_PACING } from '../config/raceRules';
import type { PaceMode, RaceInitParams, RaceSkaterState } from '../types/domain';
import { type SkaterRuntimeMeta } from './raceRuntime';

export function chooseAiPaceMode(
  skater: RaceSkaterState,
  allSkaters: readonly RaceSkaterState[],
  runtime: Record<string, SkaterRuntimeMeta>,
  distanceId: RaceInitParams['distanceId'],
  intermediateSprintLaps: readonly number[],
  lapLengthM: number,
  isRotatingDrop: boolean,
  isRotatingSurge: boolean
): PaceMode {
  if (isRotatingDrop) return 'eco';
  if (isRotatingSurge) return 'spurt';
  if (skater.isBonked) return 'eco';

  const prev = skater.paceMode;
  const remainingM = skater.targetDistanceM - skater.distanceM;
  if (skater.lactatePct >= AI_PACING.ceiling) return 'eco';

  if (distanceId === '500m') {
    if (prev === 'eco') return skater.lactatePct < AI_PACING.short.recover ? 'cruise' : 'eco';
    if (prev === 'spurt') return skater.lactatePct >= AI_PACING.short.stop ? 'cruise' : 'spurt';
    return skater.lactatePct < AI_PACING.short.recover ? 'spurt' : 'cruise';
  }
  if (distanceId === '1000m') {
    const finishZone = remainingM < AI_PACING.km.finishM;
    if (prev === 'eco') {
      if (skater.lactatePct >= AI_PACING.km.recover) return 'eco';
      return finishZone ? 'spurt' : 'cruise';
    }
    if (prev === 'spurt') {
      if (finishZone && skater.lactatePct < AI_PACING.km.stop) return 'spurt';
      return skater.lactatePct >= AI_PACING.km.rest ? 'eco' : 'cruise';
    }
    if (skater.lactatePct >= AI_PACING.km.rest) return 'eco';
    if (finishZone && skater.lactatePct < AI_PACING.km.attack) return 'spurt';
    return 'cruise';
  }
  if (distanceId === 'mass_start') {
    // The first inside rival spends the first intermediate sprint effort
    // on establishing a lead off the line, then recovers in the pack.
    const attacksEarly = skater.id === 'rival_1';
    const nearSprint =
      skater.lapProgress > AI_PACING.mass.sprintProgress &&
      intermediateSprintLaps.some(
        (lap, index) => lap === skater.currentLap && (index > 0 || !attacksEarly)
      );
    const opening = attacksEarly && skater.distanceM < AI_PACING.mass.openingAttackM;
    const sprintZone = opening || nearSprint || remainingM < lapLengthM;
    if (prev === 'eco') {
      if (skater.lactatePct >= AI_PACING.mass.recover) return 'eco';
      return sprintZone && skater.lactatePct < AI_PACING.mass.restart ? 'spurt' : 'cruise';
    }
    if (prev === 'spurt') {
      if (sprintZone && skater.lactatePct < AI_PACING.mass.stop) return 'spurt';
      return skater.lactatePct >= AI_PACING.mass.stop ? 'eco' : 'cruise';
    }
    if (skater.lactatePct >= AI_PACING.mass.stop) return 'eco';
    if (sprintZone && skater.lactatePct < AI_PACING.mass.attack) return 'spurt';
    return 'cruise';
  }
  if (distanceId === 'team_pursuit') {
    const teamMates = allSkaters.filter(
      (o) => o.teamId === skater.teamId && !o.isGhost && o.finishTimeSec === null
    );
    if (teamMates.length === 0) {
      return prev === 'eco' && skater.lactatePct >= AI_PACING.team.recover ? 'eco' : 'cruise';
    }
    const remOf = (m: RaceSkaterState) => {
      const mRt = runtime[m.id];
      return mRt ? mRt.canonicalTotalS - mRt.coveredCanonicalS : m.targetDistanceM - m.distanceM;
    };
    const minRem = Math.min(...teamMates.map(remOf));
    const gap = remOf(skater) - minRem;
    const isLeader = gap < AI_PACING.team.leaderGap;
    if (isLeader) {
      if (prev === 'eco') return skater.lactatePct < AI_PACING.team.leadRecover ? 'cruise' : 'eco';
      return skater.lactatePct >= AI_PACING.team.leadRest ? 'eco' : 'cruise';
    }
    if (prev === 'spurt') {
      if (gap > AI_PACING.team.dragGap && skater.lactatePct < AI_PACING.team.stop) return 'spurt';
      return skater.lactatePct >= AI_PACING.team.rest ? 'eco' : 'cruise';
    }
    if (prev === 'eco') {
      if (gap > AI_PACING.team.catchGap && skater.lactatePct < AI_PACING.team.catchLimit)
        return 'spurt';
      return skater.lactatePct < AI_PACING.team.recover ? 'cruise' : 'eco';
    }
    if (gap > AI_PACING.team.attackGap && skater.lactatePct < AI_PACING.team.attack) return 'spurt';
    if (skater.lactatePct >= AI_PACING.team.rest) return 'eco';
    return 'cruise';
  }

  const finishZone = remainingM < AI_PACING.long.finishM;
  if (prev === 'eco') {
    if (skater.lactatePct >= AI_PACING.long.recover) return 'eco';
    return finishZone ? 'spurt' : 'cruise';
  }
  if (prev === 'spurt') {
    if (finishZone && skater.lactatePct < AI_PACING.long.stop) return 'spurt';
    return skater.lactatePct >= AI_PACING.long.rest ? 'eco' : 'cruise';
  }
  if (skater.lactatePct >= AI_PACING.long.rest) return 'eco';
  if (finishZone && skater.lactatePct < AI_PACING.long.attack) return 'spurt';
  return 'cruise';
}
