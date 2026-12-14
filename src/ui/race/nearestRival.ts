import { cyclicSDistance, forwardSDistance } from '../../engine/trackGeometry';
import type { RaceSimulationState, RaceSkaterState } from '../../types/domain';
/** Prefer the nearest live skater ahead, then the closest one behind. */
export function nearestRival(state: RaceSimulationState, player: RaceSkaterState) {
  const lap = state.geometry.lapLengthM;
  let best: RaceSkaterState | null = null;
  let score = Infinity;
  for (const skater of state.skaters) {
    if (
      skater.isPlayer ||
      skater.isGhost ||
      skater.disqualReason !== null ||
      (player.teamId != null && skater.teamId === player.teamId)
    )
      continue;
    const gap = forwardSDistance(player.sAlongOval, skater.sAlongOval, lap);
    const rank =
      gap > 0 && gap <= lap * 0.5
        ? gap
        : lap + cyclicSDistance(player.sAlongOval, skater.sAlongOval, lap);
    if (rank < score) {
      score = rank;
      best = skater;
    }
  }
  return best;
}
