import {
  CURVE_BLOCK_STUMBLE_SEC,
  LACTATE_MAX_PCT,
  RHYTHM_PERFECT_MULT,
  TACTICAL_COMPRESSION_MAX_SCALE,
  TACTICAL_COMPRESSION_MIN_SCALE,
  TACTICAL_CROSSOVER_RESUME_GAP_SEC,
  TACTICAL_FINISH_RESUME_M,
} from '../config/balance';
import { DISTANCES_CONFIG } from '../config/distances';
import type {
  CoachArchetypeId,
  GhostRun,
  LaneId,
  PaceMode,
  RaceInitParams,
  RaceInputState,
  RacePhase,
  RaceSimEvent,
  RaceSimulationState,
  RaceSkaterState,
  SkaterProfile,
  StadiumConfig,
  TrackGeometry,
} from '../types/domain';
import { interpolateGhostDistanceAtTime } from './ghostRecorder';
import {
  AUTO_START_DELAY_SEC,
  computeHoldDurationSec,
  createSeededRng,
  evaluateCrossoverObstruction,
  evaluateStartAction,
  getArmbandForStartLane,
  getPreGunPhaseDurationSec,
  isCrossoverRequiredOnPass,
  resolveFalseStartConsequence,
  shouldDqOnMissedCrossover,
  stepSeededRng,
} from './isuRules';
import {
  clamp,
  computeCanonicalDs,
  computeEffectiveModifiers,
  computeRhythmWindowHalfWidths,
  computeSkaterTargetMaxSpeedMs,
  computeSlipstreamState,
  EffectiveAthleteModifiers,
  evaluatePushInput,
  getRhythmCycleHz,
  PASSIVE_RHYTHM_MULT,
  stepCurveDynamics,
  stepSkaterPhysiology,
  stepSkaterSpeed,
} from './physics';
import {
  computeDistanceRaceLayout,
  computeTrackGeometry,
  forwardSDistance,
  getLaneLateralOffsetM,
  InitialZoneCrossoverOverride,
  isInCrossoverZone,
  normalizeS,
  projectOvalPosition,
} from './trackGeometry';

const MASS_START_SPRINT_POINTS = [3, 2, 1] as const;
const MASS_START_FINISH_POINTS = [60, 40, 20, 10, 6, 3] as const;
const TEAM_PURSUIT_ROTATION_COOLDOWN_SEC = 2.0;
const TEAM_PURSUIT_ROTATION_DURATION_SEC = 1.6;

interface SkaterRuntimeMeta {
  startS: number;
  canonicalTotalS: number;
  coveredCanonicalS: number;
  crossoverPasses: number;
  inCrossoverNow: boolean;
  pass1RemainingRatio: number | null;
  mustSwapPass: boolean;
  initialZoneOverride?: InitialZoneCrossoverOverride;
  completedPassIndex: number;
  isSwappingLanes: boolean;
  targetLaneBaseM: number;
  penaltyTimeSec: number;
  obstructionWarnings: number;
  lastPushClockSec: number;
  lastPushImpulseMult: number;
  lastPushImpulseTimerSec: number;
  launchQuality: number;
  hasLaunched: boolean;
  lastRotationClockSec: number;
  rotationDropTimerSec: number;
  rotationSurgeTimerSec: number;
}

interface InternalSimMeta {
  seed: number;
  rngState: number;
  exactClockSec: number;
  stadium: StadiumConfig;
  hasEmergencySharpen: boolean;
  ghostRun: GhostRun | null;
  skaterProfiles: Record<string, SkaterProfile>;
  skaterRuntime: Record<string, SkaterRuntimeMeta>;
  rhythmPhase: number;
  bellLapEmitted: boolean;
  photofinishEmitted: boolean;
  intermediateSprintLaps: number[];
  sprintRankCounterByLap: Record<number, number>;
  finishRankCounter: number;
}

interface InternalRaceSimulationState extends RaceSimulationState {
  _internal: InternalSimMeta;
}

export function roundToCentisecond(sec: number): number {
  return Math.round(sec * 100) / 100;
}

function oppositeLane(lane: LaneId): LaneId {
  return lane === 'inner' ? 'outer' : 'inner';
}

function makeVariantProfile(
  base: SkaterProfile,
  id: string,
  name: string,
  scale: number
): SkaterProfile {
  return {
    ...base,
    id,
    name,
    stats: {
      explosiveStart: clamp(Math.round(base.stats.explosiveStart * scale), 1, 25),
      pushPower: clamp(Math.round(base.stats.pushPower * scale), 1, 25),
      curveTech: clamp(Math.round(base.stats.curveTech * scale), 1, 25),
      lactateThreshold: clamp(Math.round(base.stats.lactateThreshold * scale), 1, 25),
      aerodynamics: clamp(Math.round(base.stats.aerodynamics * scale), 1, 25),
      composure: clamp(Math.round(base.stats.composure * scale), 1, 25),
    },
  };
}

function createInitialSkaterRuntime(
  geometry: TrackGeometry,
  distanceId: RaceInitParams['distanceId'],
  startS: number,
  canonicalTotalS: number,
  startLane: LaneId,
  initialZoneOverride?: InitialZoneCrossoverOverride
): SkaterRuntimeMeta {
  const inZone = isInCrossoverZone(geometry, startS);
  const computedPass1Ratio = inZone
    ? (geometry.crossoverZone.endS - normalizeS(startS, geometry.lapLengthM)) /
      geometry.straightLengthM
    : null;
  const crossoverPasses = initialZoneOverride
    ? initialZoneOverride.crossoverPasses
    : inZone
    ? 1
    : 0;
  const pass1RemainingRatio =
    crossoverPasses === 0 ? null : computedPass1Ratio;
  const mustSwapPass = initialZoneOverride
    ? initialZoneOverride.mustSwapPass
    : inZone &&
      isCrossoverRequiredOnPass(distanceId, 1, pass1RemainingRatio);

  return {
    startS,
    canonicalTotalS,
    coveredCanonicalS: 0,
    crossoverPasses,
    inCrossoverNow: inZone,
    pass1RemainingRatio,
    mustSwapPass,
    ...(initialZoneOverride ? { initialZoneOverride } : {}),
    completedPassIndex: 0,
    isSwappingLanes: false,
    targetLaneBaseM: getLaneLateralOffsetM(geometry, startLane),
    penaltyTimeSec: 0,
    obstructionWarnings: 0,
    lastPushClockSec: -10,
    lastPushImpulseMult: PASSIVE_RHYTHM_MULT,
    lastPushImpulseTimerSec: 0,
    launchQuality: 1,
    hasLaunched: false,
    lastRotationClockSec: -10,
    rotationDropTimerSec: 0,
    rotationSurgeTimerSec: 0,
  };
}

function createSkaterState(
  id: string,
  name: string,
  isPlayer: boolean,
  isGhost: boolean,
  teamId: 'player' | 'opponent' | undefined,
  lane: LaneId,
  startS: number,
  targetDistanceM: number,
  totalLaps: number,
  lateralOffsetM: number,
  lapLengthM: number
): RaceSkaterState {
  return {
    id,
    name,
    isPlayer,
    isGhost,
    teamId,
    lane,
    armband: getArmbandForStartLane(lane),
    distanceM: 0,
    targetDistanceM,
    lapProgress: normalizeS(startS, lapLengthM) / lapLengthM,
    currentLap: 1,
    totalLaps,
    sAlongOval: normalizeS(startS, lapLengthM),
    lateralOffsetM,
    speedMs: 0,
    cadenceRpm: 0,
    paceMode: 'cruise',
    lactatePct: 0,
    heartRateBpm: 72,
    inDraft: false,
    isBonked: false,
    stumbleTimerSec: 0,
    falseStarts: 0,
    warnings: 0,
    penaltyTimeSec: 0,
    disqualReason: null,
    splitsSec: [],
    finishTimeSec: null,
    sprintPoints: 0,
  };
}

export function createRaceSimulation(
  params: RaceInitParams
): RaceSimulationState {
  const lapLengthM = params.trackLengthOverrideM ?? params.stadium.lapLengthM;
  const geometry = computeTrackGeometry(lapLengthM);
  const layout = computeDistanceRaceLayout(
    geometry,
    params.distanceId,
    params.category
  );
  const distCfg = DISTANCES_CONFIG[params.distanceId];

  const seed = (params.seed ?? 1337) >>> 0;
  const rng = createSeededRng(seed);
  const holdTargetSec = computeHoldDurationSec(rng);
  const rngAfterHold = stepSeededRng(seed).nextState;

  const playerModifiers = computeEffectiveModifiers(
    params.playerProfile,
    params.stadium,
    params.coachId,
    params.assistantCoachId ?? null
  );
  const { goodHalf } = computeRhythmWindowHalfWidths(playerModifiers);

  const skaters: RaceSkaterState[] = [];
  const skaterProfiles: Record<string, SkaterProfile> = {};
  const skaterRuntime: Record<string, SkaterRuntimeMeta> = {};

  if (params.distanceId === 'mass_start') {
    const packSize = distCfg.packSize;
    for (let i = 0; i < packSize; i += 1) {
      const isPlayer = i === 0;
      const id = isPlayer ? 'player' : `rival_${i}`;
      const profile = isPlayer
        ? params.playerProfile
        : makeVariantProfile(
            params.opponentProfile,
            id,
            `${params.opponentProfile.name} #${i}`,
            0.94 + (i % 4) * 0.035
          );
      const lat = Math.min(geometry.laneWidthM - 0.3, i * 0.45);
      skaterProfiles[id] = profile;
      skaterRuntime[id] = createInitialSkaterRuntime(
        geometry,
        params.distanceId,
        0,
        layout.targetDistanceM,
        'inner'
      );
      skaterRuntime[id].targetLaneBaseM = lat;
      skaters.push(
        createSkaterState(
          id,
          profile.name,
          isPlayer,
          false,
          undefined,
          'inner',
          0,
          layout.targetDistanceM,
          layout.totalLaps,
          lat,
          geometry.lapLengthM
        )
      );
    }
  } else if (params.distanceId === 'team_pursuit') {
    const perTeam = distCfg.skatersPerTeam;
    for (let i = 0; i < perTeam; i += 1) {
      const isPlayer = i === 0;
      const id = isPlayer ? 'player' : `player_${i + 1}`;
      const profile = isPlayer
        ? params.playerProfile
        : makeVariantProfile(
            params.playerProfile,
            id,
            `${params.playerProfile.name} #${i + 1}`,
            0.98 - i * 0.01
          );
      const startOffsetM = i * 1.8;
      const startS = normalizeS(-startOffsetM, geometry.lapLengthM);
      const totalCanS = layout.targetDistanceM + startOffsetM;
      skaterProfiles[id] = profile;
      skaterRuntime[id] = createInitialSkaterRuntime(
        geometry,
        params.distanceId,
        startS,
        totalCanS,
        'inner'
      );
      skaters.push(
        createSkaterState(
          id,
          profile.name,
          isPlayer,
          false,
          'player',
          'inner',
          startS,
          totalCanS,
          layout.totalLaps,
          0,
          geometry.lapLengthM
        )
      );
    }
    for (let i = 0; i < perTeam; i += 1) {
      const id = `opponent_${i + 1}`;
      const profile = makeVariantProfile(
        params.opponentProfile,
        id,
        `${params.opponentProfile.name} #${i + 1}`,
        0.98 - i * 0.01
      );
      const startOffsetM = i * 1.8;
      const startS = normalizeS(
        geometry.lapLengthM / 2 - startOffsetM,
        geometry.lapLengthM
      );
      const totalCanS = layout.targetDistanceM + startOffsetM;
      skaterProfiles[id] = profile;
      skaterRuntime[id] = createInitialSkaterRuntime(
        geometry,
        params.distanceId,
        startS,
        totalCanS,
        'inner'
      );
      skaters.push(
        createSkaterState(
          id,
          profile.name,
          false,
          false,
          'opponent',
          'inner',
          startS,
          totalCanS,
          layout.totalLaps,
          0,
          geometry.lapLengthM
        )
      );
    }
  } else {
    const playerLane: LaneId = params.playerStartLane ?? 'inner';
    const oppLane: LaneId = oppositeLane(playerLane);

    const playerStartS =
      playerLane === 'inner' ? layout.innerStartS : layout.outerStartS;
    const playerCanonS =
      playerLane === 'inner'
        ? layout.innerCanonicalTotalS
        : layout.outerCanonicalTotalS;
    const playerInitialOverride =
      playerLane === 'inner'
        ? layout.innerInitialZoneOverride
        : layout.outerInitialZoneOverride;
    const playerTotalLaps = Math.max(
      1,
      Math.ceil((playerCanonS - 1e-6) / geometry.lapLengthM)
    );

    const oppStartS =
      oppLane === 'inner' ? layout.innerStartS : layout.outerStartS;
    const oppCanonS =
      oppLane === 'inner'
        ? layout.innerCanonicalTotalS
        : layout.outerCanonicalTotalS;
    const oppInitialOverride =
      oppLane === 'inner'
        ? layout.innerInitialZoneOverride
        : layout.outerInitialZoneOverride;
    const oppTotalLaps = Math.max(
      1,
      Math.ceil((oppCanonS - 1e-6) / geometry.lapLengthM)
    );

    skaterProfiles.player = params.playerProfile;
    skaterRuntime.player = createInitialSkaterRuntime(
      geometry,
      params.distanceId,
      playerStartS,
      playerCanonS,
      playerLane,
      playerInitialOverride
    );
    skaters.push(
      createSkaterState(
        'player',
        params.playerProfile.name,
        true,
        false,
        undefined,
        playerLane,
        playerStartS,
        layout.targetDistanceM,
        playerTotalLaps,
        getLaneLateralOffsetM(geometry, playerLane),
        geometry.lapLengthM
      )
    );

    skaterProfiles.opponent = params.opponentProfile;
    skaterRuntime.opponent = createInitialSkaterRuntime(
      geometry,
      params.distanceId,
      oppStartS,
      oppCanonS,
      oppLane,
      oppInitialOverride
    );
    skaters.push(
      createSkaterState(
        'opponent',
        params.opponentProfile.name,
        false,
        false,
        undefined,
        oppLane,
        oppStartS,
        layout.targetDistanceM,
        oppTotalLaps,
        getLaneLateralOffsetM(geometry, oppLane),
        geometry.lapLengthM
      )
    );

    if (params.ghostRun) {
      const ghostStartS =
        oppLane === 'inner' ? layout.innerStartS : layout.outerStartS;
      const ghostCanonS =
        oppLane === 'inner'
          ? layout.innerCanonicalTotalS
          : layout.outerCanonicalTotalS;
      const ghostTotalLaps = Math.max(
        1,
        Math.ceil((ghostCanonS - 1e-6) / geometry.lapLengthM)
      );
      skaterRuntime.ghost = createInitialSkaterRuntime(
        geometry,
        params.distanceId,
        ghostStartS,
        ghostCanonS,
        oppLane,
        oppInitialOverride
      );
      skaters.push(
        createSkaterState(
          'ghost',
          params.ghostRun.playerName,
          false,
          true,
          undefined,
          oppLane,
          ghostStartS,
          layout.targetDistanceM,
          ghostTotalLaps,
          getLaneLateralOffsetM(geometry, oppLane),
          geometry.lapLengthM
        )
      );
    }
  }

  const state: InternalRaceSimulationState = {
    phase: 'countdown',
    distanceId: params.distanceId,
    category: params.category,
    stadiumId: params.stadium.id,
    geometry,
    raceClockSec: 0,
    holdElapsedSec: 0,
    holdTargetSec,
    timeScale: 1,
    tacticalReason: 'normal',
    rhythmCursor: 0.5,
    rhythmWindow: {
      center: 0.5,
      halfWidth: goodHalf,
    },
    mustSwapThisStraight: skaterRuntime.player?.mustSwapPass ?? false,
    crossoverCompletedForLap: 0,
    activeCoachId: params.coachId,
    assistantCoachId: params.assistantCoachId ?? null,
    coachSplitDeltaSec: null,
    cameraPref: params.cameraPref,
    skaters,
    events: [],
    lastReactionSec: null,
    _internal: {
      seed,
      rngState: rngAfterHold,
      exactClockSec: 0,
      stadium: params.stadium,
      hasEmergencySharpen: false,
      ghostRun: params.ghostRun ?? null,
      skaterProfiles,
      skaterRuntime,
      rhythmPhase: 0.25,
      bellLapEmitted: false,
      photofinishEmitted: false,
      intermediateSprintLaps: layout.intermediateSprintLaps,
      sprintRankCounterByLap: {},
      finishRankCounter: 0,
    },
  };

  return state;
}

function resetSkatersForFalseStart(
  skaters: RaceSkaterState[],
  runtime: Record<string, SkaterRuntimeMeta>,
  geometry: TrackGeometry,
  distanceId: RaceInitParams['distanceId']
): { skaters: RaceSkaterState[]; runtime: Record<string, SkaterRuntimeMeta> } {
  const nextRuntime: Record<string, SkaterRuntimeMeta> = {};
  const nextSkaters = skaters.map((s) => {
    const rt = runtime[s.id];
    const startLane = s.armband === 'white' ? 'inner' : 'outer';
    const freshRt = createInitialSkaterRuntime(
      geometry,
      distanceId,
      rt.startS,
      rt.canonicalTotalS,
      startLane,
      rt.initialZoneOverride
    );
    freshRt.targetLaneBaseM = rt.targetLaneBaseM;
    freshRt.obstructionWarnings = rt.obstructionWarnings;
    nextRuntime[s.id] = freshRt;
    return {
      ...s,
      lane: startLane as LaneId,
      distanceM: 0,
      lapProgress: normalizeS(rt.startS, geometry.lapLengthM) / geometry.lapLengthM,
      currentLap: 1,
      sAlongOval: normalizeS(rt.startS, geometry.lapLengthM),
      lateralOffsetM:
        distanceId === 'mass_start'
          ? rt.targetLaneBaseM
          : getLaneLateralOffsetM(geometry, startLane),
      speedMs: 0,
      cadenceRpm: 0,
      lactatePct: 0,
      heartRateBpm: 72,
      inDraft: false,
      isBonked: false,
      stumbleTimerSec: 0,
      splitsSec: [],
      finishTimeSec: null,
    };
  });

  return { skaters: nextSkaters, runtime: nextRuntime };
}

function chooseAiPaceMode(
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
  if (skater.lactatePct >= 86) return 'eco';

  if (distanceId === '500m') {
    if (prev === 'eco') return skater.lactatePct < 70 ? 'cruise' : 'eco';
    if (prev === 'spurt') return skater.lactatePct >= 82 ? 'cruise' : 'spurt';
    return skater.lactatePct < 70 ? 'spurt' : 'cruise';
  }
  if (distanceId === '1000m') {
    const finishZone = remainingM < 350;
    if (prev === 'eco') {
      if (skater.lactatePct >= 66) return 'eco';
      return finishZone ? 'spurt' : 'cruise';
    }
    if (prev === 'spurt') {
      if (finishZone && skater.lactatePct < 82) return 'spurt';
      return skater.lactatePct >= 78 ? 'eco' : 'cruise';
    }
    if (skater.lactatePct >= 78) return 'eco';
    if (finishZone && skater.lactatePct < 68) return 'spurt';
    return 'cruise';
  }
  if (distanceId === 'mass_start') {
    const nearSprint = intermediateSprintLaps.some(
      (lap) => Math.abs(lap - skater.currentLap) === 0 && skater.lapProgress > 0.72
    );
    const sprintZone = nearSprint || remainingM < lapLengthM;
    if (prev === 'eco') {
      if (skater.lactatePct >= 62) return 'eco';
      return sprintZone && skater.lactatePct < 60 ? 'spurt' : 'cruise';
    }
    if (prev === 'spurt') {
      if (sprintZone && skater.lactatePct < 82) return 'spurt';
      return skater.lactatePct >= 82 ? 'eco' : 'cruise';
    }
    if (skater.lactatePct >= 82) return 'eco';
    if (sprintZone && skater.lactatePct < 66) return 'spurt';
    return 'cruise';
  }
  if (distanceId === 'team_pursuit') {
    const teamMates = allSkaters.filter(
      (o) => o.teamId === skater.teamId && !o.isGhost && o.finishTimeSec === null
    );
    if (teamMates.length === 0) {
      return prev === 'eco' && skater.lactatePct >= 60 ? 'eco' : 'cruise';
    }
    const remOf = (m: RaceSkaterState) => {
      const mRt = runtime[m.id];
      return mRt
        ? mRt.canonicalTotalS - mRt.coveredCanonicalS
        : m.targetDistanceM - m.distanceM;
    };
    const minRem = Math.min(...teamMates.map(remOf));
    const gap = remOf(skater) - minRem;
    const isLeader = gap < 0.6;
    if (isLeader) {
      if (prev === 'eco') return skater.lactatePct < 58 ? 'cruise' : 'eco';
      return skater.lactatePct >= 72 ? 'eco' : 'cruise';
    }
    if (prev === 'spurt') {
      if (gap > 1.2 && skater.lactatePct < 80) return 'spurt';
      return skater.lactatePct >= 76 ? 'eco' : 'cruise';
    }
    if (prev === 'eco') {
      if (gap > 4.5 && skater.lactatePct < 70) return 'spurt';
      return skater.lactatePct < 60 ? 'cruise' : 'eco';
    }
    if (gap > 3.2 && skater.lactatePct < 72) return 'spurt';
    if (skater.lactatePct >= 76) return 'eco';
    return 'cruise';
  }

  const finishZone = remainingM < 300;
  if (prev === 'eco') {
    if (skater.lactatePct >= 60) return 'eco';
    return finishZone ? 'spurt' : 'cruise';
  }
  if (prev === 'spurt') {
    if (finishZone && skater.lactatePct < 80) return 'spurt';
    return skater.lactatePct >= 74 ? 'eco' : 'cruise';
  }
  if (skater.lactatePct >= 74) return 'eco';
  if (finishZone && skater.lactatePct < 66) return 'spurt';
  return 'cruise';
}

function computeTacticalCompression(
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

function getEffectiveCoachSplitDelta(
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

export function stepRaceSimulation(
  rawState: RaceSimulationState,
  dtSec: number,
  input: RaceInputState
): RaceSimulationState {
  if (
    rawState.phase === 'finished' ||
    rawState.phase === 'dq' ||
    dtSec <= 0 ||
    !Number.isFinite(dtSec)
  ) {
    return rawState;
  }

  const state = rawState as InternalRaceSimulationState;
  const meta = state._internal;
  const events: RaceSimEvent[] = [...state.events];
  const playerIdx = state.skaters.findIndex((s) => s.isPlayer);
  if (playerIdx < 0) return rawState;

  const player = state.skaters[playerIdx];
  const playerProfile = meta.skaterProfiles[player.id];
  const playerModifiers = computeEffectiveModifiers(
    playerProfile,
    meta.stadium,
    state.activeCoachId,
    state.assistantCoachId
  );

  // 1. Pre-Gun Phases: countdown -> marks -> ready -> hold -> running
  if (
    state.phase === 'countdown' ||
    state.phase === 'marks' ||
    state.phase === 'ready' ||
    state.phase === 'hold'
  ) {
    if (
      input.pushTriggered &&
      (state.phase === 'marks' ||
        state.phase === 'ready' ||
        state.phase === 'hold')
    ) {
      const fsRes = resolveFalseStartConsequence(
        player.falseStarts,
        player.warnings
      );
      events.push({
        type: 'false_start',
        skaterId: player.id,
        timeSec: 0,
        detail: fsRes.isDq ? 'dq' : 'warning',
      });

      if (fsRes.isDq) {
        events.push({
          type: 'dq',
          skaterId: player.id,
          timeSec: 0,
          detail: 'race.dqFalseStart',
        });
        const nextSkaters = state.skaters.map((s) =>
          s.isPlayer
            ? {
                ...s,
                falseStarts: fsRes.falseStarts,
                warnings: fsRes.warnings,
                disqualReason: fsRes.disqualReason,
              }
            : s
        );
        return {
          ...state,
          phase: 'dq',
          skaters: nextSkaters,
          events,
        };
      }

      // 1st false start warning: reset to marks with fresh hold duration
      const rngStep = stepSeededRng(meta.rngState);
      const nextHold = computeHoldDurationSec(() => rngStep.value);
      const reset = resetSkatersForFalseStart(
        state.skaters.map((s) =>
          s.isPlayer
            ? { ...s, falseStarts: fsRes.falseStarts, warnings: fsRes.warnings }
            : s
        ),
        meta.skaterRuntime,
        state.geometry,
        state.distanceId
      );
      events.push({ type: 'marks', skaterId: 'race', timeSec: 0 });
      return {
        ...state,
        phase: 'marks',
        raceClockSec: 0,
        holdElapsedSec: 0,
        holdTargetSec: nextHold,
        timeScale: 1,
        tacticalReason: 'normal',
        skaters: reset.skaters,
        events,
        _internal: {
          ...meta,
          rngState: rngStep.nextState,
          exactClockSec: 0,
          skaterRuntime: reset.runtime,
        },
      } as InternalRaceSimulationState;
    }

    const nextElapsed = state.holdElapsedSec + dtSec;
    if (state.phase === 'hold') {
      if (nextElapsed >= state.holdTargetSec) {
        const overshoot = roundToCentisecond(
          Math.max(0, nextElapsed - state.holdTargetSec)
        );
        events.push({ type: 'gun', skaterId: 'race', timeSec: 0 });
        return {
          ...state,
          phase: 'running',
          holdElapsedSec: state.holdTargetSec,
          raceClockSec: overshoot,
          events,
          _internal: {
            ...meta,
            exactClockSec: overshoot,
          },
        } as InternalRaceSimulationState;
      }
      return {
        ...state,
        holdElapsedSec: nextElapsed,
        events,
      };
    }

    const dur = getPreGunPhaseDurationSec(state.phase);
    if (nextElapsed >= dur) {
      let nextPhase: RacePhase = 'marks';
      if (state.phase === 'countdown') {
        nextPhase = 'marks';
        events.push({ type: 'marks', skaterId: 'race', timeSec: 0 });
      } else if (state.phase === 'marks') {
        nextPhase = 'ready';
        events.push({ type: 'ready', skaterId: 'race', timeSec: 0 });
      } else if (state.phase === 'ready') {
        nextPhase = 'hold';
      }
      return {
        ...state,
        phase: nextPhase,
        holdElapsedSec: 0,
        events,
      };
    }

    return {
      ...state,
      holdElapsedSec: nextElapsed,
      events,
    };
  }

  // 2. Running / Photofinish phase
  let skaters = state.skaters.map((s) => ({
    ...s,
    splitsSec: [...s.splitsSec],
  }));
  let runtime: Record<string, SkaterRuntimeMeta> = {};
  for (const [id, rt] of Object.entries(meta.skaterRuntime)) {
    runtime[id] = { ...rt };
  }

  let exactClockSec = meta.exactClockSec;
  let lastReactionSec = state.lastReactionSec;
  let rhythmPhase = meta.rhythmPhase;
  let rhythmCursor = state.rhythmCursor;
  let bellLapEmitted = meta.bellLapEmitted;
  let photofinishEmitted = meta.photofinishEmitted;
  let rngState = meta.rngState;
  const sprintRankCounterByLap = { ...meta.sprintRankCounterByLap };
  let finishRankCounter = meta.finishRankCounter;
  let phase: RacePhase = state.phase;

  const distCfg = DISTANCES_CONFIG[state.distanceId];
  const playerRt = runtime[player.id];
  let justLaunchedThisStep = false;

  // Check post-gun reaction (including < 0.100s false start check)
  // Reaction timestamp includes the current step duration dtSec when push is pressed during this step.
  if (!playerRt.hasLaunched) {
    if (input.pushTriggered) {
      const reactionClockSec = exactClockSec + dtSec;
      const startEval = evaluateStartAction(
        'running',
        reactionClockSec,
        playerModifiers.startWindowBonusSec,
        playerModifiers.effectiveStats.composure
      );
      if (startEval.isFalseStart) {
        const fsRes = resolveFalseStartConsequence(
          skaters[playerIdx].falseStarts,
          skaters[playerIdx].warnings
        );
        events.push({
          type: 'false_start',
          skaterId: player.id,
          timeSec: roundToCentisecond(reactionClockSec),
          detail: fsRes.isDq ? 'dq' : 'warning',
        });

        if (fsRes.isDq) {
          events.push({
            type: 'dq',
            skaterId: player.id,
            timeSec: roundToCentisecond(reactionClockSec),
            detail: 'race.dqFalseStart',
          });
          skaters[playerIdx] = {
            ...skaters[playerIdx],
            falseStarts: fsRes.falseStarts,
            warnings: fsRes.warnings,
            disqualReason: fsRes.disqualReason,
          };
          return {
            ...state,
            phase: 'dq',
            lastReactionSec: roundToCentisecond(reactionClockSec),
            skaters,
            events,
          };
        }

        const rngStep = stepSeededRng(rngState);
        const nextHold = computeHoldDurationSec(() => rngStep.value);
        const reset = resetSkatersForFalseStart(
          skaters.map((s) =>
            s.isPlayer
              ? { ...s, falseStarts: fsRes.falseStarts, warnings: fsRes.warnings }
              : s
          ),
          runtime,
          state.geometry,
          state.distanceId
        );
        events.push({ type: 'marks', skaterId: 'race', timeSec: 0 });
        return {
          ...state,
          phase: 'marks',
          raceClockSec: 0,
          holdElapsedSec: 0,
          holdTargetSec: nextHold,
          timeScale: 1,
          tacticalReason: 'normal',
          lastReactionSec: roundToCentisecond(reactionClockSec),
          skaters: reset.skaters,
          events,
          _internal: {
            ...meta,
            rngState: rngStep.nextState,
            exactClockSec: 0,
            skaterRuntime: reset.runtime,
          },
        } as InternalRaceSimulationState;
      }

      // Legal launch!
      playerRt.hasLaunched = true;
      playerRt.launchQuality = startEval.launchQuality;
      lastReactionSec = roundToCentisecond(
        startEval.reactionSec ?? reactionClockSec
      );
      const catMult = state.category === 'women' ? 0.935 : 1.0;
      skaters[playerIdx].speedMs =
        (2.6 + playerModifiers.statBonuses.explosiveStart * 3.8) *
        startEval.launchQuality *
        catMult;
      playerRt.lastPushClockSec = reactionClockSec;
      playerRt.lastPushImpulseMult = RHYTHM_PERFECT_MULT;
      playerRt.lastPushImpulseTimerSec = 0.55;
      justLaunchedThisStep = true;
    } else if (exactClockSec + dtSec >= AUTO_START_DELAY_SEC) {
      const autoClockSec = exactClockSec + dtSec;
      playerRt.hasLaunched = true;
      playerRt.launchQuality = 0.72;
      lastReactionSec = roundToCentisecond(autoClockSec);
      const catMult = state.category === 'women' ? 0.935 : 1.0;
      skaters[playerIdx].speedMs =
        (2.6 + playerModifiers.statBonuses.explosiveStart * 3.8) *
        0.72 *
        catMult;
      playerRt.lastPushClockSec = autoClockSec;
      playerRt.lastPushImpulseMult = PASSIVE_RHYTHM_MULT;
      playerRt.lastPushImpulseTimerSec = 0.4;
    }
  }

  // AI immediate reaction at 0.14s..0.22s post-gun
  for (let i = 0; i < skaters.length; i += 1) {
    const sk = skaters[i];
    if (sk.isPlayer || sk.isGhost) continue;
    const rt = runtime[sk.id];
    if (!rt.hasLaunched && exactClockSec >= 0.14 + (i % 3) * 0.025) {
      rt.hasLaunched = true;
      rt.launchQuality = 0.95;
      const prof = meta.skaterProfiles[sk.id];
      const mods = computeEffectiveModifiers(prof, meta.stadium, 'veteran_mentor', null);
      const catMult = state.category === 'women' ? 0.935 : 1.0;
      sk.speedMs = (2.6 + mods.statBonuses.explosiveStart * 3.8) * 0.95 * catMult;
    }
  }

  const compression = computeTacticalCompression(
    state,
    skaters[playerIdx],
    playerRt,
    input
  );
  const effectiveDt = dtSec * compression.timeScale;
  const subSteps = Math.max(1, Math.ceil(effectiveDt / 0.05));
  const subDt = effectiveDt / subSteps;

  const { perfectHalf, goodHalf } = computeRhythmWindowHalfWidths(playerModifiers);
  const modifiersCache: Record<string, EffectiveAthleteModifiers> = {
    [player.id]: playerModifiers,
  };

  for (let sub = 0; sub < subSteps; sub += 1) {
    if (phase === 'dq' || phase === 'finished') break;

    exactClockSec += subDt;

    // Advance rhythm oscillator
    const cycleHz = getRhythmCycleHz(input.paceMode);
    rhythmPhase = (rhythmPhase + subDt * cycleHz) % 1;
    rhythmCursor =
      rhythmPhase < 0.5 ? rhythmPhase * 2 : (1 - rhythmPhase) * 2;

    const consumePush = sub === 0 && input.pushTriggered && !justLaunchedThisStep;
    const consumeSwap = sub === 0 && input.swapLaneRequested;

    // Team pursuit rotation trigger by player
    if (
      state.distanceId === 'team_pursuit' &&
      consumeSwap &&
      exactClockSec - playerRt.lastRotationClockSec >=
        TEAM_PURSUIT_ROTATION_COOLDOWN_SEC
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
        runtime[leader.id].rotationDropTimerSec =
          TEAM_PURSUIT_ROTATION_DURATION_SEC;
        runtime[second.id].rotationSurgeTimerSec =
          TEAM_PURSUIT_ROTATION_DURATION_SEC;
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
        const lastOppRot = Math.max(
          ...oppTeam.map((m) => runtime[m.id].lastRotationClockSec)
        );
        const oppLeaderRem =
          oppLeaderRt.canonicalTotalS - oppLeaderRt.coveredCanonicalS;
        if (
          oppLeader.lactatePct >= 65 &&
          oppLeaderRem > 150 &&
          exactClockSec - lastOppRot >= 6.0 &&
          oppLeaderRt.rotationDropTimerSec <= 0 &&
          runtime[oppSecond.id].rotationSurgeTimerSec <= 0
        ) {
          oppLeaderRt.rotationDropTimerSec = TEAM_PURSUIT_ROTATION_DURATION_SEC;
          runtime[oppSecond.id].rotationSurgeTimerSec =
            TEAM_PURSUIT_ROTATION_DURATION_SEC;
          oppLeaderRt.lastRotationClockSec = exactClockSec;
          runtime[oppSecond.id].lastRotationClockSec = exactClockSec;
        }
      }
    }

    // Step each active skater
    for (let i = 0; i < skaters.length; i += 1) {
      const sk = skaters[i];
      if (sk.isGhost || sk.disqualReason !== null || sk.finishTimeSec !== null) {
        continue;
      }

      const rt = runtime[sk.id];
      if (!rt.hasLaunched) continue;

      const prof = meta.skaterProfiles[sk.id];
      const mods =
        modifiersCache[sk.id] ??
        (modifiersCache[sk.id] = computeEffectiveModifiers(
          prof,
          meta.stadium,
          sk.isPlayer ? state.activeCoachId : 'veteran_mentor',
          sk.isPlayer ? state.assistantCoachId : null
        ));

      if (rt.rotationDropTimerSec > 0) {
        rt.rotationDropTimerSec = Math.max(0, rt.rotationDropTimerSec - subDt);
      }
      if (rt.rotationSurgeTimerSec > 0) {
        rt.rotationSurgeTimerSec = Math.max(0, rt.rotationSurgeTimerSec - subDt);
      }
      if (rt.lastPushImpulseTimerSec > 0) {
        rt.lastPushImpulseTimerSec = Math.max(0, rt.lastPushImpulseTimerSec - subDt);
      }

      sk.inDraft = computeSlipstreamState(
        sk,
        skaters,
        state.geometry,
        distCfg.hasCrossovers
      );

      let pushMissLactate = 0;
      let spamBlockedSpeedGain = false;

      if (sk.isPlayer) {
        sk.paceMode = input.paceMode;
        if (consumePush) {
          const timeSinceLast = exactClockSec - rt.lastPushClockSec;
          const pushEval = evaluatePushInput(
            rhythmCursor,
            state.rhythmWindow.center,
            goodHalf,
            perfectHalf,
            timeSinceLast
          );
          rt.lastPushClockSec = exactClockSec;
          if (pushEval.isSpam) {
            spamBlockedSpeedGain = true;
            pushMissLactate = pushEval.lactateDeltaPct;
            events.push({
              type: 'push_miss',
              skaterId: sk.id,
              timeSec: roundToCentisecond(exactClockSec),
              detail: 'spam',
            });
          } else {
            events.push({
              type:
                pushEval.rating === 'perfect'
                  ? 'push_perfect'
                  : pushEval.rating === 'good'
                  ? 'push_good'
                  : 'push_miss',
              skaterId: sk.id,
              timeSec: roundToCentisecond(exactClockSec),
            });
            rt.lastPushImpulseMult = pushEval.rhythmMult;
            rt.lastPushImpulseTimerSec =
              pushEval.rating === 'miss' ? 0.55 : 0.75;
            pushMissLactate = pushEval.lactateDeltaPct;
          }
        }
      } else {
        sk.paceMode = chooseAiPaceMode(
          sk,
          skaters,
          runtime,
          state.distanceId,
          meta.intermediateSprintLaps,
          state.geometry.lapLengthM,
          rt.rotationDropTimerSec > 0,
          rt.rotationSurgeTimerSec > 0
        );
      }

      const passivePlayerMult =
        compression.timeScale > 1.5 ? 1.0 : PASSIVE_RHYTHM_MULT;
      const rhythmMult =
        rt.lastPushImpulseTimerSec > 0
          ? rt.lastPushImpulseMult
          : sk.isPlayer
          ? passivePlayerMult
          : 1.0;

      const proj = projectOvalPosition(
        state.geometry,
        sk.sAlongOval,
        sk.lateralOffsetM
      );

      let targetSpeed = computeSkaterTargetMaxSpeedMs(
        prof,
        meta.stadium,
        sk.paceMode,
        proj.isCurve,
        sk.inDraft,
        sk.isBonked,
        {
          modifiers: mods,
          rhythmMult,
          distanceM: sk.distanceM,
          headingRad: proj.headingRad,
          timeSec: exactClockSec,
          seed: meta.seed,
          stumbleTimerSec: sk.stumbleTimerSec,
          hasEmergencySharpen: sk.isPlayer && meta.hasEmergencySharpen,
        }
      );

      if (rt.rotationDropTimerSec > 0) {
        targetSpeed *= 0.84;
      } else if (rt.rotationSurgeTimerSec > 0) {
        targetSpeed *= 1.07;
      }

      const effectiveTargetSpeed = spamBlockedSpeedGain
        ? Math.min(targetSpeed, sk.speedMs)
        : targetSpeed;
      sk.speedMs = stepSkaterSpeed(
        sk.speedMs,
        effectiveTargetSpeed,
        mods.statBonuses.explosiveStart,
        subDt
      );

      sk.cadenceRpm = Math.round(
        getRhythmCycleHz(sk.paceMode) * 60 * (sk.stumbleTimerSec > 0 ? 0.65 : 1)
      );

      // Curve dynamics, marker block hits & lane swap lateral interpolation
      const steer = sk.isPlayer ? input.steerLateral : proj.isCurve ? -0.32 : 0;
      const effectiveTargetLat =
        rt.rotationDropTimerSec > 0 ? 1.6 : rt.targetLaneBaseM;
      const curveRes = stepCurveDynamics(
        sk,
        state.geometry,
        prof,
        mods,
        steer,
        rt.isSwappingLanes || rt.rotationDropTimerSec > 0,
        effectiveTargetLat,
        distCfg.hasCrossovers,
        subDt
      );
      sk.lateralOffsetM = curveRes.lateralOffsetM;
      sk.speedMs = curveRes.speedMs;
      sk.stumbleTimerSec = curveRes.stumbleTimerSec;

      if (rt.isSwappingLanes && Math.abs(sk.lateralOffsetM - rt.targetLaneBaseM) < 0.05) {
        sk.lateralOffsetM = rt.targetLaneBaseM;
        rt.isSwappingLanes = false;
      }
      if (curveRes.hitBlock) {
        events.push({
          type: 'block_hit',
          skaterId: sk.id,
          timeSec: roundToCentisecond(exactClockSec),
        });
      }

      // Physiology (lactate, HR, bonk hysteresis)
      const physRes = stepSkaterPhysiology(
        sk,
        mods,
        sk.inDraft,
        pushMissLactate,
        subDt
      );
      sk.lactatePct = physRes.lactatePct;
      sk.heartRateBpm = physRes.heartRateBpm;
      sk.isBonked = physRes.isBonked;
      if (physRes.justBonked) {
        events.push({
          type: 'bonk',
          skaterId: sk.id,
          timeSec: roundToCentisecond(exactClockSec),
        });
      }

      // Advance position
      const dDist = sk.speedMs * subDt;
      const prevS = sk.sAlongOval;
      const ds = computeCanonicalDs(
        state.geometry,
        prevS,
        sk.lane,
        sk.lateralOffsetM,
        dDist
      );
      const nextDist = sk.distanceM + dDist;
      const nextCoveredS = rt.coveredCanonicalS + ds;
      const nextS = normalizeS(prevS + ds, state.geometry.lapLengthM);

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
              (nextS - state.geometry.crossoverZone.startS) /
              state.geometry.straightLengthM;
            if (zoneProgress >= 0.35) {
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
                  if (sk.isPlayer) phase = 'dq';
                  continue;
                }
                if (obs.outcome === 'penalty') {
                  rt.obstructionWarnings += 1;
                  sk.warnings += 1;
                  rt.penaltyTimeSec += obs.penaltySec;
                  sk.penaltyTimeSec = rt.penaltyTimeSec;
                  sk.stumbleTimerSec = Math.max(
                    sk.stumbleTimerSec,
                    CURVE_BLOCK_STUMBLE_SEC
                  );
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
            if (sk.isPlayer) phase = 'dq';
            continue;
          }
          rt.mustSwapPass = false;
        }
      }

      // Check finish & lap splits via exact canonical finish-line crossings
      const lapL = state.geometry.lapLengthM;
      const prevCoveredS = rt.coveredCanonicalS;
      const finishedNow = nextCoveredS >= rt.canonicalTotalS - 1e-6;
      const isTeamPursuitOpp =
        sk.teamId === 'opponent' && state.distanceId === 'team_pursuit';

      if (finishedNow) {
        const neededDs = Math.max(0, rt.canonicalTotalS - prevCoveredS);
        const frac = ds > 1e-9 ? clamp(neededDs / ds, 0, 1) : 1;
        const exactFinish =
          exactClockSec - subDt + subDt * frac + rt.penaltyTimeSec;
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
          const pts = MASS_START_FINISH_POINTS[finishRankCounter] ?? 0;
          sk.sprintPoints += pts;
          finishRankCounter += 1;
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
          rt.canonicalTotalS > 0
            ? sk.targetDistanceM * (nextCoveredS / rt.canonicalTotalS)
            : nextDist
        );
        sk.sAlongOval = nextS;

        while (sk.splitsSec.length < sk.totalLaps - 1) {
          const nextLapIdx = sk.splitsSec.length + 1;
          const thresholdCanS =
            rt.canonicalTotalS - (sk.totalLaps - nextLapIdx) * lapL;
          if (nextCoveredS < thresholdCanS - 1e-6) break;

          const neededDs = Math.max(0, thresholdCanS - prevCoveredS);
          const frac = ds > 1e-9 ? clamp(neededDs / ds, 0, 1) : 1;
          const splitTime = roundToCentisecond(
            exactClockSec - subDt + subDt * frac + rt.penaltyTimeSec
          );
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
          Math.max(
            1,
            sk.totalLaps -
              Math.floor(Math.max(0, remainingCanS - 1e-6) / lapL)
          )
        );
        sk.lapProgress = nextS / lapL;

        if (
          sk.isPlayer &&
          sk.totalLaps > 1 &&
          sk.currentLap === sk.totalLaps &&
          !bellLapEmitted
        ) {
          bellLapEmitted = true;
          events.push({
            type: 'bell_lap',
            skaterId: sk.id,
            timeSec: roundToCentisecond(exactClockSec),
          });
        }
      }
    }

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
          gSk.targetDistanceM > 0
            ? gRt.canonicalTotalS * (gDist / gSk.targetDistanceM)
            : 0;
        const dsG = Math.max(0, targetCoveredS - gRt.coveredCanonicalS);

        const nextGhostS = normalizeS(
          gSk.sAlongOval + dsG,
          state.geometry.lapLengthM
        );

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
              (nextGhostS - state.geometry.crossoverZone.startS) /
              state.geometry.straightLengthM;
            if (zoneProgress >= 0.35) {
              const newLane = oppositeLane(gSk.lane);
              gSk.lane = newLane;
              gRt.isSwappingLanes = true;
              gRt.targetLaneBaseM = getLaneLateralOffsetM(
                state.geometry,
                newLane
              );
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
          const swapSpeed = state.geometry.laneWidthM / 1.1;
          const diff = gRt.targetLaneBaseM - gSk.lateralOffsetM;
          const step =
            Math.sign(diff) * Math.min(Math.abs(diff), swapSpeed * subDt);
          gSk.lateralOffsetM += step;
          if (Math.abs(gSk.lateralOffsetM - gRt.targetLaneBaseM) < 0.05) {
            gSk.lateralOffsetM = gRt.targetLaneBaseM;
            gRt.isSwappingLanes = false;
          }
        }

        const ghostFinished =
          gDist >= gSk.targetDistanceM - 1e-6 ||
          targetCoveredS >= gRt.canonicalTotalS - 1e-6;
        gSk.distanceM = gDist;
        gRt.coveredCanonicalS = ghostFinished
          ? gRt.canonicalTotalS
          : targetCoveredS;
        gSk.sAlongOval = ghostFinished ? 0 : nextGhostS;
        gSk.speedMs = subDt > 0 ? dG / subDt : gSk.speedMs;
        gSk.lapProgress = ghostFinished
          ? 1
          : gSk.sAlongOval / state.geometry.lapLengthM;
        if (ghostFinished && gSk.finishTimeSec === null) {
          gSk.finishTimeSec = roundToCentisecond(
            meta.ghostRun.finishTimeCs / 100
          );
        }
      }
    }

    // Check photofinish & race completion
    const curPlayer = skaters[playerIdx];
    if (phase === 'running' && curPlayer.finishTimeSec === null) {
      const rem = curPlayer.targetDistanceM - curPlayer.distanceM;
      if (rem <= 15) {
        const closeRival = skaters.some(
          (s) =>
            !s.isPlayer &&
            !s.isGhost &&
            s.disqualReason === null &&
            (state.distanceId !== 'team_pursuit' ||
              s.teamId !== curPlayer.teamId) &&
            (s.finishTimeSec === null ||
              Math.abs(exactClockSec - s.finishTimeSec) <= 1.0) &&
            Math.abs(s.distanceM - curPlayer.distanceM) <= 8
        );
        if (closeRival && !photofinishEmitted) {
          photofinishEmitted = true;
          phase = 'photofinish';
          events.push({
            type: 'photofinish',
            skaterId: curPlayer.id,
            timeSec: roundToCentisecond(exactClockSec),
          });
        }
      }
    }

    // Race completion condition
    if (state.distanceId === 'team_pursuit') {
      const playerTeam = skaters.filter((s) => s.teamId === 'player');
      const allPlayerTeamFinished = playerTeam.every(
        (s) => s.finishTimeSec !== null
      );
      if (allPlayerTeamFinished) {
        // Extrapolate any trailing opponent team members cleanly
        for (const s of skaters) {
          if (s.finishTimeSec === null && !s.isGhost) {
            const rem = Math.max(0, s.targetDistanceM - s.distanceM);
            s.finishTimeSec = roundToCentisecond(
              exactClockSec +
                rem / Math.max(4, s.speedMs) +
                runtime[s.id].penaltyTimeSec
            );
            s.distanceM = s.targetDistanceM;
            s.sAlongOval =
              s.teamId === 'opponent' ? state.geometry.lapLengthM * 0.5 : 0;
            while (s.splitsSec.length < s.totalLaps) {
              s.splitsSec.push(s.finishTimeSec);
            }
          }
        }
        phase = 'finished';
        break;
      }
    } else if (curPlayer.finishTimeSec !== null) {
      for (const s of skaters) {
        if (s.finishTimeSec === null && !s.isGhost && s.disqualReason === null) {
          const rem = Math.max(0, s.targetDistanceM - s.distanceM);
          s.finishTimeSec = roundToCentisecond(
            exactClockSec +
              rem / Math.max(4, s.speedMs) +
              runtime[s.id].penaltyTimeSec
          );
          s.distanceM = s.targetDistanceM;
          s.sAlongOval = 0;
          while (s.splitsSec.length < s.totalLaps) {
            s.splitsSec.push(s.finishTimeSec);
          }
        }
      }
      phase = 'finished';
      break;
    }

    void LACTATE_MAX_PCT;
  }

  const nextPlayer = skaters[playerIdx];
  const nextPlayerRt = runtime[nextPlayer.id];
  const finalCompression =
    phase === 'finished' || phase === 'dq'
      ? { timeScale: 1, tacticalReason: 'normal' as const }
      : computeTacticalCompression(
          { ...state, phase },
          nextPlayer,
          nextPlayerRt,
          input
        );

  const coachSplitDeltaSec = getEffectiveCoachSplitDelta(
    state.activeCoachId,
    state.assistantCoachId,
    nextPlayer,
    skaters,
    meta.ghostRun,
    playerModifiers
  );

  return {
    ...state,
    phase,
    raceClockSec: roundToCentisecond(exactClockSec),
    timeScale: finalCompression.timeScale,
    tacticalReason: finalCompression.tacticalReason,
    rhythmCursor,
    mustSwapThisStraight: nextPlayerRt.mustSwapPass,
    crossoverCompletedForLap: nextPlayerRt.completedPassIndex,
    coachSplitDeltaSec,
    skaters,
    events,
    lastReactionSec,
    _internal: {
      ...meta,
      rngState,
      exactClockSec,
      skaterRuntime: runtime,
      rhythmPhase,
      bellLapEmitted,
      photofinishEmitted,
      sprintRankCounterByLap,
      finishRankCounter,
    },
  } as InternalRaceSimulationState;
}
