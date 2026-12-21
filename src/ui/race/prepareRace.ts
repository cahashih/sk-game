import { DISTANCES_CONFIG } from '../../config/distances';
import {
  VENUE_VIEWS,
  resolvePlayerSkin,
  resolveRacePanorama,
  resolveRaceWeather,
  resolveRivalSkin,
  type RaceWeather,
} from '../../config/raceArt';
import { FIELD } from '../../config/raceRules';
import { getStadiumById, HOME_RINK, STADIUMS_CONFIG } from '../../config/stadiums';
import { createGhostBuffer, type GhostBuffer } from '../../engine/ghostRecorder';
import { createRaceSimulation } from '../../engine/raceSimulation';
import { buildPlayerSkaterProfile } from '../../meta/careerLogic';
import { warmModels } from '../../render/raceModels';
import { preloadRaceArt } from '../../render/raceAssets';
import { getEquipmentById } from '../../config/equipment';
import { resolveEquipmentLook, type EquipmentLook } from '../../config/equipmentLook';
import { avatarForSkin } from '../art';
import { panoramaPath, RACE_PROP_SOURCES } from '../../render/trackPaint';
import { useGameStore } from '../../store/gameStore';
import type {
  CareerState,
  DistanceId,
  RaceInitParams,
  RacePanoramaId,
  RaceSimulationState,
  SkaterCategory,
  SkaterProfile,
  SkaterSkinId,
  StadiumConfig,
} from '../../types/domain';
import { cameraForDistance } from './cameraOptions';

function buildOpponentProfile(stadiumId: string): SkaterProfile {
  const career = useGameStore.getState().career;
  const statsVals = Object.values(career.stats);
  const avgStat = statsVals.reduce((a, b) => a + b, 0) / Math.max(1, statsVals.length);
  // The new home rink has the same entry difficulty as the training yard.
  const stadiumTier =
    stadiumId === HOME_RINK.id
      ? 1
      : Math.max(1, STADIUMS_CONFIG.findIndex((s) => s.id === stadiumId) + 1);
  const rivalLevel = Math.max(
    1,
    Math.min(
      FIELD.maxLevel,
      Math.round(avgStat * FIELD.statWeight + stadiumTier * FIELD.tierWeight)
    )
  );
  const stadium = getStadiumById(stadiumId);

  const rivalGear = rivalLevel <= FIELD.gearLevel ? 0 : FIELD.gearBonus;
  return {
    id: 'opponent',
    name: 'Rival',
    category: career.category,
    stats: {
      explosiveStart: rivalLevel,
      pushPower: rivalLevel,
      curveTech: rivalLevel,
      lactateThreshold: rivalLevel,
      aerodynamics: rivalLevel,
      composure: rivalLevel,
    },
    form: FIELD.form,
    fatigue: FIELD.fatigue,
    bladeSharpnessPct: FIELD.sharpness,
    bladeBend: stadium.iceHardness,
    gearMultipliers: {
      glideBonus: rivalGear,
      curveGripBonus: rivalGear,
      aeroBonus: rivalGear,
      pushBonus: rivalGear,
    },
  };
}

/** Everything the renderer needs to know about the look of one race. */
export interface RaceArtPlan {
  stadiumId: string;
  weather: RaceWeather;
  panorama: RacePanoramaId;
  playerSkin: SkaterSkinId;
  bootTier: number;
  equipment: EquipmentLook;
  fixedBlade: boolean;
  followBody: boolean;
  rivalSkins: Readonly<Record<string, SkaterSkinId>>;
  suitColorHex: string | undefined;
}

function buildRaceArtPlan(
  career: CareerState,
  params: RaceInitParams,
  sim: RaceSimulationState
): RaceArtPlan {
  const weather = resolveRaceWeather(params.stadium, params.seed);
  const equipment = resolveEquipmentLook(career.equippedGear);
  const rivalSkins: Record<string, SkaterSkinId> = {};
  let rivalCounter = 0;
  for (const skater of sim.skaters) {
    if (skater.isGhost || skater.isPlayer || skater.teamId === 'player') continue;
    const packIndex = rivalCounter++;
    rivalSkins[skater.id] = resolveRivalSkin(packIndex, {
      category: params.category,
      stadium: params.stadium,
      distanceId: params.distanceId,
    });
  }
  return {
    weather,
    stadiumId: params.stadium.id,
    panorama: resolveRacePanorama(params.stadium, params.distanceId, weather),
    bootTier: getEquipmentById(career.equippedGear.boots)?.tier ?? 0,
    equipment,
    followBody: career.followBody === true,
    fixedBlade:
      career.equippedGear.blades === 'blades_t1_steel' && career.starterHeelLocked === true,
    playerSkin: resolvePlayerSkin(params.category, career.equippedGear.suit),
    rivalSkins,
    suitColorHex: equipment.suit?.suit ?? params.playerProfile.suitColorHex,
  };
}

export function preloadRaceArtPlan(
  plan: Pick<RaceArtPlan, 'panorama' | 'playerSkin' | 'rivalSkins'> & { stadiumId?: string }
): Promise<void> {
  const sources = [
    ...(VENUE_VIEWS[plan.stadiumId ?? ''] ?? [panoramaPath(plan.panorama)]),
    ...RACE_PROP_SOURCES,
  ];
  for (const skin of new Set([plan.playerSkin, ...Object.values(plan.rivalSkins)])) {
    sources.push(avatarForSkin(skin));
  }
  return preloadRaceArt(sources);
}

export function warmRaceSelection(
  stadium: StadiumConfig,
  distanceId: DistanceId,
  category: SkaterCategory,
  suit: string
) {
  const count = DISTANCES_CONFIG[distanceId].packSize;
  const kits = Array.from(
    { length: distanceId === 'team_pursuit' ? count / 2 : count - 1 },
    (_, i) => resolveRivalSkin(i, { category, stadium, distanceId })
  );
  const plan = {
    stadiumId: stadium.id,
    panorama: resolveRacePanorama(stadium, distanceId),
    playerSkin: resolvePlayerSkin(category, suit),
    rivalSkins: Object.fromEntries(kits.entries()),
  };
  void warmModels();
  void preloadRaceArtPlan(plan);
}
export function drawRandomRaceAssignment(
  distanceId: DistanceId,
  rand: () => number = Math.random
): Pick<RaceInitParams, 'playerStartLane' | 'playerPackSlot' | 'playerStartStraight'> {
  if (distanceId === 'mass_start') {
    const packSize = DISTANCES_CONFIG.mass_start.packSize;
    return { playerPackSlot: Math.min(packSize - 1, Math.max(0, Math.floor(rand() * packSize))) };
  }
  if (distanceId === 'team_pursuit') {
    return { playerStartStraight: rand() < 0.5 ? 'finish' : 'back' };
  }
  return { playerStartLane: rand() < 0.5 ? 'inner' : 'outer' };
}

export function createInitialSimFromStore(
  seedOffset = 0,
  overrides: Partial<RaceInitParams> = {}
): {
  sim: RaceSimulationState;
  ghostBuffer: GhostBuffer;
  art: RaceArtPlan;
} {
  const store = useGameStore.getState();
  const career = store.career;
  const session = store.activeRaceSession;
  const isEventSession = session?.kind === 'event_official' || session?.kind === 'event_warmup';
  const distanceId = overrides.distanceId ?? (isEventSession && session.distanceId ? session.distanceId : career.selectedDistanceId);
  const stadium =
    overrides.stadium ??
    getStadiumById(isEventSession && session.stadiumId ? session.stadiumId : career.selectedStadiumId);
  const trackLengthOverrideM =
    overrides.trackLengthOverrideM ??
    (isEventSession && session.lapLengthM ? session.lapLengthM : career.selectedTrackLengthM);
  const playerProfile = overrides.playerProfile ?? buildPlayerSkaterProfile(career, stadium);
  const opponentProfile = overrides.opponentProfile ?? buildOpponentProfile(stadium.id);
  const drawn = drawRandomRaceAssignment(distanceId);
  const sessionGhost = isEventSession ? (session.opponentGhost ?? null) : store.activeGhost;
  const effectiveGhost = overrides.ghostRun !== undefined ? overrides.ghostRun : sessionGhost;
  const effectiveLane =
    overrides.playerStartLane ??
    (isEventSession && session.startLane ? session.startLane : drawn.playerStartLane);
  const effectivePackSlot =
    overrides.playerPackSlot !== undefined
      ? overrides.playerPackSlot
      : isEventSession && session.packSlot !== null && session.packSlot !== undefined
        ? session.packSlot
        : drawn.playerPackSlot;
  const effectiveStraight =
    overrides.playerStartStraight ??
    (isEventSession && session.startStraight ? session.startStraight : drawn.playerStartStraight);
  const omitBotOpponent =
    overrides.omitBotOpponent !== undefined
      ? overrides.omitBotOpponent
      : Boolean(isEventSession && effectiveGhost);

  const params: RaceInitParams = {
    distanceId,
    stadium,
    trackLengthOverrideM,
    playerProfile,
    opponentProfile,
    ghostRun: effectiveGhost,
    category: overrides.category ?? career.category,
    cameraPref: overrides.cameraPref ?? cameraForDistance(distanceId, career.cameraPref),
    coachId: overrides.coachId ?? career.activeCoachId,
    assistantCoachId:
      overrides.assistantCoachId !== undefined
        ? overrides.assistantCoachId
        : career.secondCoachSlotUnlocked
          ? career.assistantCoachId
          : null,
    playerStartLane: effectiveLane,
    playerPackSlot: effectivePackSlot,
    playerStartStraight: effectiveStraight,
    omitBotOpponent,
    remoteHumanSlots: overrides.remoteHumanSlots,
    seed: overrides.seed ?? ((Date.now() + seedOffset) >>> 0),
  };

  const sim = createRaceSimulation(params);
  return {
    sim,
    ghostBuffer: createGhostBuffer({
      playerName: career.playerName,
      stadiumId: stadium.id,
      distanceId,
      lapLengthM: trackLengthOverrideM,
    }),
    art: buildRaceArtPlan(career, params, sim),
  };
}
