import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ATHLETE_STATS_CONFIG,
  createInitialCareerState,
  getStatUpgradeCost,
  STAT_MAX_LEVEL,
  STAT_MIN_LEVEL,
} from '../src/config/athlete';
import {
  PACE_MODE_CONFIG,
  START_MIN_REACTION_SEC,
} from '../src/config/balance';
import { COACH_LIST, COACHES_CONFIG } from '../src/config/coaches';
import { DISTANCE_ORDER, DISTANCES_CONFIG } from '../src/config/distances';
import { EQUIPMENT_ITEMS, GEAR_SLOTS } from '../src/config/equipment';
import {
  compareEvskRanks,
  EVSK_NORMS_SEC,
  EVSK_NORMS_TIERS,
  EVSK_ORDER,
  EVSK_RANKS,
  getStadiumEffectiveMaxRank,
} from '../src/config/evsk';
import { IAP_PRODUCT_LIST, IAP_PRODUCTS, REWARDED_PLACEMENT_LIST } from '../src/config/shop';
import { STADIUMS_CONFIG } from '../src/config/stadiums';
import {
  FATIGUE_MAX,
  FATIGUE_MIN,
  FATIGUE_WARNING_THRESHOLD,
  TRAINING_CAMP_LIST,
} from '../src/config/training';
import {
  clampTrackLength,
  getDefaultCurveRadiusForLap,
  isValidTrackLength,
  TRACK_MAX_LENGTH_M,
  TRACK_MIN_LENGTH_M,
  TRACK_PRESETS,
} from '../src/config/tracks';
import { getAllLocaleKeys, resolveInitialLanguage, t } from '../src/i18n';

const PROJECT_ROOT = path.resolve(import.meta.dirname, '..');
const PUBLIC_DIR = path.join(PROJECT_ROOT, 'public');
const ASCII_NAME_RE = /^[a-zA-Z0-9._-]+$/;

describe('Track Presets & Range Bounds', () => {
  it('enforces 333–500 m bounds and exposes 4 presets', () => {
    expect(TRACK_MIN_LENGTH_M).toBe(333);
    expect(TRACK_MAX_LENGTH_M).toBe(500);
    expect(TRACK_PRESETS.map((p) => p.lengthM)).toEqual([333, 400, 450, 500]);

    expect(isValidTrackLength(333)).toBe(true);
    expect(isValidTrackLength(375)).toBe(true);
    expect(isValidTrackLength(400)).toBe(true);
    expect(isValidTrackLength(450)).toBe(true);
    expect(isValidTrackLength(500)).toBe(true);

    expect(isValidTrackLength(332)).toBe(false);
    expect(isValidTrackLength(501)).toBe(false);
    expect(isValidTrackLength(0)).toBe(false);
    expect(isValidTrackLength(-100)).toBe(false);
    expect(isValidTrackLength(Number.NaN)).toBe(false);

    expect(clampTrackLength(250)).toBe(333);
    expect(clampTrackLength(600)).toBe(500);
    expect(getDefaultCurveRadiusForLap(400)).toBe(25);
    expect(getDefaultCurveRadiusForLap(375)).toBeGreaterThanOrEqual(18);
  });
});

describe('Distances & ISU Rules Config', () => {
  it('defines all 8 ISU distances with accurate rule flags', () => {
    expect(DISTANCE_ORDER).toHaveLength(8);
    expect(Object.keys(DISTANCES_CONFIG)).toHaveLength(8);

    expect(DISTANCES_CONFIG['1000m'].omitFirstStraightCrossover).toBe(true);
    expect(DISTANCES_CONFIG['1500m'].omitFirstStraightCrossover).toBe(true);
    expect(DISTANCES_CONFIG['500m'].omitFirstStraightCrossover).toBe(false);
    expect(DISTANCES_CONFIG['3000m'].omitFirstStraightCrossover).toBe(false);
    expect(DISTANCES_CONFIG['5000m'].omitFirstStraightCrossover).toBe(false);
    expect(DISTANCES_CONFIG['10000m'].omitFirstStraightCrossover).toBe(false);

    expect(DISTANCES_CONFIG.mass_start.fixedLapCount?.men).toBe(16);
    expect(DISTANCES_CONFIG.mass_start.intermediateSprintLaps).toEqual([4, 8, 12]);
    expect(DISTANCES_CONFIG.mass_start.hasCrossovers).toBe(false);

    expect(DISTANCES_CONFIG.team_pursuit.fixedLapCount).toEqual({ men: 8, women: 6 });
    expect(DISTANCES_CONFIG.team_pursuit.skatersPerTeam).toBe(3);
    expect(DISTANCES_CONFIG.team_pursuit.hasCrossovers).toBe(false);

    expect(DISTANCES_CONFIG['10000m'].womenExhibitionOnly).toBe(true);
    expect(DISTANCES_CONFIG['10000m'].officialEvskCategories).toEqual(['men']);

    expect(START_MIN_REACTION_SEC).toBe(0.1);
    expect(Object.keys(PACE_MODE_CONFIG)).toEqual(['eco', 'cruise', 'spurt']);
  });
});

describe('Stadiums, Media Integrity & Manifest', () => {
  it('covers all 34 RF & World arenas with valid track lengths and timing gates', () => {
    expect(STADIUMS_CONFIG).toHaveLength(34);

    const ids = STADIUMS_CONFIG.map((s) => s.id);
    expect(ids).toEqual([
      'yard_sshor',
      'petrovka_dinamo',
      'chistye_prudy_500',
      'kostroma_urozhay',
      'yaroslavl_slavneft',
      'ivanovo_tekstilshchik',
      'vologda_lokomotiv',
      'cherepovets_stroitel',
      'kirov_dinamo',
      'olenegorsk_gornyak',
      'monchegorsk_sever',
      'arkhangelsk_trud',
      'syktyvkar_respublikansky',
      'saransk_start',
      'yekaterinburg_yunost',
      'nizhny_novgorod_trud',
      'murmansk_stroitel',
      'spb_ingria',
      'perm_yunost',
      'omsk_krasnaya_zvezda',
      'tomsk_trud',
      'barnaul_klevchenya',
      'chelyabinsk_molniya',
      'divnogorsk_sputnik',
      'chita_vysokogorye',
      'khabarovsk_yunost',
      'kolomna_center',
      'kemerovo_kuzbass',
      'moscow_krylatskoye',
      'irkutsk_baikal',
      'almaty_medeo',
      'heerenveen_thialf',
      'calgary_oval',
      'salt_lake_utah',
    ]);

    for (const stadium of STADIUMS_CONFIG) {
      expect(isValidTrackLength(stadium.lapLengthM)).toBe(true);
      expect(stadium.availableTrackLengthsM.length).toBeGreaterThan(0);
      for (const len of stadium.availableTrackLengthsM) {
        expect(isValidTrackLength(len)).toBe(true);
      }

      expect(stadium.media.localPath.length).toBeGreaterThan(0);
      expect(stadium.media.fallbackSvgPath.length).toBeGreaterThan(0);
      expect(stadium.media.sourceUrl.length).toBeGreaterThan(0);
      expect(stadium.media.author.length).toBeGreaterThan(0);
      expect(stadium.media.license.length).toBeGreaterThan(0);
      expect(stadium.media.title.length).toBeGreaterThan(0);
    }

    const yard = STADIUMS_CONFIG.find((s) => s.id === 'yard_sshor')!;
    const petrovka = STADIUMS_CONFIG.find((s) => s.id === 'petrovka_dinamo')!;
    const chistye = STADIUMS_CONFIG.find((s) => s.id === 'chistye_prudy_500')!;

    expect(yard.lapLengthM).toBe(333);
    expect(yard.hasElectronicTiming).toBe(false);
    expect(getStadiumEffectiveMaxRank(yard)).toBe('3_adult');
    expect(petrovka.hasElectronicTiming).toBe(false);
    expect(getStadiumEffectiveMaxRank(petrovka)).toBe('2_adult');
    expect(chistye.hasElectronicTiming).toBe(false);
    expect(getStadiumEffectiveMaxRank(chistye)).toBe('2_adult');

    for (const stadium of STADIUMS_CONFIG) {
      const effectiveRank = getStadiumEffectiveMaxRank(stadium);
      expect(compareEvskRanks(effectiveRank, stadium.maxEvskRank)).toBeLessThanOrEqual(0);
      if (!stadium.hasElectronicTiming) {
        expect(EVSK_RANKS[effectiveRank].requiresElectronicTiming).toBe(false);
      }
      if (!EVSK_RANKS[stadium.maxEvskRank].requiresElectronicTiming || stadium.hasElectronicTiming) {
        expect(effectiveRank).toBe(stadium.maxEvskRank);
      }
    }
  });

  it('verifies all arena media files, icons, ASCII names, and manifest.json on disk', () => {
    const manifestPath = path.join(PUBLIC_DIR, 'arenas', 'manifest.json');
    expect(fs.existsSync(manifestPath)).toBe(true);

    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      arenaCount: number;
      realPhotoCount: number;
      arenas: Record<
        string,
        {
          localPath: string;
          fallbackSvgPath: string;
          bytes: number;
          sourceUrl: string;
          author: string;
          license: string;
          title: string;
          hasRealPhoto: boolean;
        }
      >;
    };

    expect(manifest.arenaCount).toBe(34);
    // All 34 arenas ship with full WebP artwork (23 licensed photos + 11 3D postcards).
    expect(manifest.realPhotoCount).toBe(34);

    for (const stadium of STADIUMS_CONFIG) {
      const localRel = stadium.media.localPath.replace(/^\.\//, '');
      const fallbackRel = stadium.media.fallbackSvgPath.replace(/^\.\//, '');
      const localAbs = path.join(PUBLIC_DIR, localRel);
      const fallbackAbs = path.join(PUBLIC_DIR, fallbackRel);

      expect(fs.existsSync(localAbs)).toBe(true);
      expect(fs.statSync(localAbs).size).toBeGreaterThan(0);
      expect(fs.existsSync(fallbackAbs)).toBe(true);
      expect(fs.statSync(fallbackAbs).size).toBeGreaterThan(0);

      const entry = manifest.arenas[stadium.id];
      expect(entry).toBeDefined();
      expect(entry.localPath).toBe(stadium.media.localPath);
      expect(entry.fallbackSvgPath).toBe(stadium.media.fallbackSvgPath);
      expect(entry.license).toBe(stadium.media.license);
      expect(entry.author).toBe(stadium.media.author);
      expect(entry.sourceUrl).toBe(stadium.media.sourceUrl);
      expect(entry.bytes).toBeGreaterThan(0);
      if (stadium.media.localPath.endsWith('.svg')) {
        expect(entry.hasRealPhoto).toBe(false);
      } else {
        expect(entry.hasRealPhoto).toBe(true);
      }
    }

    for (const iconName of ['vk-icon-256.png', 'icon-512.png']) {
      const iconPath = path.join(PUBLIC_DIR, iconName);
      expect(fs.existsSync(iconPath)).toBe(true);
      expect(fs.statSync(iconPath).size).toBeGreaterThan(0);
    }

    const checkDirAscii = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        expect(ASCII_NAME_RE.test(entry.name)).toBe(true);
        if (entry.isDirectory()) {
          checkDirAscii(path.join(dir, entry.name));
        }
      }
    };
    checkDirAscii(PUBLIC_DIR);
  });
});

describe('Athlete, Training, Equipment, Coaches & Shop Configs', () => {
  it('defines 6 athlete stats with strictly increasing upgrade costs', () => {
    expect(ATHLETE_STATS_CONFIG).toHaveLength(6);
    for (let lv = STAT_MIN_LEVEL; lv < STAT_MAX_LEVEL; lv++) {
      expect(getStatUpgradeCost(lv + 1)).toBeGreaterThan(getStatUpgradeCost(lv));
    }
    expect(getStatUpgradeCost(5, 0.15)).toBeLessThan(getStatUpgradeCost(5, 0));

    const career = createInitialCareerState();
    expect(career.selectedStadiumId).toBe('yard_sshor');
    expect(career.selectedTrackLengthM).toBe(333);
    expect(Object.keys(career.stats)).toHaveLength(6);
  });

  it('defines 4 training camps and fatigue bounds', () => {
    expect(TRAINING_CAMP_LIST.map((c) => c.id)).toEqual(['ice', 'bike', 'gym', 'weights']);
    expect(FATIGUE_MIN).toBe(0);
    expect(FATIGUE_MAX).toBe(100);
    expect(FATIGUE_WARNING_THRESHOLD).toBe(75);
  });

  it('defines 4 gear slots and 14 items with free starter gear', () => {
    expect(GEAR_SLOTS).toEqual(['blades', 'boots', 'suit', 'visor']);
    expect(EQUIPMENT_ITEMS).toHaveLength(14);
    for (const slot of GEAR_SLOTS) {
      const tier1 = EQUIPMENT_ITEMS.filter((item) => item.slot === slot && item.tier === 1);
      expect(tier1).toHaveLength(1);
      expect(tier1[0].costCoins).toBe(0);
    }
  });

  it('defines 4 coach archetypes with distinct specialties', () => {
    expect(COACH_LIST).toHaveLength(4);
    expect(Object.keys(COACHES_CONFIG)).toEqual([
      'veteran_mentor',
      'sprinter_tech',
      'stayer_strategist',
      'biomechanic',
    ]);
  });

  it('defines 5 IAP shop products and 4 rewarded placements', () => {
    expect(IAP_PRODUCT_LIST).toHaveLength(5);
    expect(IAP_PRODUCTS.no_ads.unlocksNoAds).toBe(true);
    expect(IAP_PRODUCTS.second_coach_slot.unlocksSecondCoach).toBe(true);
    expect(REWARDED_PLACEMENT_LIST).toHaveLength(4);
  });
});

describe('EVSK Ladder & Norms', () => {
  it('maintains 11 rank entries and strictly monotonic norm thresholds', () => {
    expect(EVSK_ORDER).toHaveLength(11);
    expect(EVSK_NORMS_TIERS).toHaveLength(10);

    const menDistances = ['500m', '1000m', '1500m', '3000m', '5000m', '10000m'] as const;
    for (const dist of menDistances) {
      const norms = EVSK_NORMS_SEC[dist].men!;
      expect(norms).toHaveLength(10);
      for (let i = 0; i < norms.length - 1; i++) {
        expect(norms[i]).toBeGreaterThan(norms[i + 1]);
      }
    }

    const womenDistances = ['500m', '1000m', '1500m', '3000m', '5000m'] as const;
    for (const dist of womenDistances) {
      const norms = EVSK_NORMS_SEC[dist].women!;
      expect(norms).toHaveLength(10);
      for (let i = 0; i < norms.length - 1; i++) {
        expect(norms[i]).toBeGreaterThan(norms[i + 1]);
      }
    }

    expect(EVSK_NORMS_SEC['500m'].men![9]).toBeLessThan(34);
    expect(EVSK_NORMS_SEC['500m'].women![9]).toBeLessThan(37);
  });
});

describe('Localization Parity & Config Key Resolution', () => {
  it('has 100% key parity across RU, EN, TR with no empty strings', () => {
    const ruKeys = getAllLocaleKeys('ru');
    const enKeys = getAllLocaleKeys('en');
    const trKeys = getAllLocaleKeys('tr');

    expect(ruKeys).toEqual(enKeys);
    expect(trKeys).toEqual(enKeys);

    for (const lang of ['ru', 'en', 'tr'] as const) {
      for (const key of enKeys) {
        const val = t(lang, key);
        expect(val).not.toBe(key);
        expect(val.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('resolves every *Key referenced across src/config/* in RU, EN, and TR', () => {
    const configKeys: string[] = [
      ...TRACK_PRESETS.flatMap((p) => [p.labelKey, p.descriptionKey]),
      ...DISTANCE_ORDER.flatMap((id) => [DISTANCES_CONFIG[id].nameKey, DISTANCES_CONFIG[id].descKey]),
      ...STADIUMS_CONFIG.flatMap((s) => [s.nameKey, s.cityKey, s.countryKey, s.descKey]),
      ...ATHLETE_STATS_CONFIG.flatMap((a) => [a.nameKey, a.descKey]),
      ...TRAINING_CAMP_LIST.flatMap((c) => [c.nameKey, c.descKey]),
      ...EQUIPMENT_ITEMS.flatMap((e) => [e.nameKey, e.descKey]),
      ...COACH_LIST.flatMap((c) => [c.nameKey, c.titleKey, c.descKey, c.perkKey]),
      ...EVSK_ORDER.flatMap((r) => [EVSK_RANKS[r].shortKey, EVSK_RANKS[r].nameKey]),
      ...IAP_PRODUCT_LIST.flatMap((p) => [p.nameKey, p.descKey, p.priceLabelKey]),
      ...REWARDED_PLACEMENT_LIST.flatMap((r) => [r.nameKey, r.descKey]),
    ];

    for (const lang of ['ru', 'en', 'tr'] as const) {
      for (const key of configKeys) {
        const translated = t(lang, key);
        expect(translated, `Missing key "${key}" in "${lang}"`).not.toBe(key);
        expect(translated.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('detects initial language and interpolates template variables', () => {
    expect(resolveInitialLanguage('ru-RU')).toBe('ru');
    expect(resolveInitialLanguage('en-US')).toBe('en');
    expect(resolveInitialLanguage('tr-TR')).toBe('tr');
    expect(resolveInitialLanguage('de-DE')).toBe('en');

    expect(t('en', 'race.lap', { current: 2, total: 4 })).toBe('Lap 2/4');
    expect(t('ru', 'quickSetup.customTrackHint', { length: 450 })).toBe(
      'Нестандартный овал: 450 м'
    );
  });
});
