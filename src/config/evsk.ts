import type { DistanceId, EvskRankId, EvskRankMeta, SkaterCategory, StadiumConfig } from '../types/domain';

export const EVSK_ORDER: readonly EvskRankId[] = [
  'none',
  '3_jun',
  '2_jun',
  '1_jun',
  '3_adult',
  '2_adult',
  '1_adult',
  'kms',
  'ms',
  'msmk',
  'wr',
];

export const EVSK_NORMS_TIERS: readonly Exclude<EvskRankId, 'none'>[] = [
  '3_jun',
  '2_jun',
  '1_jun',
  '3_adult',
  '2_adult',
  '1_adult',
  'kms',
  'ms',
  'msmk',
  'wr',
];

export const EVSK_RANKS: Record<EvskRankId, EvskRankMeta> = {
  none: {
    id: 'none',
    order: 0,
    shortKey: 'evsk.none_short',
    nameKey: 'evsk.none_name',
    coinBonus: 0,
    ratingBonus: 0,
    requiresElectronicTiming: false,
  },
  '3_jun': {
    id: '3_jun',
    order: 1,
    shortKey: 'evsk.3_jun_short',
    nameKey: 'evsk.3_jun_name',
    coinBonus: 50,
    ratingBonus: 20,
    requiresElectronicTiming: false,
  },
  '2_jun': {
    id: '2_jun',
    order: 2,
    shortKey: 'evsk.2_jun_short',
    nameKey: 'evsk.2_jun_name',
    coinBonus: 80,
    ratingBonus: 35,
    requiresElectronicTiming: false,
  },
  '1_jun': {
    id: '1_jun',
    order: 3,
    shortKey: 'evsk.1_jun_short',
    nameKey: 'evsk.1_jun_name',
    coinBonus: 120,
    ratingBonus: 55,
    requiresElectronicTiming: false,
  },
  '3_adult': {
    id: '3_adult',
    order: 4,
    shortKey: 'evsk.3_adult_short',
    nameKey: 'evsk.3_adult_name',
    coinBonus: 180,
    ratingBonus: 80,
    requiresElectronicTiming: false,
  },
  '2_adult': {
    id: '2_adult',
    order: 5,
    shortKey: 'evsk.2_adult_short',
    nameKey: 'evsk.2_adult_name',
    coinBonus: 260,
    ratingBonus: 120,
    requiresElectronicTiming: false,
  },
  '1_adult': {
    id: '1_adult',
    order: 6,
    shortKey: 'evsk.1_adult_short',
    nameKey: 'evsk.1_adult_name',
    coinBonus: 380,
    ratingBonus: 180,
    requiresElectronicTiming: true,
  },
  kms: {
    id: 'kms',
    order: 7,
    shortKey: 'evsk.kms_short',
    nameKey: 'evsk.kms_name',
    coinBonus: 550,
    ratingBonus: 260,
    requiresElectronicTiming: true,
  },
  ms: {
    id: 'ms',
    order: 8,
    shortKey: 'evsk.ms_short',
    nameKey: 'evsk.ms_name',
    coinBonus: 850,
    ratingBonus: 400,
    requiresElectronicTiming: true,
  },
  msmk: {
    id: 'msmk',
    order: 9,
    shortKey: 'evsk.msmk_short',
    nameKey: 'evsk.msmk_name',
    coinBonus: 1400,
    ratingBonus: 650,
    requiresElectronicTiming: true,
  },
  wr: {
    id: 'wr',
    order: 10,
    shortKey: 'evsk.wr_short',
    nameKey: 'evsk.wr_name',
    coinBonus: 2500,
    ratingBonus: 1200,
    requiresElectronicTiming: true,
  },
};

export type EvskNormDistance = Extract<
  DistanceId,
  '500m' | '1000m' | '1500m' | '3000m' | '5000m' | '10000m'
>;

export const EVSK_NORMS_SEC: Record<
  EvskNormDistance,
  Partial<Record<SkaterCategory, readonly number[]>>
> = {
  '500m': {
    men: [56.0, 51.0, 47.0, 44.5, 42.3, 40.6, 39.2, 37.5, 35.1, 33.61],
    women: [60.0, 55.0, 51.0, 48.5, 46.8, 45.2, 43.8, 39.5, 37.75, 36.09],
  },
  '1000m': {
    men: [116.0, 106.0, 97.0, 90.0, 85.0, 81.5, 78.5, 74.0, 70.5, 65.37],
    women: [126.0, 116.0, 107.0, 100.0, 95.0, 91.0, 87.8, 79.5, 74.61, 71.61],
  },
  '1500m': {
    men: [178.0, 164.0, 151.0, 141.0, 133.0, 126.5, 121.0, 114.0, 108.5, 100.17],
    women: [194.0, 179.0, 166.0, 155.0, 146.5, 140.0, 134.6, 123.7, 114.63, 109.83],
  },
  '3000m': {
    men: [375.0, 348.0, 324.0, 304.0, 288.0, 274.0, 262.0, 248.0, 234.0, 212.52],
    women: [410.0, 382.0, 356.0, 334.0, 316.0, 301.0, 286.0, 268.0, 248.5, 232.02],
  },
  '5000m': {
    men: [645.0, 600.0, 560.0, 525.0, 495.0, 468.0, 445.0, 415.0, 388.0, 361.56],
    women: [710.0, 660.0, 615.0, 575.0, 545.0, 518.0, 490.8, 448.9, 418.77, 399.02],
  },
  '10000m': {
    men: [1340.0, 1245.0, 1160.0, 1090.0, 1025.0, 970.0, 920.0, 865.0, 805.0, 750.74],
  },
};

export function compareEvskRanks(a: EvskRankId, b: EvskRankId): number {
  return EVSK_RANKS[a].order - EVSK_RANKS[b].order;
}

export function minEvskRank(a: EvskRankId, b: EvskRankId): EvskRankId {
  return compareEvskRanks(a, b) <= 0 ? a : b;
}

export function getStadiumEffectiveMaxRank(stadium: StadiumConfig): EvskRankId {
  return stadium.hasElectronicTiming
    ? stadium.maxEvskRank
    : minEvskRank(stadium.maxEvskRank, '2_adult');
}
