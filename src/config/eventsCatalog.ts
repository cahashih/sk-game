import type { DistanceId, EventRhythm, EvskRankId } from '../types/domain';

export interface EventTemplate {
  templateId: string;
  stadiumId: string;
  nameKey: string;
  distances: readonly DistanceId[];
  lapLengthM: number;
  rhythm: EventRhythm;
  minRank: EvskRankId;
}

export interface EventRewardTier {
  tierId: string;
  maxRank?: number;
  maxPercentile?: number;
  coins: number;
  rating: number;
  trophyId?: string;
}

/** Exact reward grid from the specification (daily 24h, weekend 48-72h, major 7d). */
export const EVENT_REWARD_TIERS: Record<'daily' | 'weekend' | 'major', readonly EventRewardTier[]> = {
  daily: [
    { tierId: 'top_1', maxRank: 1, coins: 400, rating: 80, trophyId: 'daily_gold' },
    { tierId: 'top_3', maxRank: 3, coins: 250, rating: 55 },
    { tierId: 'top_10pct', maxPercentile: 0.1, coins: 160, rating: 35 },
    { tierId: 'top_25pct', maxPercentile: 0.25, coins: 110, rating: 25 },
    { tierId: 'top_50pct', maxPercentile: 0.5, coins: 75, rating: 15 },
    { tierId: 'participant', maxPercentile: 1.0, coins: 40, rating: 10 },
  ],
  weekend: [
    { tierId: 'top_1', maxRank: 1, coins: 1000, rating: 180, trophyId: 'weekend_cup' },
    { tierId: 'top_3', maxRank: 3, coins: 650, rating: 120, trophyId: 'weekend_medal' },
    { tierId: 'top_10pct', maxPercentile: 0.1, coins: 400, rating: 80 },
    { tierId: 'top_25pct', maxPercentile: 0.25, coins: 260, rating: 55 },
    { tierId: 'top_50pct', maxPercentile: 0.5, coins: 160, rating: 30 },
    { tierId: 'participant', maxPercentile: 1.0, coins: 90, rating: 20 },
  ],
  major: [
    { tierId: 'top_1', maxRank: 1, coins: 2500, rating: 400, trophyId: 'major_crown' },
    { tierId: 'top_3', maxRank: 3, coins: 1500, rating: 260, trophyId: 'major_medal' },
    { tierId: 'top_10pct', maxPercentile: 0.1, coins: 900, rating: 160, trophyId: 'major_badge' },
    { tierId: 'top_25pct', maxPercentile: 0.25, coins: 550, rating: 100 },
    { tierId: 'top_50pct', maxPercentile: 0.5, coins: 320, rating: 60 },
    { tierId: 'participant', maxPercentile: 1.0, coins: 150, rating: 35 },
  ],
};

export function getRewardBucket(rhythm: EventRhythm): 'daily' | 'weekend' | 'major' {
  if (rhythm === 'daily_24h') return 'daily';
  if (rhythm === 'major_7d') return 'major';
  return 'weekend';
}

export function resolveEventReward(
  rhythm: EventRhythm,
  rank: number,
  totalParticipants: number
): EventRewardTier {
  const tiers = EVENT_REWARD_TIERS[getRewardBucket(rhythm)];
  const safeTotal = Math.max(1, totalParticipants);
  const percentile = rank / safeTotal;
  for (const tier of tiers) {
    if (tier.maxRank !== undefined && rank <= tier.maxRank) {
      return tier;
    }
    if (tier.maxPercentile !== undefined && percentile <= tier.maxPercentile) {
      return tier;
    }
  }
  return tiers[tiers.length - 1];
}

/**
 * Full catalog of 35 real-based tournament templates covering ALL 34 stadiums.
 * Note: `kolomna_center` hosts two distinct iconic events (Memorial Shavyrin 7d & Silver Skates Final 72h).
 */
export const EVENTS_CATALOG: readonly EventTemplate[] = [
  { templateId: 'yard_sshor_ice_hope', stadiumId: 'yard_sshor', nameKey: 'eventsCatalog.yard_sshor_ice_hope', distances: ['500m'], lapLengthM: 333, rhythm: 'daily_24h', minRank: 'none' },
  { templateId: 'petrovka_dinamo_cup', stadiumId: 'petrovka_dinamo', nameKey: 'eventsCatalog.petrovka_dinamo_cup', distances: ['500m', '1000m'], lapLengthM: 450, rhythm: 'daily_24h', minRank: '3_jun' },
  { templateId: 'chistye_prudy_cup', stadiumId: 'chistye_prudy_500', nameKey: 'eventsCatalog.chistye_prudy_cup', distances: ['500m', '1500m'], lapLengthM: 500, rhythm: 'daily_24h', minRank: '3_jun' },
  { templateId: 'kostroma_silver_skates', stadiumId: 'kostroma_urozhay', nameKey: 'eventsCatalog.kostroma_silver_skates', distances: ['500m', '1000m'], lapLengthM: 400, rhythm: 'daily_24h', minRank: '3_jun' },
  { templateId: 'yaroslavl_golden_ring', stadiumId: 'yaroslavl_slavneft', nameKey: 'eventsCatalog.yaroslavl_golden_ring', distances: ['1000m', '1500m'], lapLengthM: 400, rhythm: 'daily_24h', minRank: '3_jun' },
  { templateId: 'ivanovo_championship', stadiumId: 'ivanovo_tekstilshchik', nameKey: 'eventsCatalog.ivanovo_championship', distances: ['500m', '1500m'], lapLengthM: 400, rhythm: 'daily_24h', minRank: '3_jun' },
  { templateId: 'vologda_gulyaev', stadiumId: 'vologda_lokomotiv', nameKey: 'eventsCatalog.vologda_gulyaev', distances: ['500m', '1500m'], lapLengthM: 400, rhythm: 'weekend_48h', minRank: 'none' },
  { templateId: 'cherepovets_cup', stadiumId: 'cherepovets_stroitel', nameKey: 'eventsCatalog.cherepovets_cup', distances: ['500m', '1000m'], lapLengthM: 400, rhythm: 'daily_24h', minRank: '2_jun' },
  { templateId: 'kirov_prize', stadiumId: 'kirov_dinamo', nameKey: 'eventsCatalog.kirov_prize', distances: ['500m', '1500m', '5000m'], lapLengthM: 400, rhythm: 'weekend_72h', minRank: '2_jun' },
  { templateId: 'olenegorsk_polar_sprint', stadiumId: 'olenegorsk_gornyak', nameKey: 'eventsCatalog.olenegorsk_polar_sprint', distances: ['500m', '1000m'], lapLengthM: 400, rhythm: 'daily_24h', minRank: '3_adult' },
  { templateId: 'monchegorsk_arctic_cup', stadiumId: 'monchegorsk_sever', nameKey: 'eventsCatalog.monchegorsk_arctic_cup', distances: ['1000m', '3000m'], lapLengthM: 400, rhythm: 'daily_24h', minRank: '3_adult' },
  { templateId: 'arkhangelsk_pomorye_cup', stadiumId: 'arkhangelsk_trud', nameKey: 'eventsCatalog.arkhangelsk_pomorye_cup', distances: ['1000m', '1500m'], lapLengthM: 400, rhythm: 'daily_24h', minRank: '3_adult' },
  { templateId: 'syktyvkar_komi_open', stadiumId: 'syktyvkar_respublikansky', nameKey: 'eventsCatalog.syktyvkar_komi_open', distances: ['1500m', '3000m'], lapLengthM: 400, rhythm: 'weekend_48h', minRank: '3_adult' },
  { templateId: 'saransk_mordovia_cup', stadiumId: 'saransk_start', nameKey: 'eventsCatalog.saransk_mordovia_cup', distances: ['500m', '1500m'], lapLengthM: 400, rhythm: 'daily_24h', minRank: '3_adult' },
  { templateId: 'yekaterinburg_middle_ural', stadiumId: 'yekaterinburg_yunost', nameKey: 'eventsCatalog.yekaterinburg_middle_ural', distances: ['500m', '1500m', '3000m'], lapLengthM: 400, rhythm: 'weekend_48h', minRank: '3_adult' },
  { templateId: 'nizhny_novgorod_pfo', stadiumId: 'nizhny_novgorod_trud', nameKey: 'eventsCatalog.nizhny_novgorod_pfo', distances: ['1000m', '3000m'], lapLengthM: 400, rhythm: 'weekend_48h', minRank: '2_adult' },
  { templateId: 'murmansk_festival_north', stadiumId: 'murmansk_stroitel', nameKey: 'eventsCatalog.murmansk_festival_north', distances: ['1000m', '3000m'], lapLengthM: 400, rhythm: 'weekend_72h', minRank: '2_adult' },
  { templateId: 'spb_shilkov_memorial', stadiumId: 'spb_ingria', nameKey: 'eventsCatalog.spb_shilkov_memorial', distances: ['500m', '1000m'], lapLengthM: 400, rhythm: 'weekend_72h', minRank: '2_adult' },
  { templateId: 'perm_prikamye_cup', stadiumId: 'perm_yunost', nameKey: 'eventsCatalog.perm_prikamye_cup', distances: ['500m', '1500m'], lapLengthM: 400, rhythm: 'daily_24h', minRank: '2_adult' },
  { templateId: 'omsk_open_cup', stadiumId: 'omsk_krasnaya_zvezda', nameKey: 'eventsCatalog.omsk_open_cup', distances: ['1000m', '1500m'], lapLengthM: 400, rhythm: 'daily_24h', minRank: '2_adult' },
  { templateId: 'tomsk_student_cup', stadiumId: 'tomsk_trud', nameKey: 'eventsCatalog.tomsk_student_cup', distances: ['500m', '1500m'], lapLengthM: 400, rhythm: 'daily_24h', minRank: '1_adult' },
  { templateId: 'barnaul_klevchenya_prize', stadiumId: 'barnaul_klevchenya', nameKey: 'eventsCatalog.barnaul_klevchenya_prize', distances: ['500m', '1000m'], lapLengthM: 400, rhythm: 'weekend_48h', minRank: '1_adult' },
  { templateId: 'chelyabinsk_skoblikova_prize', stadiumId: 'chelyabinsk_molniya', nameKey: 'eventsCatalog.chelyabinsk_skoblikova_prize', distances: ['500m', '1000m', '1500m'], lapLengthM: 400, rhythm: 'major_7d', minRank: '2_adult' },
  { templateId: 'divnogorsk_yenisei_cup', stadiumId: 'divnogorsk_sputnik', nameKey: 'eventsCatalog.divnogorsk_yenisei_cup', distances: ['1000m', '3000m'], lapLengthM: 400, rhythm: 'daily_24h', minRank: '1_adult' },
  { templateId: 'chita_titova_prize', stadiumId: 'chita_vysokogorye', nameKey: 'eventsCatalog.chita_titova_prize', distances: ['500m', '1000m'], lapLengthM: 400, rhythm: 'weekend_48h', minRank: '1_adult' },
  { templateId: 'khabarovsk_far_east', stadiumId: 'khabarovsk_yunost', nameKey: 'eventsCatalog.khabarovsk_far_east', distances: ['1000m', '1500m'], lapLengthM: 400, rhythm: 'weekend_48h', minRank: '1_adult' },
  { templateId: 'kolomna_shavyrin_memorial', stadiumId: 'kolomna_center', nameKey: 'eventsCatalog.kolomna_shavyrin_memorial', distances: ['500m', '1500m', '5000m'], lapLengthM: 400, rhythm: 'major_7d', minRank: '1_adult' },
  { templateId: 'kolomna_silver_skates_final', stadiumId: 'kolomna_center', nameKey: 'eventsCatalog.kolomna_silver_skates_final', distances: ['500m', '1000m'], lapLengthM: 400, rhythm: 'weekend_72h', minRank: '1_adult' },
  { templateId: 'kemerovo_russia_cup', stadiumId: 'kemerovo_kuzbass', nameKey: 'eventsCatalog.kemerovo_russia_cup', distances: ['1000m', '3000m', 'mass_start'], lapLengthM: 400, rhythm: 'major_7d', minRank: '1_adult' },
  { templateId: 'moscow_russian_champs', stadiumId: 'moscow_krylatskoye', nameKey: 'eventsCatalog.moscow_russian_champs', distances: ['1000m', '1500m', '3000m', 'team_pursuit'], lapLengthM: 400, rhythm: 'major_7d', minRank: 'kms' },
  { templateId: 'irkutsk_baikal_junior', stadiumId: 'irkutsk_baikal', nameKey: 'eventsCatalog.irkutsk_baikal_junior', distances: ['1500m', '3000m', 'team_pursuit'], lapLengthM: 400, rhythm: 'major_7d', minRank: 'kms' },
  { templateId: 'almaty_medeo_cup', stadiumId: 'almaty_medeo', nameKey: 'eventsCatalog.almaty_medeo_cup', distances: ['1500m', '5000m', '10000m'], lapLengthM: 400, rhythm: 'major_7d', minRank: 'ms' },
  { templateId: 'heerenveen_thialf_wc', stadiumId: 'heerenveen_thialf', nameKey: 'eventsCatalog.heerenveen_thialf_wc', distances: ['500m', '1500m', 'mass_start'], lapLengthM: 400, rhythm: 'major_7d', minRank: 'ms' },
  { templateId: 'calgary_olympic_cup', stadiumId: 'calgary_oval', nameKey: 'eventsCatalog.calgary_olympic_cup', distances: ['500m', '1000m', '1500m'], lapLengthM: 400, rhythm: 'major_7d', minRank: 'msmk' },
  { templateId: 'salt_lake_wc_final', stadiumId: 'salt_lake_utah', nameKey: 'eventsCatalog.salt_lake_wc_final', distances: ['500m', '1000m', '3000m', '5000m'], lapLengthM: 400, rhythm: 'major_7d', minRank: 'msmk' },
];

export const EVENTS_BY_TEMPLATE_ID: Readonly<Record<string, EventTemplate>> = Object.fromEntries(
  EVENTS_CATALOG.map((e) => [e.templateId, e])
);

export function getEventTemplate(templateId: string): EventTemplate | undefined {
  return EVENTS_BY_TEMPLATE_ID[templateId];
}
