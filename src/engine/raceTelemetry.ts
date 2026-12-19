import {
  TACTICAL_COMPRESSION_MAX_SCALE,
  TACTICAL_COMPRESSION_MIN_SCALE,
  TACTICAL_CROSSOVER_RESUME_GAP_SEC,
  TACTICAL_FINISH_RESUME_M,
} from '../config/balance';
import { DISTANCES_CONFIG } from '../config/distances';
import { TURN } from '../config/raceControl';
import { turnETA } from './powerControl';
import type {
  CoachArchetypeId,
  GhostRun,
  RaceInputState,
  RaceSimulationState,
  RaceSkaterState,
} from '../types/domain';
import { isCrossoverRequiredOnPass } from './isuRules';
import { clamp, EffectiveAthleteModifiers } from './physics';
import {
  roundToCentisecond,
  type InternalRaceSimulationState,
  type SkaterRuntimeMeta,
} from './raceRuntime';
import { forwardSDistance } from './trackGeometry';

/** The public triangular cursor visits each value twice. The full phase distinguishes the feet. */
export function normalRhythmPhase(state: RaceSimulationState): number | undefined {
  // At tactical x3/x4 keep the athlete at a readable cadence.
  if (state.timeScale !== 1) return undefined;
  return (state as Partial<InternalRaceSimulationState>)._internal?.rhythmPhase;
}

export function computeTacticalCompression(
  state: InternalRaceSimulationState,
  player: RaceSkaterState,
  playerRt: SkaterRuntimeMeta,
  input: RaceInputState
): {
  timeScale: number;
  tacticalReason: RaceSimulationState['tacticalReason'];
} {
  const distCfg = DISTANCES_CONFIG[state.distanceId];
  if (!distCfg.supportsTacticalCompression || state.phase !== 'running') {
    return {
      timeScale: TACTICAL_COMPRESSION_MIN_SCALE,
      tacticalReason: 'normal',
    };
  }

  const remainingM = player.targetDistanceM - player.distanceM;
  if (remainingM <= TACTICAL_FINISH_RESUME_M) {
    return {
      timeScale: TACTICAL_COMPRESSION_MIN_SCALE,
      tacticalReason: 'finish_sprint',
    };
  }
  if (player.totalLaps > 1 && player.currentLap >= player.totalLaps) {
    return {
      timeScale: TACTICAL_COMPRESSION_MIN_SCALE,
      tacticalReason: 'bell_lap',
    };
  }

  if (
    !playerRt.hasLaunched ||
    input.boostRequested ||
    (input.powerPct !== undefined &&
      (playerRt.fallRemaining > 0 ||
        turnETA(state.geometry, player, playerRt) <= TURN.previewSec + TURN.resumeMarginSec)) ||
    player.distanceM < 150 ||
    input.paceMode === 'spurt' ||
    player.isBonked ||
    player.stumbleTimerSec > 0
  ) {
    return {
      timeScale: TACTICAL_COMPRESSION_MIN_SCALE,
      tacticalReason: 'normal',
    };
  }

  if (distCfg.hasCrossovers) {
    if (playerRt.mustSwapPass) {
      return {
        timeScale: TACTICAL_COMPRESSION_MIN_SCALE,
        tacticalReason: 'crossover_focus',
      };
    }
    const distToZone = forwardSDistance(
      player.sAlongOval,
      state.geometry.crossoverZone.startS,
      state.geometry.lapLengthM
    );
    const speed = Math.max(6, player.speedMs);
    if (
      distToZone <= TACTICAL_CROSSOVER_RESUME_GAP_SEC * speed &&
      isCrossoverRequiredOnPass(
        state.distanceId,
        playerRt.crossoverPasses + 1,
        playerRt.pass1RemainingRatio
      )
    ) {
      return {
        timeScale: TACTICAL_COMPRESSION_MIN_SCALE,
        tacticalReason: 'crossover_focus',
      };
    }
  }

  return {
    timeScale: clamp(
      distCfg.tacticalScale,
      TACTICAL_COMPRESSION_MIN_SCALE,
      TACTICAL_COMPRESSION_MAX_SCALE
    ),
    tacticalReason: 'cruise_compression',
  };
}

export function getEffectiveCoachSplitDelta(
  headCoachId: CoachArchetypeId,
  assistantCoachId: CoachArchetypeId | null,
  player: RaceSkaterState,
  allSkaters: readonly RaceSkaterState[],
  ghostRun: GhostRun | null,
  playerModifiers: EffectiveAthleteModifiers
): number | null {
  const hasBoard =
    playerModifiers.headCoach.hasSplitBoard ||
    (playerModifiers.assistantCoach?.hasSplitBoard ?? false);
  void headCoachId;
  void assistantCoachId;
  if (!hasBoard || player.splitsSec.length === 0) return null;

  const lastIdx = player.splitsSec.length - 1;
  const playerSplit = player.splitsSec[lastIdx];

  if (ghostRun && ghostRun.splitsCs[lastIdx] !== undefined) {
    return roundToCentisecond(playerSplit - ghostRun.splitsCs[lastIdx] / 100);
  }

  const rival = allSkaters.find((s) => !s.isPlayer && !s.isGhost);
  if (rival && rival.splitsSec[lastIdx] !== undefined) {
    return roundToCentisecond(playerSplit - rival.splitsSec[lastIdx]);
  }
  return null;
}
