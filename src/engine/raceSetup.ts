import { FACES, faceIndex } from '../config/appearance';
import { DISTANCES_CONFIG } from '../config/distances';
import { FIELD } from '../config/raceRules';
import type {
  LaneId,
  RaceInitParams,
  RaceSimulationState,
  RaceSkaterState,
  SkaterProfile,
  TrackGeometry,
} from '../types/domain';
import {
  computeHoldDurationSec,
  createSeededRng,
  getArmbandForStartLane,
  isCrossoverRequiredOnPass,
  stepSeededRng,
} from './isuRules';
import {
  clamp,
  computeEffectiveModifiers,
  computeRhythmWindowHalfWidths,
  PASSIVE_RHYTHM_MULT,
} from './physics';
import { oppositeLane, type InternalRaceSimulationState, type SkaterRuntimeMeta } from './raceRuntime';
import {
  computeDistanceRaceLayout,
  computeTrackGeometry,
  getLaneLateralOffsetM,
  InitialZoneCrossoverOverride,
  isInCrossoverZone,
  normalizeS,
} from './trackGeometry';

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

export function createInitialSkaterRuntime(
  geometry: TrackGeometry,
  distanceId: RaceInitParams['distanceId'],
  startS: number,
  canonicalTotalS: number,
  startLane: LaneId,
  initialZoneOverride?: InitialZoneCrossoverOverride,
  finishLineS = 0
): SkaterRuntimeMeta {
  const inZone = isInCrossoverZone(geometry, startS);
  const computedPass1Ratio = inZone
    ? (geometry.crossoverZone.endS - normalizeS(startS, geometry.lapLengthM)) / geometry.straightLengthM
    : null;
  const crossoverPasses = initialZoneOverride ? initialZoneOverride.crossoverPasses : inZone ? 1 : 0;
  const pass1RemainingRatio = crossoverPasses === 0 ? null : computedPass1Ratio;
  const mustSwapPass = initialZoneOverride
    ? initialZoneOverride.mustSwapPass
    : inZone && isCrossoverRequiredOnPass(distanceId, 1, pass1RemainingRatio);

  return {
    startS,
    finishLineS,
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
    launchTaps: 0,
    turnLocked: false,
    missedTurn: false,
    fallRemaining: 0,
    aiTripCount: 0,
    boosting: false,
    boostHeat: 0,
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

export function createRaceSimulation(params: RaceInitParams): RaceSimulationState {
  const lapLengthM = params.trackLengthOverrideM ?? params.stadium.lapLengthM;
  const geometry = computeTrackGeometry(lapLengthM);
  const layout = computeDistanceRaceLayout(geometry, params.distanceId, params.category);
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

  let startDraw: RaceSimulationState['startDraw'];
  let hasLiveHumanPeer = false;

  if (params.distanceId === 'mass_start') {
    const packSize = distCfg.packSize;
    const playerPackSlot = clamp(Math.floor(params.playerPackSlot ?? 0), 0, packSize - 1);
    startDraw = { kind: 'mass_start', packSlot: playerPackSlot, packSize };
    for (let i = 0; i < packSize; i += 1) {
      const isPlayer = i === playerPackSlot;
      const id = isPlayer ? 'player' : `rival_${i === 0 ? playerPackSlot : i}`;
      const remoteSlot = !isPlayer ? params.remoteHumanSlots?.[id] : undefined;
      if (remoteSlot) hasLiveHumanPeer = true;
      const profile = isPlayer
        ? params.playerProfile
        : makeVariantProfile(
            params.opponentProfile,
            id,
            remoteSlot?.name ?? `${params.opponentProfile.name} #${i + 1}`,
            FIELD.packStrength + (i % 4) * FIELD.packSpread
          );
      if (remoteSlot?.suitColorHex) profile.suitColorHex = remoteSlot.suitColorHex;
      const lat = Math.min(geometry.laneWidthM - FIELD.edge, i * FIELD.packSpacing);
      skaterProfiles[id] = profile;
      skaterRuntime[id] = createInitialSkaterRuntime(
        geometry,
        params.distanceId,
        0,
        layout.targetDistanceM,
        'inner',
        undefined,
        0
      );
      skaterRuntime[id].targetLaneBaseM = lat;
      const skState = createSkaterState(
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
      );
      skState.packSlot = i;
      if (isPlayer) {
        skState.isHuman = true;
      } else if (remoteSlot) {
        skState.isHuman = true;
        skState.isRemoteHuman = true;
        skState.remotePlayerId = remoteSlot.playerId;
      }
      skaters.push(skState);
    }
    if (params.ghostRun) {
      skaterRuntime.ghost = createInitialSkaterRuntime(
        geometry,
        params.distanceId,
        0,
        layout.targetDistanceM,
        'outer',
        undefined,
        0
      );
      skaters.push(
        createSkaterState(
          'ghost',
          params.ghostRun.playerName,
          false,
          true,
          undefined,
          'outer',
          0,
          layout.targetDistanceM,
          layout.totalLaps,
          getLaneLateralOffsetM(geometry, 'outer'),
          geometry.lapLengthM
        )
      );
    }
  } else if (params.distanceId === 'team_pursuit') {
    const perTeam = distCfg.skatersPerTeam;
    const playerStraight = params.playerStartStraight ?? 'finish';
    const playerBaseS = playerStraight === 'finish' ? 0 : geometry.lapLengthM / 2;
    const oppBaseS = playerStraight === 'finish' ? geometry.lapLengthM / 2 : 0;
    startDraw = { kind: 'team_pursuit', straight: playerStraight };

    for (let i = 0; i < perTeam; i += 1) {
      const isPlayer = i === 0;
      const id = isPlayer ? 'player' : `player_${i + 1}`;
      const profile = isPlayer
        ? params.playerProfile
        : makeVariantProfile(
            params.playerProfile,
            id,
            `${params.playerProfile.name} #${i + 1}`,
            FIELD.teamStrength - i * FIELD.teamSpread
          );
      const startOffsetM = i * FIELD.teamSpacing;
      const startS = normalizeS(playerBaseS - startOffsetM, geometry.lapLengthM);
      const totalCanS = layout.targetDistanceM + startOffsetM;
      skaterProfiles[id] = profile;
      skaterRuntime[id] = createInitialSkaterRuntime(
        geometry,
        params.distanceId,
        startS,
        totalCanS,
        'inner',
        undefined,
        playerBaseS
      );
      const skState = createSkaterState(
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
      );
      if (isPlayer) skState.isHuman = true;
      skaters.push(skState);
    }
    for (let i = 0; i < perTeam; i += 1) {
      const id = `opponent_${i + 1}`;
      const remoteSlot = i === 0 ? params.remoteHumanSlots?.opponent_1 : undefined;
      if (remoteSlot) hasLiveHumanPeer = true;
      const profile = makeVariantProfile(
        params.opponentProfile,
        id,
        remoteSlot?.name ?? `${params.opponentProfile.name} #${i + 1}`,
        FIELD.teamStrength - i * FIELD.teamSpread
      );
      if (remoteSlot?.suitColorHex) profile.suitColorHex = remoteSlot.suitColorHex;
      const startOffsetM = i * FIELD.teamSpacing;
      const startS = normalizeS(oppBaseS - startOffsetM, geometry.lapLengthM);
      const totalCanS = layout.targetDistanceM + startOffsetM;
      skaterProfiles[id] = profile;
      skaterRuntime[id] = createInitialSkaterRuntime(
        geometry,
        params.distanceId,
        startS,
        totalCanS,
        'inner',
        undefined,
        oppBaseS
      );
      const skState = createSkaterState(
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
      );
      if (remoteSlot) {
        skState.isHuman = true;
        skState.isRemoteHuman = true;
        skState.remotePlayerId = remoteSlot.playerId;
      }
      skaters.push(skState);
    }
    if (params.ghostRun) {
      skaterRuntime.ghost = createInitialSkaterRuntime(
        geometry,
        params.distanceId,
        oppBaseS,
        layout.targetDistanceM,
        'inner',
        undefined,
        oppBaseS
      );
      skaters.push(
        createSkaterState(
          'ghost',
          params.ghostRun.playerName,
          false,
          true,
          'opponent',
          'inner',
          oppBaseS,
          layout.targetDistanceM,
          layout.totalLaps,
          0,
          geometry.lapLengthM
        )
      );
    }
  } else {
    const playerLane: LaneId = params.playerStartLane ?? 'inner';
    const oppLane: LaneId = oppositeLane(playerLane);
    startDraw = {
      kind: 'paired',
      lane: playerLane,
      armband: getArmbandForStartLane(playerLane),
    };

    const playerStartS = playerLane === 'inner' ? layout.innerStartS : layout.outerStartS;
    const playerCanonS =
      playerLane === 'inner' ? layout.innerCanonicalTotalS : layout.outerCanonicalTotalS;
    const playerInitialOverride =
      playerLane === 'inner' ? layout.innerInitialZoneOverride : layout.outerInitialZoneOverride;
    const playerTotalLaps = Math.max(1, Math.ceil((playerCanonS - 1e-6) / geometry.lapLengthM));

    const oppStartS = oppLane === 'inner' ? layout.innerStartS : layout.outerStartS;
    const oppCanonS = oppLane === 'inner' ? layout.innerCanonicalTotalS : layout.outerCanonicalTotalS;
    const oppInitialOverride =
      oppLane === 'inner' ? layout.innerInitialZoneOverride : layout.outerInitialZoneOverride;
    const oppTotalLaps = Math.max(1, Math.ceil((oppCanonS - 1e-6) / geometry.lapLengthM));

    skaterProfiles.player = params.playerProfile;
    skaterRuntime.player = createInitialSkaterRuntime(
      geometry,
      params.distanceId,
      playerStartS,
      playerCanonS,
      playerLane,
      playerInitialOverride,
      0
    );
    const playerState = createSkaterState(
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
    );
    playerState.isHuman = true;
    skaters.push(playerState);

    const omitBot = Boolean(params.omitBotOpponent && params.ghostRun && !params.remoteHumanSlots?.opponent);
    if (!omitBot) {
      const remoteOpp = params.remoteHumanSlots?.opponent;
      if (remoteOpp) hasLiveHumanPeer = true;
      const oppProfile = remoteOpp
        ? {
            ...params.opponentProfile,
            name: remoteOpp.name,
            faceId: remoteOpp.faceId,
            suitColorHex: remoteOpp.suitColorHex ?? params.opponentProfile.suitColorHex,
          }
        : params.opponentProfile;
      skaterProfiles.opponent = oppProfile;
      skaterRuntime.opponent = createInitialSkaterRuntime(
        geometry,
        params.distanceId,
        oppStartS,
        oppCanonS,
        oppLane,
        oppInitialOverride,
        0
      );
      const oppState = createSkaterState(
        'opponent',
        oppProfile.name,
        false,
        false,
        undefined,
        oppLane,
        oppStartS,
        layout.targetDistanceM,
        oppTotalLaps,
        getLaneLateralOffsetM(geometry, oppLane),
        geometry.lapLengthM
      );
      if (remoteOpp) {
        oppState.isHuman = true;
        oppState.isRemoteHuman = true;
        oppState.remotePlayerId = remoteOpp.playerId;
      }
      skaters.push(oppState);
    }

    if (params.ghostRun) {
      const ghostStartS = oppLane === 'inner' ? layout.innerStartS : layout.outerStartS;
      const ghostCanonS =
        oppLane === 'inner' ? layout.innerCanonicalTotalS : layout.outerCanonicalTotalS;
      const ghostTotalLaps = Math.max(1, Math.ceil((ghostCanonS - 1e-6) / geometry.lapLengthM));
      skaterRuntime.ghost = createInitialSkaterRuntime(
        geometry,
        params.distanceId,
        ghostStartS,
        ghostCanonS,
        oppLane,
        oppInitialOverride,
        0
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
    startDraw,
    hasLiveHumanPeer,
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

  // Stable identities are independent of race order and visible atlas slots.
  const selected = faceIndex(params.playerProfile.faceId);
  skaters.forEach((sk, index) => {
    if (sk.isRemoteHuman && params.remoteHumanSlots?.[sk.id]?.faceId !== undefined) {
      sk.faceId = faceIndex(params.remoteHumanSlots[sk.id].faceId);
      return;
    }
    const offset = 1 + ((seed + index - 1) % (FACES.length - 1));
    sk.faceId = sk.isGhost || sk.isPlayer ? selected : (selected + offset) % FACES.length;
  });
  return state;
}
