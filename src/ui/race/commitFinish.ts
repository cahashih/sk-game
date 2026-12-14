import { soundEngine } from '../../audio/SoundEngine';
import { getStadiumById } from '../../config/stadiums';
import { finalizeGhostRun, type GhostBuffer } from '../../engine/ghostRecorder';
import { leaderboardService } from '../../sdk/leaderboard';
import { useGameStore } from '../../store/gameStore';
import type { GhostRun, RaceSimulationState } from '../../types/domain';

export function commitFinish(curr: RaceSimulationState, buffer: GhostBuffer) {
  let recordedGhost: GhostRun | null = null;
  const store = useGameStore.getState();
  const st = getStadiumById(curr.stadiumId);
  const p = curr.skaters.find((s) => s.isPlayer) ?? curr.skaters[0];
  const isDq = curr.phase === 'dq';

  let wonMatchup = false;
  let officialFinishTimeSec = p.finishTimeSec;
  if (!isDq) {
    if (curr.distanceId === 'mass_start') {
      const nonGhosts = curr.skaters.filter((s) => !s.isGhost);
      const bestPts = Math.max(...nonGhosts.map((s) => s.sprintPoints));
      wonMatchup = p.sprintPoints >= bestPts;
    } else if (curr.distanceId === 'team_pursuit') {
      const playerTeamTime = Math.max(
        ...curr.skaters
          .filter((s) => s.teamId === 'player' && !s.isGhost)
          .map((s) => s.finishTimeSec ?? Number.POSITIVE_INFINITY)
      );
      const oppTeamTime = Math.max(
        ...curr.skaters
          .filter((s) => s.teamId === 'opponent' && !s.isGhost)
          .map((s) => s.finishTimeSec ?? Number.POSITIVE_INFINITY)
      );
      wonMatchup = playerTeamTime <= oppTeamTime;
      if (Number.isFinite(playerTeamTime) && playerTeamTime > 0) {
        officialFinishTimeSec = playerTeamTime;
      }
    } else {
      const rival = curr.skaters.find((s) => !s.isPlayer && !s.isGhost);
      wonMatchup =
        (p.finishTimeSec ?? Number.POSITIVE_INFINITY) <=
        (rival?.finishTimeSec ?? Number.POSITIVE_INFINITY);
    }
  }

  if (!isDq && officialFinishTimeSec != null && officialFinishTimeSec > 0) {
    const ghost = finalizeGhostRun(buffer, officialFinishTimeSec, p.splitsSec, p.distanceM);
    recordedGhost = ghost;
    const res = store.recordRaceResult({
      distanceId: curr.distanceId,
      stadiumId: st.id,
      lapLengthM: curr.geometry.lapLengthM,
      finishTimeSec: officialFinishTimeSec,
      disqualified: false,
      wonMatchup,
      raceDistanceM: p.distanceM,
      ghostRun: ghost,
    });
    void leaderboardService.submitScore({
      stadiumId: st.id,
      distanceId: curr.distanceId,
      lapLengthM: curr.geometry.lapLengthM,
      timeSec: officialFinishTimeSec,
      playerName: store.career.playerName,
      evskRank: res.extra?.evsk.achievedRank ?? 'none',
      category: curr.category,
    });
    if (res.extra?.evsk.isPersonalBest || (res.extra?.newlyEarnedBadges.length ?? 0) > 0) {
      soundEngine.playPersonalBest();
    }
  } else {
    store.recordRaceResult({
      distanceId: curr.distanceId,
      stadiumId: st.id,
      lapLengthM: curr.geometry.lapLengthM,
      finishTimeSec: null,
      disqualified: true,
      wonMatchup: false,
      raceDistanceM: p.distanceM,
    });
  }
  return { wonMatchup, recordedGhost };
}
