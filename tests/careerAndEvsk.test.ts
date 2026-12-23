import { describe, expect, it } from 'vitest';
import { AudioFocusGuard, HybridCloudStorage } from '@yandex-sdk';
import {
  ATHLETE_STATS_CONFIG,
  STAT_MAX_LEVEL,
  createInitialCareerState,
  getStatUpgradeCost,
  getStatXpThreshold,
} from '../src/config/athlete';
import { COACHES_CONFIG } from '../src/config/coaches';
import {
  EVSK_NORMS_BY_CLASS,
  EVSK_NORMS_SEC,
  EVSK_NORMS_TIERS,
  EVSK_RANKS,
  EVSK_VENUE_CLASSES,
  compareEvskRanks,
  getEvskNormsForClass,
  getEvskNormsForStadium,
  getStadiumEvskClass,
} from '../src/config/evsk';
import { STADIUMS_CONFIG, getStadiumById } from '../src/config/stadiums';
import { computeDistanceRaceLayout, computeTrackGeometry } from '../src/engine/trackGeometry';
import {
  applyEmergencySharpenReward,
  applyIapEntitlement,
  applyInstantRecoveryReward,
  applyRaceResult,
  applyRestRecovery,
  applyTrainingCamp,
  assignAssistantCoach,
  buildPlayerSkaterProfile,
  computeBladeWearPct,
  equipGear,
  evaluateEvskRank,
  getCampXpMultiplier,
  getEffectiveAthleteStats,
  getRecommendedBladeBend,
  getTotalGearBonuses,
  hireHeadCoach,
  isBladeBendMatched,
  isBladeTuningFree,
  isHighFatigue,
  purchaseGearWithCoins,
  selectStadium,
  selectTrackLength,
  sharpenBlades,
  tuneBladeBend,
  unlockStadium,
  upgradeAthleteStat,
} from '../src/meta/careerLogic';
import { sanitizeCareerState } from '../src/sdk/platform';
import { type PlatformServiceLike, createGameStore } from '../src/store/gameStore';
import type { AthleteStatKey, CareerState, GhostRun } from '../src/types/domain';

function createMemoryStorageMock(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

function createMemoryPlatform(
  storageMap: Map<string, string>,
  overrides?: { rewardedOk?: boolean; purchaseOk?: boolean }
): PlatformServiceLike {
  const prevStorage = globalThis.localStorage;
  const memStorage: Storage = {
    get length() {
      return storageMap.size;
    },
    clear() {
      storageMap.clear();
    },
    getItem(k: string) {
      return storageMap.get(k) ?? null;
    },
    key(i: number) {
      return Array.from(storageMap.keys())[i] ?? null;
    },
    removeItem(k: string) {
      storageMap.delete(k);
    },
    setItem(k: string, v: string) {
      storageMap.set(k, v);
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: memStorage,
    configurable: true,
    writable: true,
  });
  const hybrid = new HybridCloudStorage('test_ssp');
  if (prevStorage) {
    Object.defineProperty(globalThis, 'localStorage', {
      value: prevStorage,
      configurable: true,
      writable: true,
    });
  }

  const audioGuard = new AudioFocusGuard(false);
  let noAds = false;

  const withMemStorage = async <T>(fn: () => Promise<T>): Promise<T> => {
    const saved = globalThis.localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      value: memStorage,
      configurable: true,
      writable: true,
    });
    try {
      return await fn();
    } finally {
      Object.defineProperty(globalThis, 'localStorage', {
        value: saved,
        configurable: true,
        writable: true,
      });
    }
  };

  return {
    async init() {
      return {
        lang: 'en',
        hasExplicitLaunchLang: false,
        platform: 'mock',
        isMock: true,
        isMobile: false,
        playerName: 'Tester',
      };
    },
    getInitInfo() {
      return {
        lang: 'en',
        hasExplicitLaunchLang: false,
        platform: 'mock',
        isMock: true,
        isMobile: false,
        playerName: 'Tester',
      };
    },
    getLanguage() {
      return 'en';
    },
    isMock() {
      return true;
    },
    async loadCareer(fallback) {
      return withMemStorage(() => hybrid.load<CareerState>('career', fallback));
    },
    async saveCareer(state, flush) {
      return withMemStorage(() => hybrid.save('career', state, flush));
    },
    async showRewarded() {
      return overrides?.rewardedOk === false
        ? { rewarded: false, error: 'cancelled' }
        : { rewarded: true };
    },
    async showInterstitial() {
      return noAds ? { shown: false, skippedReason: 'no_ads' } : { shown: true };
    },
    async purchase(productId) {
      return overrides?.purchaseOk === false
        ? { ok: false, productId, error: 'cancelled' }
        : { ok: true, productId, purchaseToken: `tok_${productId}` };
    },
    setNoAds(owned) {
      noAds = owned;
    },
    async submitLeaderboard() {},
    getBridge() {
      return { audioGuard };
    },
  };
}

describe('Athlete Stats & Coach Discounts', () => {
  it('upgrades all 6 stats from level 1 to 2 at base cost 45', () => {
    let state: CareerState = { ...createInitialCareerState(), coins: 500 };
    expect(ATHLETE_STATS_CONFIG).toHaveLength(6);

    for (const meta of ATHLETE_STATS_CONFIG) {
      const res = upgradeAthleteStat(state, meta.id);
      expect(res.ok).toBe(true);
      expect(res.extra?.costCoins).toBe(getStatUpgradeCost(1));
      expect(res.extra?.costCoins).toBe(45);
      expect(res.state.stats[meta.id]).toBe(2);
      state = res.state;
    }
    expect(state.coins).toBe(500 - 6 * 45);
  });

  it('rejects upgrades on insufficient coins or max level', () => {
    const poor: CareerState = { ...createInitialCareerState(), coins: 10 };
    const poorRes = upgradeAthleteStat(poor, 'pushPower');
    expect(poorRes.ok).toBe(false);
    expect(poorRes.reason).toBe('insufficient_coins');
    expect(poorRes.state).toBe(poor);

    const maxed: CareerState = {
      ...createInitialCareerState(),
      coins: 99_999,
      stats: {
        ...createInitialCareerState().stats,
        explosiveStart: STAT_MAX_LEVEL,
      },
    };
    const maxRes = upgradeAthleteStat(maxed, 'explosiveStart');
    expect(maxRes.ok).toBe(false);
    expect(maxRes.reason).toBe('max_level');
  });

  it('applies sprinter_tech and stayer_strategist upgrade discounts selectively', () => {
    const sprinterState: CareerState = {
      ...createInitialCareerState(),
      coins: 1000,
      activeCoachId: 'sprinter_tech',
      stats: {
        ...createInitialCareerState().stats,
        explosiveStart: 5,
        curveTech: 5,
        pushPower: 5,
      },
    };
    const baseCost5 = getStatUpgradeCost(5, 0);
    const discountedCost5 = getStatUpgradeCost(5, 0.15);
    expect(discountedCost5).toBeLessThan(baseCost5);

    const startRes = upgradeAthleteStat(sprinterState, 'explosiveStart');
    const curveRes = upgradeAthleteStat(sprinterState, 'curveTech');
    const pushRes = upgradeAthleteStat(sprinterState, 'pushPower');

    expect(startRes.extra?.costCoins).toBe(discountedCost5);
    expect(curveRes.extra?.costCoins).toBe(discountedCost5);
    expect(pushRes.extra?.costCoins).toBe(baseCost5);

    const stayerState: CareerState = {
      ...sprinterState,
      activeCoachId: 'stayer_strategist',
      stats: { ...sprinterState.stats, lactateThreshold: 5 },
    };
    const lactRes = upgradeAthleteStat(stayerState, 'lactateThreshold');
    expect(lactRes.extra?.costCoins).toBe(discountedCost5);
  });
});

describe('Training Camps, Form/Fatigue Bounds & Recovery', () => {
  it('trains all 4 camps, awards XP with coach multiplier, levels up stats, and bounds form', () => {
    let state: CareerState = {
      ...createInitialCareerState(),
      coins: 500,
      form: 13,
    };

    // veteran_mentor gives +20% camp XP -> ice 75 * 1.2 = 90 XP, +4 form clamped to 15
    const iceRes = applyTrainingCamp(state, 'ice');
    expect(iceRes.ok).toBe(true);
    expect(iceRes.extra?.xpGain).toBe(90);
    expect(iceRes.state.statXp.curveTech).toBe(90);
    expect(iceRes.state.statXp.aerodynamics).toBe(90);
    expect(iceRes.state.form).toBe(15);
    expect(iceRes.state.fatigue).toBe(22);
    expect(iceRes.state.day).toBe(2);

    // Second ice camp brings XP to 180 >= getStatXpThreshold(1)=100 -> levels up to 2 with 80 XP left
    const iceRes2 = applyTrainingCamp(iceRes.state, 'ice');
    expect(iceRes2.ok).toBe(true);
    expect(iceRes2.extra?.leveledUpStats).toEqual(['curveTech', 'aerodynamics']);
    expect(iceRes2.state.stats.curveTech).toBe(2);
    expect(iceRes2.state.stats.aerodynamics).toBe(2);
    expect(iceRes2.state.statXp.curveTech).toBe(180 - getStatXpThreshold(1));

    // Verify bike, gym, weights target their primaryStats and clamp form >= -20
    const lowFormState: CareerState = { ...createInitialCareerState(), coins: 500, form: -19 };
    const weightsRes = applyTrainingCamp(lowFormState, 'weights');
    expect(weightsRes.ok).toBe(true);
    expect(weightsRes.state.form).toBe(-20);
    expect(weightsRes.state.statXp.pushPower).toBeGreaterThan(0);
    expect(weightsRes.state.statXp.explosiveStart).toBeGreaterThan(0);

    const bikeRes = applyTrainingCamp(lowFormState, 'bike');
    expect(bikeRes.ok).toBe(true);
    expect(bikeRes.state.statXp.lactateThreshold).toBeGreaterThan(0);

    const gymRes = applyTrainingCamp(lowFormState, 'gym');
    expect(gymRes.ok).toBe(true);
    expect(gymRes.state.statXp.composure).toBeGreaterThan(0);
  });

  it('flags high fatigue strictly above 75% and blocks training at 100%', () => {
    expect(isHighFatigue(75)).toBe(false);
    expect(isHighFatigue(76)).toBe(true);

    const nearLimit: CareerState = { ...createInitialCareerState(), coins: 500, fatigue: 70 };
    const res = applyTrainingCamp(nearLimit, 'weights'); // +30 -> 100
    expect(res.ok).toBe(true);
    expect(res.state.fatigue).toBe(100);
    expect(res.extra?.highFatigueWarning).toBe(true);

    const blocked = applyTrainingCamp(res.state, 'gym');
    expect(blocked.ok).toBe(false);
    expect(blocked.reason).toBe('too_fatigued');
  });

  it('recovers fatigue via free Rest (+coach bonus, +1 day) and Rewarded Instant Recovery (0 days)', () => {
    const tired: CareerState = {
      ...createInitialCareerState(),
      fatigue: 85,
      form: 0,
      day: 4,
      activeCoachId: 'veteran_mentor',
    };
    const rested = applyRestRecovery(tired);
    expect(rested.ok).toBe(true);
    // 35 base + 12 veteran_mentor = 47 drop -> 38
    expect(rested.state.fatigue).toBe(38);
    expect(rested.state.form).toBe(3);
    expect(rested.state.day).toBe(5);
    expect(rested.extra?.highFatigueWarning).toBe(false);

    const instant = applyInstantRecoveryReward(tired);
    expect(instant.ok).toBe(true);
    expect(instant.state.fatigue).toBe(35);
    expect(instant.state.day).toBe(4);
  });
});

describe('Equipment Workshop, Blade Wear & Premium Rejection', () => {
  it('strictly rejects coin purchase of premium cosmetic items (costCoins === 0)', () => {
    const rich: CareerState = {
      ...createInitialCareerState(),
      coins: 50_000,
      currentRank: 'wr',
    };
    const goldRes = purchaseGearWithCoins(rich, 'blades_t4_gold_clap');
    expect(goldRes.ok).toBe(false);
    expect(goldRes.reason).toBe('premium_iap_only');
    expect(goldRes.state.ownedGearIds).not.toContain('blades_t4_gold_clap');

    const suitRes = purchaseGearWithCoins(rich, 'suit_t4_aero_pro');
    expect(suitRes.ok).toBe(false);
    expect(suitRes.reason).toBe('premium_iap_only');
    expect(suitRes.state.ownedGearIds).not.toContain('suit_t4_aero_pro');
  });

  it('enforces EVSK rank & coin cost across all 4 slots and supports equipping', () => {
    const unranked: CareerState = { ...createInitialCareerState(), coins: 2000 };
    const blocked = purchaseGearWithCoins(unranked, 'blades_t2_viking');
    expect(blocked.ok).toBe(false);
    expect(blocked.reason).toBe('rank_too_low');

    const ranked: CareerState = { ...unranked, currentRank: 'kms' };
    const boughtBlades = purchaseGearWithCoins(ranked, 'blades_t2_viking');
    const boughtBoots = purchaseGearWithCoins(boughtBlades.state, 'boots_t2_thermo');
    const boughtSuit = purchaseGearWithCoins(boughtBoots.state, 'suit_t2_windshell');
    const boughtVisor = purchaseGearWithCoins(boughtSuit.state, 'visor_t2_tinted_cutproof');

    expect(boughtVisor.ok).toBe(true);
    expect(boughtVisor.state.equippedGear).toEqual({
      blades: 'blades_t2_viking',
      boots: 'boots_t2_thermo',
      suit: 'suit_t2_windshell',
      visor: 'visor_t2_tinted_cutproof',
    });

    const bonuses = getTotalGearBonuses(boughtVisor.state);
    expect(bonuses.glideBonus).toBeCloseTo(0.03, 4);
    expect(bonuses.curveGripBonus).toBeCloseTo(0.055, 4);
    expect(bonuses.aeroBonus).toBeCloseTo(0.05, 4);
    expect(bonuses.pushBonus).toBeCloseTo(0.04, 4);

    const swapped = equipGear(boughtVisor.state, 'blades_t1_steel');
    expect(swapped.ok).toBe(true);
    expect(swapped.state.equippedGear.blades).toBe('blades_t1_steel');
  });

  it('computes blade wear, sharpens, applies emergency sharpen bonus, and tunes blade bend', () => {
    expect(computeBladeWearPct(500)).toBe(1.6);
    expect(computeBladeWearPct(5000)).toBe(16);

    const initial = createInitialCareerState();
    expect(sharpenBlades(initial).reason).toBe('already_sharp');

    const worn: CareerState = { ...initial, bladeSharpnessPct: 62, coins: 100 };
    const sharpened = sharpenBlades(worn);
    expect(sharpened.ok).toBe(true);
    expect(sharpened.state.bladeSharpnessPct).toBe(100);
    expect(sharpened.state.coins).toBe(70);

    const emergency = applyEmergencySharpenReward({ ...worn, bladeSharpnessPct: 40 });
    expect(emergency.state.bladeSharpnessPct).toBe(100);
    expect(emergency.state.emergencySharpenCharges).toBe(1);
    const profile = buildPlayerSkaterProfile(emergency.state, getStadiumById('yard_sshor'));
    expect(profile.gearMultipliers.glideBonus).toBeCloseTo(0.02, 4);

    const tuned = tuneBladeBend(sharpened.state, 'hard');
    expect(tuned.ok).toBe(true);
    expect(tuned.extra?.costCoins).toBe(25);
    expect(tuned.state.bladeBend).toBe('hard');

    const kolumna = getStadiumById('kolomna_center');
    expect(getRecommendedBladeBend(kolumna)).toBe('hard');
    expect(isBladeBendMatched('hard', kolumna)).toBe(true);
    expect(isBladeBendMatched('soft', kolumna)).toBe(false);

    const bioState: CareerState = {
      ...tuned.state,
      activeCoachId: 'biomechanic',
      coins: 0,
    };
    expect(isBladeTuningFree(bioState)).toBe(true);
    const freeTune = tuneBladeBend(bioState, 'medium');
    expect(freeTune.ok).toBe(true);
    expect(freeTune.extra?.costCoins).toBe(0);
    expect(freeTune.state.bladeBend).toBe('medium');
  });
});

describe('Coaches & Dual Assistant Slot', () => {
  it('hires coaches, applies stat multipliers, and expires back to veteran_mentor', () => {
    const rich: CareerState = { ...createInitialCareerState(), coins: 1000 };
    const hired = hireHeadCoach(rich, 'sprinter_tech');
    expect(hired.ok).toBe(true);
    expect(hired.state.coins).toBe(1000 - COACHES_CONFIG.sprinter_tech.contractFeeCoins);
    expect(hired.state.coachContractRacesLeft).toBe(8);

    const effStats = getEffectiveAthleteStats(hired.state);
    expect(effStats.explosiveStart).toBe(1.15);
    expect(effStats.curveTech).toBe(1.06);

    let curr: CareerState = { ...hired.state, coachContractRacesLeft: 1 };
    const raceRes = applyRaceResult(curr, {
      distanceId: '500m',
      stadiumId: 'yard_sshor',
      lapLengthM: 333,
      finishTimeSec: 46.5,
      disqualified: false,
      wonMatchup: true,
    });
    expect(raceRes.state.activeCoachId).toBe('veteran_mentor');
    expect(raceRes.state.coachContractRacesLeft).toBe(12);
    expect(raceRes.extra?.coachExpiredToDefault).toBe(true);
  });

  it('gates 2nd coach slot behind IAP, rejects duplicate head coach, and stacks dual perks', () => {
    const base: CareerState = { ...createInitialCareerState(), coins: 2000 };
    expect(assignAssistantCoach(base, 'biomechanic').reason).toBe('second_slot_locked');

    const unlocked = applyIapEntitlement(base, 'second_coach_slot').state;
    expect(unlocked.secondCoachSlotUnlocked).toBe(true);
    expect(assignAssistantCoach(unlocked, 'veteran_mentor').reason).toBe('duplicate_coach');

    const dual = assignAssistantCoach(unlocked, 'biomechanic');
    expect(dual.ok).toBe(true);
    expect(getCampXpMultiplier(dual.state)).toBeCloseTo(1.3, 4);
    expect(isBladeTuningFree(dual.state)).toBe(true);
    const eff = getEffectiveAthleteStats(dual.state);
    expect(eff.composure).toBe(1.05);
    expect(eff.curveTech).toBe(1.06);
    expect(eff.aerodynamics).toBe(1.04);
  });

  it('keeps warmup runs side-effect free and skips 0m DQ penalties', () => {
    const base: CareerState = {
      ...createInitialCareerState(),
      coins: 500,
      day: 3,
      fatigue: 20,
      bladeSharpnessPct: 80,
      emergencySharpenCharges: 1,
      activeCoachId: 'sprinter_tech',
      coachContractRacesLeft: 4,
    };

    const warmupRes = applyRaceResult(base, {
      distanceId: '500m',
      stadiumId: 'calgary_oval',
      lapLengthM: 400,
      finishTimeSec: 34.5,
      disqualified: false,
      wonMatchup: true,
      isWarmup: true,
    });
    expect(warmupRes.extra?.coinsEarned).toBe(0);
    expect(warmupRes.extra?.ratingEarned).toBe(0);
    expect(warmupRes.extra?.newlyEarnedBadges).toEqual([]);
    expect(warmupRes.state).toEqual(base);

    const zeroDqRes = applyRaceResult(base, {
      distanceId: '500m',
      stadiumId: 'yard_sshor',
      lapLengthM: 333,
      finishTimeSec: null,
      disqualified: true,
      wonMatchup: false,
      raceDistanceM: 0,
    });
    expect(zeroDqRes.state.day).toBe(3);
    expect(zeroDqRes.state.emergencySharpenCharges).toBe(1);
    expect(zeroDqRes.state.coachContractRacesLeft).toBe(4);
    expect(zeroDqRes.state.fatigue).toBe(20);
    expect(zeroDqRes.state.bladeSharpnessPct).toBe(80);
  });
});

describe('EVSK Evaluator & Timing / Exhibition Gates', () => {
  it('evaluates full EVSK ladder on certified electronic-timing arena', () => {
    const calgary = getStadiumById('calgary_oval');
    const norms = getEvskNormsForStadium(calgary, '500m', 'men')!;

    expect(
      evaluateEvskRank({
        distanceId: '500m',
        category: 'men',
        finishTimeSec: norms[0] + 0.5,
        stadium: calgary,
      })
    ).toMatchObject({
      achievedRank: 'none',
      uncappedRank: 'none',
      wasCappedByArena: false,
      venueClass: 'indoor_highland',
      nextRank: '3_jun',
      deltaToNextSec: 0.5,
    });

    for (let i = 0; i < EVSK_NORMS_TIERS.length; i += 1) {
      const res = evaluateEvskRank({
        distanceId: '500m',
        category: 'men',
        finishTimeSec: norms[i],
        stadium: calgary,
      });
      expect(res.achievedRank).toBe(EVSK_NORMS_TIERS[i]);
      expect(res.wasCappedByArena).toBe(false);
    }
  });

  it('maintains strictly monotonic and properly ordered 4-class EVSK normative tables', () => {
    const distances = ['500m', '1000m', '1500m', '3000m', '5000m', '10000m'] as const;
    const genders = ['men', 'women'] as const;

    for (const cls of EVSK_VENUE_CLASSES) {
      for (const dist of distances) {
        for (const cat of genders) {
          const table = getEvskNormsForClass(cls, dist, cat);
          if (dist === '10000m' && cat === 'women') {
            expect(table).toBeUndefined();
            continue;
          }
          expect(table).toBeDefined();
          expect(table!.length).toBe(EVSK_NORMS_TIERS.length);
          for (let i = 1; i < table!.length; i += 1) {
            expect(table![i]).toBeLessThan(table![i - 1]);
          }
        }
      }
    }

    // Ordering for tiers 0..8 (3_jun .. msmk): indoor_highland < indoor_lowland < outdoor_highland < outdoor_lowland
    for (const dist of distances) {
      for (const cat of genders) {
        if (dist === '10000m' && cat === 'women') continue;
        const ih = EVSK_NORMS_BY_CLASS.indoor_highland[dist][cat]!;
        const il = EVSK_NORMS_BY_CLASS.indoor_lowland[dist][cat]!;
        const oh = EVSK_NORMS_BY_CLASS.outdoor_highland[dist][cat]!;
        const ol = EVSK_NORMS_BY_CLASS.outdoor_lowland[dist][cat]!;
        for (let i = 0; i <= 8; i += 1) {
          expect(ih[i]).toBeLessThan(il[i]);
          expect(il[i]).toBeLessThan(oh[i]);
          expect(oh[i]).toBeLessThan(ol[i]);
        }
        // World record tier (index 9) is identical across all venue classes
        expect(ih[9]).toBe(ol[9]);
      }
    }

    // Same 38.9s men 500m awards different EVSK ranks depending on stadium class
    const vologda = getStadiumById('vologda_lokomotiv');
    const kolomna = getStadiumById('kolomna_center');
    const calgary = getStadiumById('calgary_oval');
    expect(getStadiumEvskClass(vologda)).toBe('outdoor_lowland');
    expect(getStadiumEvskClass(kolomna)).toBe('indoor_lowland');
    expect(getStadiumEvskClass(calgary)).toBe('indoor_highland');
    expect(getStadiumEvskClass(getStadiumById('almaty_medeo'))).toBe('outdoor_highland');

    // Note: vologda_lokomotiv has maxEvskRank: '1_adult', so check uncappedRank for venue table differentiation
    expect(
      evaluateEvskRank({ distanceId: '500m', category: 'men', finishTimeSec: 38.9, stadium: vologda })
        .uncappedRank
    ).toBe('ms');
    expect(
      evaluateEvskRank({ distanceId: '500m', category: 'men', finishTimeSec: 38.9, stadium: kolomna })
        .achievedRank
    ).toBe('kms');
    expect(
      evaluateEvskRank({ distanceId: '500m', category: 'men', finishTimeSec: 38.9, stadium: calgary })
        .achievedRank
    ).toBe('1_adult');
    // Keep EVSK_NORMS_SEC backward-compatible reference pinned to indoor_lowland
    expect(EVSK_NORMS_SEC).toBe(EVSK_NORMS_BY_CLASS.indoor_lowland);
  });

  it('caps manual-timing arenas at 3_adult (yard_sshor) and 2_adult (petrovka_dinamo)', () => {
    const yard = getStadiumById('yard_sshor');
    const yardEval = evaluateEvskRank({
      distanceId: '500m',
      category: 'men',
      finishTimeSec: 34.5,
      stadium: yard,
    });
    expect(yardEval.uncappedRank).toBe('msmk');
    expect(yardEval.achievedRank).toBe('3_adult');
    expect(yardEval.wasCappedByArena).toBe(true);

    const petrovka = getStadiumById('petrovka_dinamo');
    const petrovkaEval = evaluateEvskRank({
      distanceId: '500m',
      category: 'men',
      finishTimeSec: 34.5,
      stadium: petrovka,
    });
    expect(petrovkaEval.uncappedRank).toBe('msmk');
    expect(petrovkaEval.achievedRank).toBe('2_adult');
    expect(petrovkaEval.wasCappedByArena).toBe(true);
  });

  it('treats women 10000m, mass_start, team_pursuit, and DQ as none rank', () => {
    const calgary = getStadiumById('calgary_oval');
    expect(
      evaluateEvskRank({
        distanceId: '10000m',
        category: 'women',
        finishTimeSec: 700,
        stadium: calgary,
      }).achievedRank
    ).toBe('none');

    expect(
      evaluateEvskRank({
        distanceId: '10000m',
        category: 'men',
        finishTimeSec: 760,
        stadium: calgary,
      }).achievedRank
    ).toBe('msmk');

    expect(
      evaluateEvskRank({
        distanceId: 'mass_start',
        category: 'men',
        finishTimeSec: 450,
        stadium: calgary,
      }).achievedRank
    ).toBe('none');

    expect(
      evaluateEvskRank({
        distanceId: 'team_pursuit',
        category: 'women',
        finishTimeSec: 175,
        stadium: calgary,
      }).achievedRank
    ).toBe('none');

    const dqEval = evaluateEvskRank({
      distanceId: '500m',
      category: 'men',
      finishTimeSec: 36,
      stadium: calgary,
      disqualified: true,
    });
    expect(dqEval.achievedRank).toBe('none');
    expect(dqEval.isPersonalBest).toBe(false);
  });
});

describe('Stadiums, Post-Race Rewards & Zustand Store Integration', () => {
  it('enforces stadium unlock requirements and 333-500m track selection bounds', () => {
    const state: CareerState = {
      ...createInitialCareerState(),
      coins: 500,
      currentRank: 'none',
    };
    expect(unlockStadium(state, 'petrovka_dinamo').reason).toBe('rank_too_low');
    expect(selectStadium(state, 'petrovka_dinamo').reason).toBe('stadium_locked');

    const unlocked = unlockStadium({ ...state, currentRank: '3_jun' }, 'petrovka_dinamo');
    expect(unlocked.ok).toBe(true);
    expect(unlocked.state.unlockedStadiumIds).toContain('petrovka_dinamo');
    expect(unlocked.state.selectedTrackLengthM).toBe(450);

    expect(selectTrackLength(unlocked.state, 332).reason).toBe('invalid_track_length');
    expect(selectTrackLength(unlocked.state, 501).reason).toBe('invalid_track_length');
    expect(selectTrackLength(unlocked.state, 375).state.selectedTrackLengthM).toBe(375);
  });

  it('awards tiered EVSK bonuses once, updates PBs, and caps savedGhosts at 20', () => {
    let state: CareerState = {
      ...createInitialCareerState(),
      unlockedStadiumIds: STADIUMS_CONFIG.map((s) => s.id),
      emergencySharpenCharges: 1,
    };

    const first = applyRaceResult(state, {
      distanceId: '500m',
      stadiumId: 'kolomna_center',
      lapLengthM: 400,
      finishTimeSec: 46.5, // beats 3_jun, 2_jun, 1_jun
      disqualified: false,
      wonMatchup: true,
    });
    expect(first.extra?.newlyEarnedBadges).toEqual(['3_jun', '2_jun', '1_jun']);
    expect(first.state.currentRank).toBe('1_jun');
    expect(first.state.emergencySharpenCharges).toBe(0);
    expect(first.state.bladeSharpnessPct).toBeCloseTo(98.4, 2);

    const expectedEvskBonus =
      EVSK_RANKS['3_jun'].coinBonus +
      EVSK_RANKS['2_jun'].coinBonus +
      EVSK_RANKS['1_jun'].coinBonus;
    expect(first.extra?.coinsEarned).toBe(80 + 28 + 25 + expectedEvskBonus);

    // Repeat slower race does not re-award EVSK bonuses
    const second = applyRaceResult(first.state, {
      distanceId: '500m',
      stadiumId: 'kolomna_center',
      lapLengthM: 400,
      finishTimeSec: 48.0,
      disqualified: false,
      wonMatchup: false,
    });
    expect(second.extra?.newlyEarnedBadges).toEqual([]);
    expect(second.extra?.coinsEarned).toBe(80);

    // Cap savedGhosts at 20
    let ghostState = second.state;
    for (let i = 0; i < 24; i += 1) {
      const stId = STADIUMS_CONFIG[i % STADIUMS_CONFIG.length].id;
      const distId = i < 12 ? '500m' : '1000m';
      const g: GhostRun = {
        v: 1,
        playerName: 'Runner',
        stadiumId: stId,
        distanceId: distId,
        lapLengthM: 400,
        finishTimeCs: 4500 + i,
        splitsCs: [4500 + i],
        samples: [10, 10, 10],
      };
      ghostState = applyRaceResult(ghostState, {
        distanceId: distId,
        stadiumId: stId,
        lapLengthM: 400,
        finishTimeSec: 45 + i * 0.01,
        disqualified: false,
        wonMatchup: true,
        ghostRun: g,
      }).state;
    }
    expect(Object.keys(ghostState.savedGhosts).length).toBeLessThanOrEqual(20);
  });

  it('hydrates, persists, claims rewarded once per race, and applies all 5 IAPs idempotently via gameStore', async () => {
    const backing = new Map<string, string>();
    const store1 = createGameStore();
    await store1.getState().hydrate(createMemoryPlatform(backing));
    expect(store1.getState().hydrated).toBe(true);

    const up = store1.getState().upgradeStat('explosiveStart' as AthleteStatKey);
    expect(up.ok).toBe(true);

    store1.getState().recordRaceResult({
      distanceId: '500m',
      stadiumId: 'yard_sshor',
      lapLengthM: 333,
      finishTimeSec: 43.2,
      disqualified: false,
      wonMatchup: true,
    });

    const summary = store1.getState().lastRaceSummary!;
    expect(summary.coinsEarned).toBeGreaterThan(0);
    const coinsBeforeDouble = store1.getState().career.coins;

    const doubled1 = await store1.getState().claimRewarded('double_coins');
    expect(doubled1).toBe(true);
    expect(store1.getState().career.coins).toBe(coinsBeforeDouble + summary.coinsEarned);

    // Must not double twice for the same race
    const doubled2 = await store1.getState().claimRewarded('double_coins');
    expect(doubled2).toBe(false);
    expect(store1.getState().career.coins).toBe(coinsBeforeDouble + summary.coinsEarned);

    // Purchase all 5 IAPs idempotently
    for (const id of [
      'no_ads',
      'junior_pro_pack',
      'second_coach_slot',
      'gold_clap_blades',
      'aero_pro_suit',
    ] as const) {
      const res1 = await store1.getState().purchaseIap(id);
      expect(res1.ok).toBe(true);
    }
    const coinsAfterIaps = store1.getState().career.coins;
    await store1.getState().purchaseIap('junior_pro_pack');
    expect(store1.getState().career.coins).toBe(coinsAfterIaps);
    expect(store1.getState().career.noAdsOwned).toBe(true);
    expect(store1.getState().career.secondCoachSlotUnlocked).toBe(true);
    expect(store1.getState().career.equippedGear.blades).toBe('blades_t4_gold_clap');
    expect(store1.getState().career.equippedGear.suit).toBe('suit_t4_aero_pro');

    await store1.getState().persist(true);

    // Re-hydrate into a fresh store instance
    const store2 = createGameStore();
    await store2.getState().hydrate(createMemoryPlatform(backing));
    expect(store2.getState().career.stats.explosiveStart).toBe(2);
    expect(store2.getState().career.noAdsOwned).toBe(true);
    expect(store2.getState().career.coins).toBe(coinsAfterIaps);
    expect(store2.getState().career.personalBests['500m']?.timeSec).toBe(43.2);
  });

  it('sanitizes bogus enum/config IDs in sanitizeCareerState without downstream crashes', () => {
    const fallback = createInitialCareerState();
    const corrupt = {
      version: 1,
      currentRank: 'bogus_rank',
      selectedDistanceId: 'bogus_dist',
      selectedStadiumId: 'kolomna_center', // valid ID, but NOT in unlockedStadiumIds
      unlockedStadiumIds: ['bogus_arena'],
      activeCoachId: 'bogus_coach',
      assistantCoachId: 'bogus_asst',
      equippedGear: {
        blades: 'boots_t1_club', // wrong slot!
        boots: 'nonexistent_boot',
        suit: 'suit_t2_windshell',
        visor: '',
      },
      ownedGearIds: ['bogus_gear'],
      earnedEvskBadges: ['bogus_badge', 'none', '3_jun'],
    };

    const sanitized = sanitizeCareerState(corrupt, fallback);
    expect(sanitized.currentRank).toBe(fallback.currentRank);
    expect(sanitized.selectedDistanceId).toBe(fallback.selectedDistanceId);
    expect(sanitized.unlockedStadiumIds).toEqual(['yard_sshor']);
    expect(sanitized.selectedStadiumId).toBe(fallback.selectedStadiumId);
    expect(sanitized.activeCoachId).toBe(fallback.activeCoachId);
    expect(sanitized.assistantCoachId).toBeNull();
    expect(sanitized.equippedGear).toEqual({
      blades: fallback.equippedGear.blades,
      boots: fallback.equippedGear.boots,
      suit: 'suit_t2_windshell',
      visor: fallback.equippedGear.visor,
    });
    expect(sanitized.ownedGearIds).toEqual(fallback.ownedGearIds);
    expect(sanitized.earnedEvskBadges).toEqual(['3_jun']);

    // Downstream operations must not throw
    expect(compareEvskRanks(sanitized.currentRank, '3_jun')).toBeLessThan(0);
    const geo = computeTrackGeometry(sanitized.selectedTrackLengthM);
    const layout = computeDistanceRaceLayout(geo, sanitized.selectedDistanceId, sanitized.category);
    expect(layout.totalLaps).toBeGreaterThanOrEqual(1);
    const outcome = applyRaceResult(sanitized, {
      distanceId: sanitized.selectedDistanceId,
      stadiumId: sanitized.selectedStadiumId,
      lapLengthM: sanitized.selectedTrackLengthM,
      finishTimeSec: 48.5,
      disqualified: false,
      wonMatchup: true,
    });
    expect(outcome.ok).toBe(true);
  });

  it('handles applyRaceResult DQ (DNS vs mid-race) and assistant coach removal/replacement/promotion', () => {
    const base: CareerState = {
      ...createInitialCareerState(),
      coins: 1500,
      secondCoachSlotUnlocked: true,
      activeCoachId: 'veteran_mentor',
      coachContractRacesLeft: 4,
      fatigue: 20,
      bladeSharpnessPct: 90,
    };

    // 1. DNS DQ (false start before starting): 0 wear, 0 fatigue, contract/day untouched, PBs/ghosts untouched
    const dnsDq = applyRaceResult(base, {
      distanceId: '500m',
      stadiumId: 'yard_sshor',
      lapLengthM: 333,
      finishTimeSec: null,
      disqualified: true,
      wonMatchup: false,
    });
    expect(dnsDq.state.bladeSharpnessPct).toBe(90);
    expect(dnsDq.state.fatigue).toBe(20);
    expect(dnsDq.state.coachContractRacesLeft).toBe(4);
    expect(dnsDq.extra?.coinsEarned).toBe(0);
    expect(dnsDq.state.personalBests).toEqual({});
    expect(dnsDq.state.savedGhosts).toEqual({});

    // 2. Mid-race DQ (raceDistanceM > 0): blade wear & fatigue apply, PBs untouched
    const midDq = applyRaceResult(base, {
      distanceId: '500m',
      stadiumId: 'yard_sshor',
      lapLengthM: 333,
      finishTimeSec: null,
      disqualified: true,
      wonMatchup: false,
      raceDistanceM: 500,
    });
    expect(midDq.state.bladeSharpnessPct).toBeCloseTo(90 - 1.6, 2);
    expect(midDq.state.fatigue).toBeGreaterThan(20);
    expect(midDq.state.coachContractRacesLeft).toBe(3);
    expect(midDq.extra?.coinsEarned).toBe(0);
    expect(midDq.state.personalBests).toEqual({});

    // 3. Assistant coach assignment, replacement fee, removal (null), and promotion via hireHeadCoach
    const asst1 = assignAssistantCoach(base, 'sprinter_tech');
    expect(asst1.ok).toBe(true);
    expect(asst1.extra?.costCoins).toBe(COACHES_CONFIG.sprinter_tech.contractFeeCoins);

    // Replacement charges new coach's fee
    const asst2 = assignAssistantCoach(asst1.state, 'biomechanic');
    expect(asst2.ok).toBe(true);
    expect(asst2.extra?.costCoins).toBe(COACHES_CONFIG.biomechanic.contractFeeCoins);
    expect(asst2.state.coins).toBe(
      base.coins -
        COACHES_CONFIG.sprinter_tech.contractFeeCoins -
        COACHES_CONFIG.biomechanic.contractFeeCoins
    );

    // Promote current assistant to head coach -> clears matching assistantCoachId
    const promoted = hireHeadCoach(asst2.state, 'biomechanic');
    expect(promoted.ok).toBe(true);
    expect(promoted.state.activeCoachId).toBe('biomechanic');
    expect(promoted.state.assistantCoachId).toBeNull();

    // Assign and then remove assistant with null
    const reAssigned = assignAssistantCoach(promoted.state, 'stayer_strategist');
    expect(reAssigned.ok).toBe(true);
    const removed = assignAssistantCoach(reAssigned.state, null);
    expect(removed.ok).toBe(true);
    expect(removed.state.assistantCoachId).toBeNull();
    expect(removed.extra?.costCoins).toBe(0);
  });

  it('strips arrays, prototype keys, and malformed inner entries in sanitizeCareerState without PB lockout', () => {
    const fallback = createInitialCareerState();

    // 1. Arrays for map fields must sanitize to {} (never {'0': 'corrupt'})
    const arraySanitized = sanitizeCareerState(
      {
        version: 1,
        personalBests: ['corrupt'],
        stadiumRecords: ['corrupt'],
        savedGhosts: ['corrupt'],
      },
      fallback
    );
    expect(arraySanitized.personalBests).toEqual({});
    expect(arraySanitized.stadiumRecords).toEqual({});
    expect(arraySanitized.savedGhosts).toEqual({});

    // 2. Malformed inner entries across personalBests, stadiumRecords, and savedGhosts
    const validGhost: GhostRun = {
      v: 1,
      playerName: 'ValidSkater',
      stadiumId: 'kolomna_center',
      distanceId: '1000m',
      lapLengthM: 400,
      finishTimeCs: 7850,
      splitsCs: [3800, 7850],
      samples: [60, 65, 64],
    };

    const corruptInnerJson = JSON.stringify({
      version: 1,
      unlockedStadiumIds: ['yard_sshor', 'kolomna_center'],
      personalBests: {
        '500m': {
          timeSec: 'bad',
          stadiumId: 'yard_sshor',
          lapLengthM: 333,
          achievedAt: 100,
          evskRank: '3_jun',
        },
        '1000m': {
          timeSec: 81.2,
          stadiumId: 'yard_sshor',
          lapLengthM: 333,
          achievedAt: 200,
          evskRank: 'bogus_rank',
        },
        '1500m': 'not_an_object',
        '3000m': {
          timeSec: 250.5,
          stadiumId: 'kolomna_center',
          lapLengthM: 400,
          achievedAt: 300,
          evskRank: '2_adult',
        },
        bogus_dist: {
          timeSec: 40.0,
          stadiumId: 'yard_sshor',
          lapLengthM: 333,
          achievedAt: 100,
          evskRank: '1_adult',
        },
        toString: {
          timeSec: 40.0,
          stadiumId: 'yard_sshor',
          lapLengthM: 333,
          achievedAt: 100,
          evskRank: '1_adult',
        },
      },
      stadiumRecords: {
        yard_sshor: ['corrupt'],
        kolomna_center: {
          '500m': 'not_a_number',
          '1000m': -12,
          '1500m': Number.NaN,
          '3000m': 250.5,
          toString: 10,
        },
        bogus_stadium: { '500m': 40.0 },
      },
      savedGhosts: {
        'yard_sshor:500m': { playerName: 'MissingArrays' },
        'yard_sshor:1000m': {
          v: 1,
          playerName: 'ProtoGhost',
          stadiumId: 'yard_sshor',
          distanceId: 'toString',
          lapLengthM: 333,
          finishTimeCs: 4500,
          splitsCs: [4500],
          samples: [50],
        },
        'yard_sshor:1500m': {
          v: 1,
          playerName: 'EmptySamples',
          stadiumId: 'yard_sshor',
          distanceId: '1500m',
          lapLengthM: 333,
          finishTimeCs: 12000,
          splitsCs: [12000],
          samples: [],
        },
        toString: validGhost,
        'wrong:key': validGhost,
        'kolomna_center:1000m': validGhost,
      },
    });

    const sanitized = sanitizeCareerState(JSON.parse(corruptInnerJson), fallback);
    expect(Object.keys(sanitized.personalBests)).toEqual(['3000m']);
    expect(sanitized.personalBests['3000m']?.evskRank).toBe('2_adult');
    expect(sanitized.stadiumRecords).toEqual({
      kolomna_center: { '3000m': 250.5 },
    });
    expect(Object.keys(sanitized.savedGhosts)).toEqual(['kolomna_center:1000m']);
    expect(sanitized.savedGhosts['kolomna_center:1000m']).toEqual(validGhost);

    // Stripped corrupt 500m PB must NOT lock out future personal bests
    const raceRes = applyRaceResult(sanitized, {
      distanceId: '500m',
      stadiumId: 'yard_sshor',
      lapLengthM: 333,
      finishTimeSec: 45.0,
      disqualified: false,
      wonMatchup: true,
    });
    expect(raceRes.ok).toBe(true);
    expect(raceRes.extra?.evsk.isPersonalBest).toBe(true);
    expect(raceRes.state.personalBests['500m']?.timeSec).toBe(45);
  });
});

// Keep helper exported/referenced cleanly if needed
void createMemoryStorageMock;
