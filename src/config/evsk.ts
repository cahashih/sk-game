import type {
  DistanceId,
  EvskRankId,
  EvskRankMeta,
  EvskVenueClass,
  SkaterCategory,
  StadiumConfig,
} from '../types/domain';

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

export const EVSK_VENUE_CLASSES: readonly EvskVenueClass[] = [
  'outdoor_lowland',
  'outdoor_highland',
  'indoor_lowland',
  'indoor_highland',
];

export const EVSK_VENUE_CLASS_META: Record<
  EvskVenueClass,
  { id: EvskVenueClass; labelKey: string; shortKey: string; descKey: string }
> = {
  outdoor_lowland: {
    id: 'outdoor_lowland',
    labelKey: 'evsk.class_outdoor_lowland',
    shortKey: 'evsk.classShort_outdoor_lowland',
    descKey: 'evsk.classDesc_outdoor_lowland',
  },
  outdoor_highland: {
    id: 'outdoor_highland',
    labelKey: 'evsk.class_outdoor_highland',
    shortKey: 'evsk.classShort_outdoor_highland',
    descKey: 'evsk.classDesc_outdoor_highland',
  },
  indoor_lowland: {
    id: 'indoor_lowland',
    labelKey: 'evsk.class_indoor_lowland',
    shortKey: 'evsk.classShort_indoor_lowland',
    descKey: 'evsk.classDesc_indoor_lowland',
  },
  indoor_highland: {
    id: 'indoor_highland',
    labelKey: 'evsk.class_indoor_highland',
    shortKey: 'evsk.classShort_indoor_highland',
    descKey: 'evsk.classDesc_indoor_highland',
  },
};

export function getStadiumEvskClass(
  stadium: Pick<StadiumConfig, 'indoor' | 'altitudeM'>
): EvskVenueClass {
  if (stadium.indoor) {
    return stadium.altitudeM >= 1000 ? 'indoor_highland' : 'indoor_lowland';
  }
  return stadium.altitudeM >= 600 ? 'outdoor_highland' : 'outdoor_lowland';
}

export type EvskNormTable = Record<
  EvskNormDistance,
  Partial<Record<SkaterCategory, readonly number[]>>
>;

/**
 * 4-class EVSK normative tables calibrated to Minsport RF benchmarks:
 * outdoor lowland (<600 m), outdoor highland (>=600 m),
 * indoor lowland (<1000 m), indoor highland (>=1000 m).
 * Tiers order: [3_jun, 2_jun, 1_jun, 3_adult, 2_adult, 1_adult, kms, ms, msmk, wr].
 */
export const EVSK_NORMS_BY_CLASS: Record<EvskVenueClass, EvskNormTable> = {
  indoor_highland: {
    '500m': {
      men: [54.5, 49.5, 45.8, 43.3, 41.2, 39.6, 38.2, 36.6, 34.7, 33.61],
      women: [58.5, 53.5, 49.5, 47.0, 45.4, 43.8, 42.4, 38.5, 37.15, 36.09],
    },
    '1000m': {
      men: [113.0, 103.0, 94.5, 87.5, 82.8, 79.4, 76.4, 72.2, 68.8, 65.37],
      women: [123.0, 113.0, 104.5, 97.5, 92.5, 88.8, 85.5, 77.6, 73.2, 71.61],
    },
    '1500m': {
      men: [173.0, 159.5, 147.0, 137.0, 129.5, 123.2, 118.0, 111.0, 106.0, 100.17],
      women: [189.0, 174.5, 161.5, 151.0, 142.5, 136.2, 131.0, 120.5, 112.5, 109.83],
    },
    '3000m': {
      men: [365.0, 339.0, 315.5, 296.0, 280.5, 267.0, 255.0, 241.5, 228.0, 212.52],
      women: [399.0, 372.0, 346.5, 325.0, 307.5, 293.0, 278.5, 261.0, 242.5, 232.02],
    },
    '5000m': {
      men: [628.0, 584.0, 545.0, 511.0, 482.0, 456.0, 433.5, 404.0, 379.0, 361.56],
      women: [691.0, 642.0, 599.0, 560.0, 530.5, 504.5, 478.0, 437.5, 410.0, 399.02],
    },
    '10000m': {
      men: [1304.0, 1212.0, 1130.0, 1062.0, 998.0, 945.0, 896.0, 842.0, 790.0, 750.74],
    },
  },
  indoor_lowland: {
    '500m': {
      men: [56.0, 51.0, 47.0, 44.5, 42.3, 40.6, 39.2, 37.5, 35.4, 33.61],
      women: [60.0, 55.0, 51.0, 48.5, 46.8, 45.2, 43.8, 39.5, 37.75, 36.09],
    },
    '1000m': {
      men: [116.0, 106.0, 97.0, 90.0, 85.0, 81.5, 78.5, 74.0, 70.2, 65.37],
      women: [126.0, 116.0, 107.0, 100.0, 95.0, 91.0, 87.8, 79.5, 74.61, 71.61],
    },
    '1500m': {
      men: [178.0, 164.0, 151.0, 141.0, 133.0, 126.5, 121.0, 114.0, 108.2, 100.17],
      women: [194.0, 179.0, 166.0, 155.0, 146.5, 140.0, 134.6, 123.7, 114.63, 109.83],
    },
    '3000m': {
      men: [375.0, 348.0, 324.0, 304.0, 288.0, 274.0, 262.0, 248.0, 233.5, 212.52],
      women: [410.0, 382.0, 356.0, 334.0, 316.0, 301.0, 286.0, 268.0, 248.5, 232.02],
    },
    '5000m': {
      men: [645.0, 600.0, 560.0, 525.0, 495.0, 468.0, 445.0, 412.0, 386.5, 361.56],
      women: [710.0, 660.0, 615.0, 575.0, 545.0, 518.0, 490.8, 448.9, 418.77, 399.02],
    },
    '10000m': {
      men: [1340.0, 1245.0, 1160.0, 1090.0, 1025.0, 970.0, 920.0, 856.0, 804.0, 750.74],
    },
  },
  outdoor_highland: {
    '500m': {
      men: [57.2, 52.2, 48.2, 45.6, 43.4, 41.6, 40.2, 38.2, 35.7, 33.61],
      women: [61.5, 56.5, 52.5, 49.8, 48.0, 46.3, 44.9, 40.6, 38.4, 36.09],
    },
    '1000m': {
      men: [119.0, 108.5, 99.5, 92.5, 87.5, 83.8, 80.6, 75.2, 70.7, 65.37],
      women: [129.5, 119.0, 110.0, 102.8, 97.6, 93.5, 90.0, 81.5, 76.2, 71.61],
    },
    '1500m': {
      men: [183.0, 168.5, 155.0, 144.5, 136.5, 130.0, 123.8, 115.0, 109.1, 100.17],
      women: [199.5, 184.0, 170.5, 159.5, 150.5, 144.0, 138.2, 126.8, 117.2, 109.83],
    },
    '3000m': {
      men: [386.0, 358.0, 333.5, 313.0, 296.5, 282.0, 268.0, 251.5, 235.2, 212.52],
      women: [422.0, 393.0, 366.5, 344.0, 325.5, 310.0, 294.5, 275.0, 254.5, 232.02],
    },
    '5000m': {
      men: [664.0, 618.0, 577.0, 541.0, 510.0, 482.0, 450.5, 415.5, 389.5, 361.56],
      women: [731.0, 680.0, 633.5, 592.5, 561.5, 533.5, 505.5, 462.0, 429.0, 399.02],
    },
    '10000m': {
      men: [1380.0, 1282.0, 1195.0, 1122.0, 1055.0, 1002.0, 934.0, 863.0, 810.5, 750.74],
    },
  },
  outdoor_lowland: {
    '500m': {
      men: [60.0, 55.5, 51.9, 48.4, 45.4, 43.2, 42.0, 39.0, 36.0, 33.61],
      women: [64.5, 59.5, 55.0, 52.0, 49.8, 47.8, 46.1, 42.0, 39.2, 36.09],
    },
    '1000m': {
      men: [124.0, 113.5, 103.6, 95.8, 91.0, 86.5, 82.9, 76.2, 71.2, 65.37],
      women: [135.0, 124.5, 115.0, 107.5, 102.0, 97.5, 93.2, 84.0, 78.2, 71.61],
    },
    '1500m': {
      men: [191.0, 176.0, 162.0, 153.3, 146.0, 139.1, 126.4, 116.1, 109.9, 100.17],
      women: [208.0, 192.0, 178.0, 166.5, 157.5, 150.5, 143.5, 131.0, 120.5, 109.83],
    },
    '3000m': {
      men: [402.0, 374.0, 350.0, 332.5, 316.7, 296.8, 274.2, 254.6, 237.0, 212.52],
      women: [440.0, 410.0, 382.5, 359.0, 340.0, 323.5, 307.0, 285.5, 262.0, 232.02],
    },
    '5000m': {
      men: [692.0, 644.0, 600.0, 553.3, 527.0, 501.9, 456.2, 419.0, 392.0, 361.56],
      women: [762.0, 709.0, 660.5, 618.0, 585.5, 556.0, 526.0, 480.0, 442.0, 399.02],
    },
    '10000m': {
      men: [1438.0, 1336.0, 1245.0, 1168.0, 1098.0, 1042.0, 947.3, 870.0, 816.6, 750.74],
    },
  },
};

export function getEvskNormsForClass(
  venueClass: EvskVenueClass,
  distanceId: DistanceId,
  category: SkaterCategory
): readonly number[] | undefined {
  return EVSK_NORMS_BY_CLASS[venueClass]?.[distanceId as EvskNormDistance]?.[category];
}

export function getEvskNormsForStadium(
  stadium: Pick<StadiumConfig, 'indoor' | 'altitudeM'>,
  distanceId: DistanceId,
  category: SkaterCategory
): readonly number[] | undefined {
  return getEvskNormsForClass(getStadiumEvskClass(stadium), distanceId, category);
}

/** Backward-compatible default reference table (indoor lowland rinks). */
export const EVSK_NORMS_SEC: EvskNormTable = EVSK_NORMS_BY_CLASS.indoor_lowland;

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
