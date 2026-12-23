import { HOME_RINK } from './stadiums';
import type { AthleteStatKey, CareerState } from '../types/domain';

export const STAT_MIN_LEVEL = 1;
export const STAT_MAX_LEVEL = 25;

export interface AthleteStatMeta {
  id: AthleteStatKey;
  nameKey: string;
  descKey: string;
  icon: string;
  maxLevel: number;
  baseCoinCost: number;
  costGrowthFactor: number;
  xpPerLevelBase: number;
  effectPerLevel: number;
}

export const ATHLETE_STATS_CONFIG: readonly AthleteStatMeta[] = [
  {
    id: 'explosiveStart',
    nameKey: 'stats.explosiveStart',
    descKey: 'stats.explosiveStart_desc',
    icon: 'zap',
    maxLevel: STAT_MAX_LEVEL,
    baseCoinCost: 45,
    costGrowthFactor: 1.24,
    xpPerLevelBase: 100,
    effectPerLevel: 0.018,
  },
  {
    id: 'pushPower',
    nameKey: 'stats.pushPower',
    descKey: 'stats.pushPower_desc',
    icon: 'flame',
    maxLevel: STAT_MAX_LEVEL,
    baseCoinCost: 45,
    costGrowthFactor: 1.24,
    xpPerLevelBase: 100,
    effectPerLevel: 0.018,
  },
  {
    id: 'curveTech',
    nameKey: 'stats.curveTech',
    descKey: 'stats.curveTech_desc',
    icon: 'corner-down-right',
    maxLevel: STAT_MAX_LEVEL,
    baseCoinCost: 45,
    costGrowthFactor: 1.24,
    xpPerLevelBase: 100,
    effectPerLevel: 0.018,
  },
  {
    id: 'lactateThreshold',
    nameKey: 'stats.lactateThreshold',
    descKey: 'stats.lactateThreshold_desc',
    icon: 'heart-pulse',
    maxLevel: STAT_MAX_LEVEL,
    baseCoinCost: 45,
    costGrowthFactor: 1.24,
    xpPerLevelBase: 100,
    effectPerLevel: 0.018,
  },
  {
    id: 'aerodynamics',
    nameKey: 'stats.aerodynamics',
    descKey: 'stats.aerodynamics_desc',
    icon: 'wind',
    maxLevel: STAT_MAX_LEVEL,
    baseCoinCost: 45,
    costGrowthFactor: 1.24,
    xpPerLevelBase: 100,
    effectPerLevel: 0.018,
  },
  {
    id: 'composure',
    nameKey: 'stats.composure',
    descKey: 'stats.composure_desc',
    icon: 'shield',
    maxLevel: STAT_MAX_LEVEL,
    baseCoinCost: 45,
    costGrowthFactor: 1.24,
    xpPerLevelBase: 100,
    effectPerLevel: 0.018,
  },
];

export function getStatUpgradeCost(level: number, discountRatio = 0): number {
  const safeLevel = Math.max(STAT_MIN_LEVEL, Math.min(STAT_MAX_LEVEL, Math.floor(level)));
  const clampedDiscount = Math.max(0, Math.min(0.5, discountRatio));
  return Math.round(45 * Math.pow(1.24, safeLevel - 1) * (1 - clampedDiscount));
}

export function getStatXpThreshold(level: number): number {
  const safeLevel = Math.max(STAT_MIN_LEVEL, Math.floor(level));
  return Math.round(100 * Math.pow(1.18, safeLevel - 1));
}

export const INITIAL_ATHLETE_STATS: Record<AthleteStatKey, number> = {
  explosiveStart: 1,
  pushPower: 1,
  curveTech: 1,
  lactateThreshold: 1,
  aerodynamics: 1,
  composure: 1,
};

export const INITIAL_STAT_XP: Record<AthleteStatKey, number> = {
  explosiveStart: 0,
  pushPower: 0,
  curveTech: 0,
  lactateThreshold: 0,
  aerodynamics: 0,
  composure: 0,
};

/** Keeps the player's coin balance topped up to a JSON-safe sentinel value. */
export const INFINITE_COINS = false;
export const INFINITE_COINS_AMOUNT = 999_999_999;

export function createInitialCareerState(): CareerState {
  return {
    version: 1,
    playerName: 'Skater',
    category: 'men',
    lang: 'ru',
    soundMuted: false,
    cameraPref: 'tv_oval',
    followBody: false,
    coins: 300,
    ratingPoints: 0,
    day: 1,
    currentRank: 'none',
    stats: { ...INITIAL_ATHLETE_STATS },
    statXp: { ...INITIAL_STAT_XP },
    form: 0,
    fatigue: 0,
    selectedStadiumId: 'yard_sshor',
    selectedDistanceId: '500m',
    selectedTrackLengthM: 333,
    unlockedStadiumIds: ['yard_sshor'],
    activeCoachId: 'veteran_mentor',
    assistantCoachId: null,
    coachContractRacesLeft: 12,
    secondCoachSlotUnlocked: false,
    noAdsOwned: false,
    ownedGearIds: ['blades_t1_steel', 'boots_t1_club', 'suit_t1_basic', 'visor_t1_clear'],
    equippedGear: {
      blades: 'blades_t1_steel',
      boots: 'boots_t1_club',
      suit: 'suit_t1_basic',
      visor: 'visor_t1_clear',
    },
    starterHeelLocked: false,
    bladeSharpnessPct: 100,
    bladeBend: 'soft',
    emergencySharpenCharges: 0,
    personalBests: {},
    stadiumRecords: {},
    savedGhosts: {},
    earnedEvskBadges: [],
  };
}

/** New profiles start on a full-length oval. Preserve the legacy save template. */
export function createHomeCareer(): CareerState {
  const base = createInitialCareerState();
  return {
    ...base,
    coins: INFINITE_COINS ? INFINITE_COINS_AMOUNT : base.coins,
    selectedStadiumId: HOME_RINK.id,
    selectedTrackLengthM: HOME_RINK.lapLengthM,
    bladeBend: HOME_RINK.iceHardness,
    unlockedStadiumIds: [HOME_RINK.id, ...base.unlockedStadiumIds],
  };
}
