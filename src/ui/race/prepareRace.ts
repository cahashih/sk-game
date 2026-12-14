import { DISTANCES_CONFIG } from '../../config/distances';
import {
  MAX_WIND_GUST_FACTOR,
  resolvePlayerSkin,
  resolveRacePanorama,
  resolveRaceWeather,
  resolveRivalSkin,
  SNOWSTORM_WIND_MPS,
  type RaceWeather,
} from '../../config/raceArt';
import { FIELD } from '../../config/raceRules';
import { getStadiumById, STADIUMS_CONFIG } from '../../config/stadiums';
import { createGhostBuffer, type GhostBuffer } from '../../engine/ghostRecorder';
import { createRaceSimulation } from '../../engine/raceSimulation';
import { buildPlayerSkaterProfile } from '../../meta/careerLogic';
import { preloadRaceArt } from '../../render/raceAssets';
import { skaterSheetPath } from '../../render/SkaterPainter';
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

function buildOpponentProfile(stadiumId: string): SkaterProfile {
  const career = useGameStore.getState().career;
  const statsVals = Object.values(career.stats);
  const avgStat = statsVals.reduce((a, b) => a + b, 0) / Math.max(1, statsVals.length);
  const stadiumTier = Math.max(1, STADIUMS_CONFIG.findIndex((s) => s.id === stadiumId) + 1);
  const rivalLevel = Math.max(
    1,
    Math.min(FIELD.maxLevel, Math.round(avgStat * FIELD.statWeight + stadiumTier * FIELD.tierWeight))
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
  weather: RaceWeather;
  panorama: RacePanoramaId;
  playerSkin: SkaterSkinId;
  rivalSkins: Readonly<Record<string, SkaterSkinId>>;
  suitColorHex: string | undefined;
}

function buildRaceArtPlan(
  career: CareerState,
  params: RaceInitParams,
  sim: RaceSimulationState
): RaceArtPlan {
  const weather = resolveRaceWeather(params.stadium, params.seed);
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
    panorama: resolveRacePanorama(params.stadium, params.distanceId, weather),
    playerSkin: resolvePlayerSkin(params.category, career.equippedGear.suit),
    rivalSkins,
    suitColorHex: params.playerProfile.suitColorHex,
  };
}

export function preloadRaceArtPlan(
  plan: Pick<RaceArtPlan, 'panorama' | 'playerSkin' | 'rivalSkins'>
): Promise<void> {
  const sources: string[] = [panoramaPath(plan.panorama), ...RACE_PROP_SOURCES];
  for (const skin of new Set([plan.playerSkin, ...Object.values(plan.rivalSkins)])) {
    sources.push(
      skaterSheetPath(skin, 'side'),
      skaterSheetPath(skin, 'chase'),
      skaterSheetPath(skin, 'front')
    );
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
  const kits = Array.from({ length: distanceId === 'team_pursuit' ? count / 2 : count - 1 }, (_, i) =>
    resolveRivalSkin(i, { category, stadium, distanceId })
  );
  const plan = {
    panorama: resolveRacePanorama(stadium, distanceId),
    playerSkin: resolvePlayerSkin(category, suit),
    rivalSkins: Object.fromEntries(kits.entries()),
  };
  void preloadRaceArtPlan(plan);
  if (!stadium.indoor && stadium.baseWindMs * MAX_WIND_GUST_FACTOR >= SNOWSTORM_WIND_MPS) {
    void preloadRaceArt([panoramaPath('snowstorm')]);
  }
}
export function createInitialSimFromStore(seedOffset = 0): {
  sim: RaceSimulationState;
  ghostBuffer: GhostBuffer;
  art: RaceArtPlan;
} {
  const store = useGameStore.getState();
  const career = store.career;
  const stadium = getStadiumById(career.selectedStadiumId);
  const playerProfile = buildPlayerSkaterProfile(career, stadium);
  const opponentProfile = buildOpponentProfile(stadium.id);

  const params: RaceInitParams = {
    distanceId: career.selectedDistanceId,
    stadium,
    trackLengthOverrideM: career.selectedTrackLengthM,
    playerProfile,
    opponentProfile,
    ghostRun: store.activeGhost,
    category: career.category,
    cameraPref: career.cameraPref,
    coachId: career.activeCoachId,
    assistantCoachId: career.secondCoachSlotUnlocked ? career.assistantCoachId : null,
    seed: (Date.now() + seedOffset) >>> 0,
  };

  const sim = createRaceSimulation(params);
  return {
    sim,
    ghostBuffer: createGhostBuffer({
      playerName: career.playerName,
      stadiumId: stadium.id,
      distanceId: career.selectedDistanceId,
      lapLengthM: career.selectedTrackLengthM,
    }),
    art: buildRaceArtPlan(career, params, sim),
  };
}
