import { LUNGE_DISTANCE_M } from '../config/animation';
import {
  FIELD,
  FINISH_ESTIMATE_MIN_MS,
  MASS_START_FINISH_POINTS,
  MASS_START_SPRINT_POINTS,
  TEAM_PURSUIT_ROTATION_COOLDOWN_SEC,
  TEAM_PURSUIT_ROTATION_DURATION_SEC,
} from '../config/raceRules';
import type { RacePhase, RaceSkaterState } from '../types/domain';
import { clamp } from './physics';
import { roundToCentisecond, type InternalRaceSimulationState, type RaceStep } from './raceRuntime';

export function rotateTeams(step: RaceStep, consumeSwap: boolean) {
  const { state, skaters, runtime, events, exactClockSec, playerIdx } = step;
  const playerRt = runtime[skaters[playerIdx].id];
  // Team pursuit rotation trigger by player
  if (
    state.distanceId === 'team_pursuit' &&
    consumeSwap &&
    exactClockSec - playerRt.lastRotationClockSec >= TEAM_PURSUIT_ROTATION_COOLDOWN_SEC
  ) {
    const playerTeam = skaters.filter(
      (s) => s.teamId === 'player' && !s.isGhost && s.finishTimeSec === null
    );
    if (playerTeam.length >= 2) {
      const sorted = [...playerTeam].sort(
        (a, b) =>
          runtime[a.id].canonicalTotalS -
          runtime[a.id].coveredCanonicalS -
          (runtime[b.id].canonicalTotalS - runtime[b.id].coveredCanonicalS)
      );
      const leader = sorted[0];
      const second = sorted[1];
      runtime[leader.id].rotationDropTimerSec = TEAM_PURSUIT_ROTATION_DURATION_SEC;
      runtime[second.id].rotationSurgeTimerSec = TEAM_PURSUIT_ROTATION_DURATION_SEC;
      playerRt.lastRotationClockSec = exactClockSec;
      events.push({
        type: 'crossover_complete',
        skaterId: leader.id,
        timeSec: roundToCentisecond(exactClockSec),
        detail: 'team_rotation',
      });
    }
  }

  // Team pursuit automatic AI rotation when opponent leader tires
  if (state.distanceId === 'team_pursuit') {
    const oppTeam = skaters.filter(
      (s) => s.teamId === 'opponent' && !s.isGhost && s.finishTimeSec === null
    );
    if (oppTeam.length >= 2) {
      const sortedOpp = [...oppTeam].sort(
        (a, b) =>
          runtime[a.id].canonicalTotalS -
          runtime[a.id].coveredCanonicalS -
          (runtime[b.id].canonicalTotalS - runtime[b.id].coveredCanonicalS)
      );
      const oppLeader = sortedOpp[0];
      const oppSecond = sortedOpp[1];
      const oppLeaderRt = runtime[oppLeader.id];
      const lastOppRot = Math.max(...oppTeam.map((m) => runtime[m.id].lastRotationClockSec));
      const oppLeaderRem = oppLeaderRt.canonicalTotalS - oppLeaderRt.coveredCanonicalS;
      if (
        oppLeader.lactatePct >= FIELD.rotateAt &&
        oppLeaderRem > FIELD.rotateMinM &&
        exactClockSec - lastOppRot >= FIELD.rotateWaitSec &&
        oppLeaderRt.rotationDropTimerSec <= 0 &&
        runtime[oppSecond.id].rotationSurgeTimerSec <= 0
      ) {
        oppLeaderRt.rotationDropTimerSec = TEAM_PURSUIT_ROTATION_DURATION_SEC;
        runtime[oppSecond.id].rotationSurgeTimerSec = TEAM_PURSUIT_ROTATION_DURATION_SEC;
        oppLeaderRt.lastRotationClockSec = exactClockSec;
        runtime[oppSecond.id].lastRotationClockSec = exactClockSec;
      }
    }
  }
}
export function scoreCrossings(
  step: RaceStep,
  sk: RaceSkaterState,
  position: Advance,
  subDt: number,
  score: Score
) {
  const { state, events, exactClockSec, runtime } = step;
  const rt = runtime[sk.id];
  const meta = state._internal;
  const { nextS, ds, nextCoveredS, nextDist } = position;
  const { sprintRankCounterByLap } = score;
  // Check finish & lap splits via exact canonical finish-line crossings
  const lapL = state.geometry.lapLengthM;
  const prevCoveredS = rt.coveredCanonicalS;
  const finishedNow = nextCoveredS >= rt.canonicalTotalS - 1e-6;
  const isTeamPursuitOpp = sk.teamId === 'opponent' && state.distanceId === 'team_pursuit';

  if (finishedNow) {
    const neededDs = Math.max(0, rt.canonicalTotalS - prevCoveredS);
    const frac = ds > 1e-9 ? clamp(neededDs / ds, 0, 1) : 1;
    const exactFinish = exactClockSec - subDt + subDt * frac + rt.penaltyTimeSec;
    const finishCs = roundToCentisecond(exactFinish);

    sk.distanceM = sk.targetDistanceM;
    sk.sAlongOval = isTeamPursuitOpp ? lapL * 0.5 : 0;
    rt.coveredCanonicalS = rt.canonicalTotalS;
    sk.finishTimeSec = finishCs;
    while (sk.splitsSec.length < sk.totalLaps - 1) {
      sk.splitsSec.push(finishCs);
    }
    sk.splitsSec.push(finishCs);
    sk.currentLap = sk.totalLaps;
    sk.lapProgress = 1;

    if (state.distanceId === 'mass_start') {
      const pts = MASS_START_FINISH_POINTS[score.finishRankCounter] ?? 0;
      sk.sprintPoints += pts;
      score.finishRankCounter += 1;
    }

    events.push({
      type: 'finish',
      skaterId: sk.id,
      timeSec: finishCs,
    });
  } else {
    rt.coveredCanonicalS = nextCoveredS;
    sk.distanceM = Math.min(
      sk.targetDistanceM,
      rt.canonicalTotalS > 0 ? sk.targetDistanceM * (nextCoveredS / rt.canonicalTotalS) : nextDist
    );
    sk.sAlongOval = nextS;

    while (sk.splitsSec.length < sk.totalLaps - 1) {
      const nextLapIdx = sk.splitsSec.length + 1;
      const thresholdCanS = rt.canonicalTotalS - (sk.totalLaps - nextLapIdx) * lapL;
      if (nextCoveredS < thresholdCanS - 1e-6) break;

      const neededDs = Math.max(0, thresholdCanS - prevCoveredS);
      const frac = ds > 1e-9 ? clamp(neededDs / ds, 0, 1) : 1;
      const splitTime = roundToCentisecond(exactClockSec - subDt + subDt * frac + rt.penaltyTimeSec);
      sk.splitsSec.push(splitTime);

      if (state.distanceId === 'mass_start') {
        const completedLap = sk.splitsSec.length;
        if (meta.intermediateSprintLaps.includes(completedLap)) {
          const rank = sprintRankCounterByLap[completedLap] ?? 0;
          const pts = MASS_START_SPRINT_POINTS[rank] ?? 0;
          if (pts > 0) {
            sk.sprintPoints += pts;
          }
          sprintRankCounterByLap[completedLap] = rank + 1;
        }
      }
    }

    const remainingCanS = Math.max(0, rt.canonicalTotalS - nextCoveredS);
    sk.currentLap = Math.min(
      sk.totalLaps,
      Math.max(1, sk.totalLaps - Math.floor(Math.max(0, remainingCanS - 1e-6) / lapL))
    );
    sk.lapProgress = nextS / lapL;

    if (sk.isPlayer && sk.totalLaps > 1 && sk.currentLap === sk.totalLaps && !score.bellLapEmitted) {
      score.bellLapEmitted = true;
      events.push({
        type: 'bell_lap',
        skaterId: sk.id,
        timeSec: roundToCentisecond(exactClockSec),
      });
    }
  }
}
export interface Advance {
  nextS: number;
  ds: number;
  nextCoveredS: number;
  nextDist: number;
}
export type Score = Pick<
  InternalRaceSimulationState['_internal'],
  'finishRankCounter' | 'sprintRankCounterByLap' | 'bellLapEmitted' | 'photofinishEmitted'
>;
export function checkFinish(step: RaceStep, phase: RacePhase, score: Score): RacePhase {
  const { state, skaters, runtime, events, exactClockSec, playerIdx } = step;
  // Check photofinish & race completion
  const curPlayer = skaters[playerIdx];
  if (phase === 'running' && curPlayer.finishTimeSec === null) {
    const rem = curPlayer.targetDistanceM - curPlayer.distanceM;
    if (rem <= LUNGE_DISTANCE_M) {
      const closeRival = skaters.some(
        (s) =>
          !s.isPlayer &&
          !s.isGhost &&
          s.disqualReason === null &&
          (state.distanceId !== 'team_pursuit' || s.teamId !== curPlayer.teamId) &&
          (s.finishTimeSec === null || Math.abs(exactClockSec - s.finishTimeSec) <= 1.0) &&
          Math.abs(s.distanceM - curPlayer.distanceM) <= 8
      );
      if (closeRival && !score.photofinishEmitted) {
        score.photofinishEmitted = true;
        phase = 'photofinish';
        events.push({
          type: 'photofinish',
          skaterId: curPlayer.id,
          timeSec: roundToCentisecond(exactClockSec),
        });
      }
    }
  }

  const pursuit = state.distanceId === 'team_pursuit';
  const finished = pursuit
    ? skaters.every((s) => s.teamId !== 'player' || s.finishTimeSec !== null)
    : curPlayer.finishTimeSec !== null;
  if (!finished) return phase;
  for (const s of skaters) {
    if (s.finishTimeSec !== null || s.isGhost || (!pursuit && s.disqualReason !== null)) continue;
    const rem = Math.max(0, s.targetDistanceM - s.distanceM);
    s.finishTimeSec = roundToCentisecond(
      exactClockSec + rem / Math.max(FINISH_ESTIMATE_MIN_MS, s.speedMs) + runtime[s.id].penaltyTimeSec
    );
    s.distanceM = s.targetDistanceM;
    s.sAlongOval = pursuit && s.teamId === 'opponent' ? state.geometry.lapLengthM * 0.5 : 0;
    while (s.splitsSec.length < s.totalLaps) s.splitsSec.push(s.finishTimeSec);
  }
  return 'finished';
}
