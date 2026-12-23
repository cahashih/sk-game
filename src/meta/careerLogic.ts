import {
  ATHLETE_STATS_CONFIG,
  STAT_MAX_LEVEL,
  getStatUpgradeCost,
  getStatXpThreshold,
} from '../config/athlete';
import {
  BLADE_SHARPNESS_WEAR_PER_KM,
  EMERGENCY_SHARPEN_GLIDE_BONUS,
} from '../config/balance';
import { COACHES_CONFIG, getCoachById } from '../config/coaches';
import { DISTANCES_CONFIG } from '../config/distances';
import {
  BEND_TUNE_COST_COINS,
  BLADE_BEND_PRESETS,
  BLADE_SHARPNESS_MAX,
  BLADE_SHARPNESS_MIN,
  GEAR_SLOTS,
  SHARPEN_COST_COINS,
  getEquipmentById,
} from '../config/equipment';
import {
  EVSK_NORMS_TIERS,
  EVSK_RANKS,
  compareEvskRanks,
  getEvskNormsForStadium,
  getStadiumEffectiveMaxRank,
  getStadiumEvskClass,
  minEvskRank,
} from '../config/evsk';
import { IAP_PRODUCTS } from '../config/shop';
import { STADIUMS_CONFIG, getStadiumById } from '../config/stadiums';
import { isValidTrackLength } from '../config/tracks';
import {
  FATIGUE_MAX,
  FATIGUE_MIN,
  FATIGUE_WARNING_THRESHOLD,
  FORM_MAX,
  FORM_MIN,
  RACE_FATIGUE_DELTA_BASE,
  REST_RECOVERY_CONFIG,
  TRAINING_CAMPS,
} from '../config/training';
import type {
  AthleteStatKey,
  BladeBendPreset,
  CareerState,
  CoachArchetypeId,
  CoachConfig,
  DistanceId,
  EvskEvaluationResult,
  EvskRankId,
  GhostRun,
  IapProductId,
  SkaterCategory,
  SkaterProfile,
  StadiumConfig,
  TrainingCampId,
} from '../types/domain';

export type MetaActionReason =
  | 'insufficient_coins'
  | 'max_level'
  | 'too_fatigued'
  | 'already_owned'
  | 'not_owned'
  | 'premium_iap_only'
  | 'rank_too_low'
  | 'already_sharp'
  | 'same_bend'
  | 'second_slot_locked'
  | 'duplicate_coach'
  | 'stadium_locked'
  | 'invalid_track_length'
  | 'unknown_item';

export interface MetaActionResult<TExtra = Record<string, never>> {
  ok: boolean;
  reason?: MetaActionReason;
  state: CareerState;
  extra?: TExtra;
}

export interface RaceOutcomeInput {
  distanceId: DistanceId;
  stadiumId: string;
  lapLengthM: number;
  finishTimeSec: number | null;
  disqualified: boolean;
  wonMatchup: boolean;
  raceDistanceM?: number;
  ghostRun?: GhostRun | null;
  achievedAt?: number;
  isWarmup?: boolean;
}

export interface RaceOutcomeExtra {
  coinsEarned: number;
  ratingEarned: number;
  evsk: EvskEvaluationResult;
  newlyEarnedBadges: EvskRankId[];
  bladeWearPct: number;
  highFatigueWarning: boolean;
  coachExpiredToDefault: boolean;
}

const MAX_SAVED_GHOSTS = 20;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function isHighFatigue(fatigue: number): boolean {
  return fatigue > FATIGUE_WARNING_THRESHOLD;
}

export function getActiveCoaches(state: CareerState): CoachConfig[] {
  const coaches: CoachConfig[] = [getCoachById(state.activeCoachId)];
  if (
    state.secondCoachSlotUnlocked &&
    state.assistantCoachId &&
    state.assistantCoachId !== state.activeCoachId
  ) {
    coaches.push(getCoachById(state.assistantCoachId));
  }
  return coaches;
}

export function getStatUpgradeDiscountRatio(state: CareerState, stat: AthleteStatKey): number {
  const raw = getActiveCoaches(state).reduce((sum, coach) => {
    return coach.upgradeDiscountStats.includes(stat) ? sum + coach.upgradeDiscountRatio : sum;
  }, 0);
  return clamp(roundTo(raw, 4), 0, 0.5);
}

export function getEffectiveAthleteStats(state: CareerState): Record<AthleteStatKey, number> {
  const coaches = getActiveCoaches(state);
  const result = {} as Record<AthleteStatKey, number>;

  for (const meta of ATHLETE_STATS_CONFIG) {
    let val = state.stats[meta.id] ?? 1;
    coaches.forEach((coach, idx) => {
      const mult = coach.statMultipliers[meta.id];
      if (typeof mult === 'number' && Number.isFinite(mult)) {
        val *= idx === 0 ? mult : 1 + (mult - 1) * 0.5;
      }
    });
    result[meta.id] = roundTo(val, 4);
  }

  return result;
}

export function isBladeTuningFree(state: CareerState): boolean {
  return getActiveCoaches(state).some((coach) => coach.bladeTuningFree);
}

export function getCampXpMultiplier(state: CareerState): number {
  const bonus = getActiveCoaches(state).reduce((sum, coach) => sum + coach.campXpBonusRatio, 0);
  return roundTo(1 + bonus, 4);
}

export function getRestRecoveryBonus(state: CareerState): number {
  return getActiveCoaches(state).reduce((sum, coach) => sum + coach.fatigueRecoveryBonus, 0);
}

export function getTotalGearBonuses(state: CareerState): SkaterProfile['gearMultipliers'] {
  let glideBonus = 0;
  let curveGripBonus = 0;
  let aeroBonus = 0;
  let pushBonus = 0;

  for (const slot of GEAR_SLOTS) {
    const item = getEquipmentById(state.equippedGear[slot]);
    if (!item) continue;
    glideBonus += item.glideBonus;
    curveGripBonus += item.curveGripBonus;
    aeroBonus += item.aeroBonus;
    pushBonus += item.pushBonus;
  }

  if (state.emergencySharpenCharges > 0) {
    glideBonus += EMERGENCY_SHARPEN_GLIDE_BONUS;
  }

  return {
    glideBonus: roundTo(glideBonus, 4),
    curveGripBonus: roundTo(curveGripBonus, 4),
    aeroBonus: roundTo(aeroBonus, 4),
    pushBonus: roundTo(pushBonus, 4),
  };
}

export function getRecommendedBladeBend(stadium: StadiumConfig): BladeBendPreset {
  return stadium.iceHardness;
}

export function isBladeBendMatched(bladeBend: BladeBendPreset, stadium: StadiumConfig): boolean {
  return bladeBend === stadium.iceHardness;
}

export function buildPlayerSkaterProfile(
  state: CareerState,
  _stadium?: StadiumConfig
): SkaterProfile {
  return {
    id: 'player',
    name: state.playerName || 'Skater',
    faceId: state.faces?.[state.category] ?? 0,
    category: state.category,
    // Pass base stats because src/engine/raceSimulation.ts applies coach multipliers via computeEffectiveModifiers.
    stats: { ...state.stats },
    form: state.form,
    fatigue: state.fatigue,
    bladeSharpnessPct: state.bladeSharpnessPct,
    bladeBend: state.bladeBend,
    gearMultipliers: getTotalGearBonuses(state),
  };
}

export function upgradeAthleteStat(
  state: CareerState,
  stat: AthleteStatKey
): MetaActionResult<{ costCoins: number; newLevel: number }> {
  const current = state.stats[stat];
  if (typeof current !== 'number') {
    return { ok: false, reason: 'unknown_item', state };
  }
  if (current >= STAT_MAX_LEVEL) {
    return { ok: false, reason: 'max_level', state };
  }

  const discount = getStatUpgradeDiscountRatio(state, stat);
  const cost = getStatUpgradeCost(current, discount);
  if (state.coins < cost) {
    return { ok: false, reason: 'insufficient_coins', state };
  }

  const nextLevel = current + 1;
  return {
    ok: true,
    state: {
      ...state,
      coins: state.coins - cost,
      stats: {
        ...state.stats,
        [stat]: nextLevel,
      },
    },
    extra: {
      costCoins: cost,
      newLevel: nextLevel,
    },
  };
}

export function applyTrainingCamp(
  state: CareerState,
  campId: TrainingCampId
): MetaActionResult<{
  xpGain: number;
  leveledUpStats: AthleteStatKey[];
  highFatigueWarning: boolean;
}> {
  const camp = TRAINING_CAMPS[campId];
  if (!camp) {
    return { ok: false, reason: 'unknown_item', state };
  }
  if (state.fatigue >= FATIGUE_MAX) {
    return { ok: false, reason: 'too_fatigued', state };
  }
  if (state.coins < camp.costCoins) {
    return { ok: false, reason: 'insufficient_coins', state };
  }

  const xpGain = Math.round(camp.statXpGain * getCampXpMultiplier(state));
  const nextStats = { ...state.stats };
  const nextXp = { ...state.statXp };
  const leveledUpStats: AthleteStatKey[] = [];

  for (const stat of camp.primaryStats) {
    if (nextStats[stat] >= STAT_MAX_LEVEL) {
      nextXp[stat] = 0;
      continue;
    }
    let xp = (nextXp[stat] ?? 0) + xpGain;
    let level = nextStats[stat];
    while (level < STAT_MAX_LEVEL) {
      const threshold = getStatXpThreshold(level);
      if (xp < threshold) break;
      xp -= threshold;
      level += 1;
      leveledUpStats.push(stat);
    }
    if (level >= STAT_MAX_LEVEL) {
      level = STAT_MAX_LEVEL;
      xp = 0;
    }
    nextStats[stat] = level;
    nextXp[stat] = xp;
  }

  const nextForm = clamp(state.form + camp.formDelta, FORM_MIN, FORM_MAX);
  const nextFatigue = clamp(state.fatigue + camp.fatigueDelta, FATIGUE_MIN, FATIGUE_MAX);

  return {
    ok: true,
    state: {
      ...state,
      coins: state.coins - camp.costCoins,
      day: state.day + 1,
      stats: nextStats,
      statXp: nextXp,
      form: nextForm,
      fatigue: nextFatigue,
    },
    extra: {
      xpGain,
      leveledUpStats,
      highFatigueWarning: isHighFatigue(nextFatigue),
    },
  };
}

export function applyRestRecovery(
  state: CareerState
): MetaActionResult<{ fatigueDropped: number; highFatigueWarning: boolean }> {
  const totalDrop = REST_RECOVERY_CONFIG.fatigueDrop + getRestRecoveryBonus(state);
  const nextFatigue = clamp(state.fatigue - totalDrop, FATIGUE_MIN, FATIGUE_MAX);
  const nextForm = clamp(state.form + REST_RECOVERY_CONFIG.formDelta, FORM_MIN, FORM_MAX);

  return {
    ok: true,
    state: {
      ...state,
      day: state.day + REST_RECOVERY_CONFIG.dayAdvance,
      fatigue: nextFatigue,
      form: nextForm,
    },
    extra: {
      fatigueDropped: state.fatigue - nextFatigue,
      highFatigueWarning: isHighFatigue(nextFatigue),
    },
  };
}

export function applyInstantRecoveryReward(
  state: CareerState
): MetaActionResult<{ fatigueDropped: number; highFatigueWarning: boolean }> {
  const nextFatigue = clamp(state.fatigue - 50, FATIGUE_MIN, FATIGUE_MAX);
  return {
    ok: true,
    state: {
      ...state,
      fatigue: nextFatigue,
    },
    extra: {
      fatigueDropped: state.fatigue - nextFatigue,
      highFatigueWarning: isHighFatigue(nextFatigue),
    },
  };
}

export function purchaseGearWithCoins(
  state: CareerState,
  itemId: string,
  options?: { autoEquip?: boolean }
): MetaActionResult<{ itemId: string; costCoins: number }> {
  const item = getEquipmentById(itemId);
  if (!item) {
    return { ok: false, reason: 'unknown_item', state };
  }
  if (item.isPremiumCosmetic === true) {
    return { ok: false, reason: 'premium_iap_only', state };
  }
  if (state.ownedGearIds.includes(itemId)) {
    return { ok: false, reason: 'already_owned', state };
  }
  if (compareEvskRanks(state.currentRank, item.requiredRank) < 0) {
    return { ok: false, reason: 'rank_too_low', state };
  }
  if (state.coins < item.costCoins) {
    return { ok: false, reason: 'insufficient_coins', state };
  }

  const autoEquip = options?.autoEquip !== false;
  return {
    ok: true,
    state: {
      ...state,
      coins: state.coins - item.costCoins,
      ownedGearIds: [...state.ownedGearIds, itemId],
      equippedGear: autoEquip
        ? {
            ...state.equippedGear,
            [item.slot]: itemId,
          }
        : state.equippedGear,
    },
    extra: {
      itemId,
      costCoins: item.costCoins,
    },
  };
}

export function equipGear(
  state: CareerState,
  itemId: string
): MetaActionResult<{ itemId: string }> {
  const item = getEquipmentById(itemId);
  if (!item) {
    return { ok: false, reason: 'unknown_item', state };
  }
  if (!state.ownedGearIds.includes(itemId)) {
    return { ok: false, reason: 'not_owned', state };
  }

  return {
    ok: true,
    state: {
      ...state,
      equippedGear: {
        ...state.equippedGear,
        [item.slot]: itemId,
      },
    },
    extra: { itemId },
  };
}

export function computeBladeWearPct(distanceMeters: number): number {
  if (!Number.isFinite(distanceMeters) || distanceMeters <= 0) return 0;
  return roundTo((distanceMeters / 1000) * BLADE_SHARPNESS_WEAR_PER_KM, 2);
}

export function sharpenBlades(state: CareerState): MetaActionResult<{ costCoins: number }> {
  if (state.bladeSharpnessPct >= BLADE_SHARPNESS_MAX) {
    return { ok: false, reason: 'already_sharp', state };
  }
  if (state.coins < SHARPEN_COST_COINS) {
    return { ok: false, reason: 'insufficient_coins', state };
  }

  return {
    ok: true,
    state: {
      ...state,
      coins: state.coins - SHARPEN_COST_COINS,
      bladeSharpnessPct: BLADE_SHARPNESS_MAX,
    },
    extra: { costCoins: SHARPEN_COST_COINS },
  };
}

export function applyEmergencySharpenReward(
  state: CareerState
): MetaActionResult<{ emergencySharpenCharges: number }> {
  const nextCharges = state.emergencySharpenCharges + 1;
  return {
    ok: true,
    state: {
      ...state,
      bladeSharpnessPct: BLADE_SHARPNESS_MAX,
      emergencySharpenCharges: nextCharges,
    },
    extra: { emergencySharpenCharges: nextCharges },
  };
}

export function tuneBladeBend(
  state: CareerState,
  bend: BladeBendPreset
): MetaActionResult<{ bend: BladeBendPreset; costCoins: number }> {
  if (!BLADE_BEND_PRESETS.includes(bend)) {
    return { ok: false, reason: 'unknown_item', state };
  }
  if (state.bladeBend === bend) {
    return { ok: false, reason: 'same_bend', state };
  }

  const cost = isBladeTuningFree(state) ? 0 : BEND_TUNE_COST_COINS;
  if (state.coins < cost) {
    return { ok: false, reason: 'insufficient_coins', state };
  }

  return {
    ok: true,
    state: {
      ...state,
      coins: state.coins - cost,
      bladeBend: bend,
    },
    extra: { bend, costCoins: cost },
  };
}

export function hireHeadCoach(
  state: CareerState,
  coachId: CoachArchetypeId
): MetaActionResult<{ coachId: CoachArchetypeId; costCoins: number }> {
  const coach = COACHES_CONFIG[coachId];
  if (!coach) {
    return { ok: false, reason: 'unknown_item', state };
  }

  if (state.activeCoachId === coachId && state.coachContractRacesLeft > 0) {
    return {
      ok: true,
      state,
      extra: { coachId, costCoins: 0 },
    };
  }

  if (state.coins < coach.contractFeeCoins) {
    return { ok: false, reason: 'insufficient_coins', state };
  }

  return {
    ok: true,
    state: {
      ...state,
      coins: state.coins - coach.contractFeeCoins,
      activeCoachId: coachId,
      assistantCoachId: state.assistantCoachId === coachId ? null : state.assistantCoachId,
      coachContractRacesLeft: coach.contractRaces,
    },
    extra: { coachId, costCoins: coach.contractFeeCoins },
  };
}

export function assignAssistantCoach(
  state: CareerState,
  coachId: CoachArchetypeId | null
): MetaActionResult<{ assistantCoachId: CoachArchetypeId | null; costCoins: number }> {
  if (coachId === null) {
    return {
      ok: true,
      state: {
        ...state,
        assistantCoachId: null,
      },
      extra: { assistantCoachId: null, costCoins: 0 },
    };
  }

  if (!state.secondCoachSlotUnlocked) {
    return { ok: false, reason: 'second_slot_locked', state };
  }
  if (coachId === state.activeCoachId) {
    return { ok: false, reason: 'duplicate_coach', state };
  }

  const coach = COACHES_CONFIG[coachId];
  if (!coach) {
    return { ok: false, reason: 'unknown_item', state };
  }

  if (state.assistantCoachId === coachId) {
    return {
      ok: true,
      state,
      extra: { assistantCoachId: coachId, costCoins: 0 },
    };
  }

  if (state.coins < coach.contractFeeCoins) {
    return { ok: false, reason: 'insufficient_coins', state };
  }

  return {
    ok: true,
    state: {
      ...state,
      coins: state.coins - coach.contractFeeCoins,
      assistantCoachId: coachId,
    },
    extra: { assistantCoachId: coachId, costCoins: coach.contractFeeCoins },
  };
}

export function evaluateEvskRank(params: {
  distanceId: DistanceId;
  category: SkaterCategory;
  finishTimeSec: number;
  stadium: StadiumConfig;
  disqualified?: boolean;
  previousPersonalBestSec?: number | null;
}): EvskEvaluationResult {
  const { distanceId, category, finishTimeSec, stadium, disqualified = false, previousPersonalBestSec } =
    params;

  const validTime = !disqualified && Number.isFinite(finishTimeSec) && finishTimeSec > 0;
  const isPersonalBest =
    validTime && (previousPersonalBestSec == null || finishTimeSec < previousPersonalBestSec);

  const distCfg = DISTANCES_CONFIG[distanceId];
  const venueClass = getStadiumEvskClass(stadium);
  const norms = getEvskNormsForStadium(stadium, distanceId, category);

  if (!validTime || !distCfg || !distCfg.officialEvskCategories.includes(category) || !norms) {
    return {
      achievedRank: 'none',
      uncappedRank: 'none',
      wasCappedByArena: false,
      isPersonalBest,
      nextRank: null,
      deltaToNextSec: null,
      venueClass,
    };
  }

  let uncappedIndex = -1;
  for (let i = norms.length - 1; i >= 0; i -= 1) {
    if (finishTimeSec <= norms[i]) {
      uncappedIndex = i;
      break;
    }
  }

  const uncappedRank: EvskRankId = uncappedIndex >= 0 ? EVSK_NORMS_TIERS[uncappedIndex] : 'none';
  const arenaCap = getStadiumEffectiveMaxRank(stadium);
  const achievedRank = minEvskRank(uncappedRank, arenaCap);
  const wasCappedByArena = compareEvskRanks(uncappedRank, achievedRank) > 0;

  const nextTierIndex = uncappedIndex + 1;
  if (nextTierIndex < EVSK_NORMS_TIERS.length) {
    const nextRank = EVSK_NORMS_TIERS[nextTierIndex];
    const deltaToNextSec = roundTo(Math.max(0, finishTimeSec - norms[nextTierIndex]), 2);
    return {
      achievedRank,
      uncappedRank,
      wasCappedByArena,
      isPersonalBest,
      nextRank,
      deltaToNextSec,
      venueClass,
    };
  }

  return {
    achievedRank,
    uncappedRank,
    wasCappedByArena,
    isPersonalBest,
    nextRank: null,
    deltaToNextSec: null,
    venueClass,
  };
}

export function unlockStadium(
  state: CareerState,
  stadiumId: string
): MetaActionResult<{ stadiumId: string; costCoins: number }> {
  const stadium = STADIUMS_CONFIG.find((s) => s.id === stadiumId);
  if (!stadium) {
    return { ok: false, reason: 'unknown_item', state };
  }
  if (state.unlockedStadiumIds.includes(stadiumId)) {
    return { ok: false, reason: 'already_owned', state };
  }
  if (compareEvskRanks(state.currentRank, stadium.requiredRank) < 0) {
    return { ok: false, reason: 'rank_too_low', state };
  }
  if (state.coins < stadium.unlockCostCoins) {
    return { ok: false, reason: 'insufficient_coins', state };
  }

  return {
    ok: true,
    state: {
      ...state,
      coins: state.coins - stadium.unlockCostCoins,
      unlockedStadiumIds: [...state.unlockedStadiumIds, stadiumId],
      selectedStadiumId: stadiumId,
      selectedTrackLengthM: stadium.lapLengthM,
    },
    extra: {
      stadiumId,
      costCoins: stadium.unlockCostCoins,
    },
  };
}

export function selectStadium(
  state: CareerState,
  stadiumId: string
): MetaActionResult<{ stadiumId: string; trackLengthM: number }> {
  const stadium = STADIUMS_CONFIG.find((s) => s.id === stadiumId);
  if (!stadium) {
    return { ok: false, reason: 'unknown_item', state };
  }
  if (!state.unlockedStadiumIds.includes(stadiumId)) {
    return { ok: false, reason: 'stadium_locked', state };
  }

  const nextTrackLengthM = stadium.availableTrackLengthsM.includes(state.selectedTrackLengthM)
    ? state.selectedTrackLengthM
    : stadium.lapLengthM;

  return {
    ok: true,
    state: {
      ...state,
      selectedStadiumId: stadiumId,
      selectedTrackLengthM: nextTrackLengthM,
    },
    extra: {
      stadiumId,
      trackLengthM: nextTrackLengthM,
    },
  };
}

export function selectTrackLength(
  state: CareerState,
  lapLengthM: number
): MetaActionResult<{ trackLengthM: number }> {
  if (!isValidTrackLength(lapLengthM)) {
    return { ok: false, reason: 'invalid_track_length', state };
  }
  const rounded = Math.round(lapLengthM);
  return {
    ok: true,
    state: {
      ...state,
      selectedTrackLengthM: rounded,
    },
    extra: { trackLengthM: rounded },
  };
}

export function applyRaceResult(
  state: CareerState,
  input: RaceOutcomeInput
): MetaActionResult<RaceOutcomeExtra> {
  const stadium = getStadiumById(input.stadiumId);
  const distCfg = DISTANCES_CONFIG[input.distanceId];
  const nominalDistanceM =
    state.category === 'men' ? distCfg.nominalMetersMen : distCfg.nominalMetersWomen;

  const didNotStart = input.disqualified && (!input.finishTimeSec || input.finishTimeSec <= 0);
  const actualDistanceM = input.raceDistanceM ?? (didNotStart ? 0 : nominalDistanceM);

  const previousPersonalBestSec = state.personalBests[input.distanceId]?.timeSec ?? null;
  const evsk = evaluateEvskRank({
    distanceId: input.distanceId,
    category: state.category,
    finishTimeSec: input.finishTimeSec ?? 0,
    stadium,
    disqualified: input.disqualified,
    previousPersonalBestSec,
  });

  // Warmup races are strictly practice runs: show EVSK feedback without mutating career state.
  if (input.isWarmup) {
    return {
      ok: true,
      state,
      extra: {
        coinsEarned: 0,
        ratingEarned: 0,
        evsk,
        newlyEarnedBadges: [],
        bladeWearPct: 0,
        highFatigueWarning: isHighFatigue(state.fatigue),
        coachExpiredToDefault: false,
      },
    };
  }

  const zeroMeterRun = actualDistanceM <= 0;
  const bladeWearPct = zeroMeterRun ? 0 : computeBladeWearPct(actualDistanceM);
  const nextSharpnessPct = clamp(
    roundTo(state.bladeSharpnessPct - bladeWearPct, 2),
    BLADE_SHARPNESS_MIN,
    BLADE_SHARPNESS_MAX
  );
  const nextEmergencyCharges = zeroMeterRun
    ? state.emergencySharpenCharges
    : state.emergencySharpenCharges > 0
      ? state.emergencySharpenCharges - 1
      : 0;

  const raceFatigueDelta = zeroMeterRun
    ? 0
    : Math.round(RACE_FATIGUE_DELTA_BASE * (actualDistanceM >= 3000 ? 1.4 : 1));
  const nextFatigue = clamp(state.fatigue + raceFatigueDelta, FATIGUE_MIN, FATIGUE_MAX);

  const remainingRaces = zeroMeterRun
    ? state.coachContractRacesLeft
    : state.coachContractRacesLeft - 1;
  const coachExpiredToDefault =
    !zeroMeterRun && remainingRaces <= 0 && state.activeCoachId !== 'veteran_mentor';
  const nextActiveCoachId: CoachArchetypeId =
    !zeroMeterRun && remainingRaces <= 0 ? 'veteran_mentor' : state.activeCoachId;
  const nextContractRacesLeft =
    !zeroMeterRun && remainingRaces <= 0
      ? COACHES_CONFIG.veteran_mentor.contractRaces
      : remainingRaces;
  const nextAssistantCoachId =
    state.assistantCoachId === nextActiveCoachId ? null : state.assistantCoachId;

  let coinsEarned = 0;
  let ratingEarned = 0;
  const newlyEarnedBadges: EvskRankId[] = [];
  const nextBadges = [...state.earnedEvskBadges];
  let nextRank = state.currentRank;
  const nextPersonalBests = { ...state.personalBests };
  const nextStadiumRecords = { ...state.stadiumRecords };
  const nextSavedGhosts = { ...state.savedGhosts };

  if (!input.disqualified && input.finishTimeSec != null && input.finishTimeSec > 0) {
    coinsEarned =
      distCfg.baseCoinReward +
      (input.wonMatchup ? Math.round(distCfg.baseCoinReward * 0.35) : 0) +
      (evsk.isPersonalBest ? 25 : 0);
    ratingEarned = distCfg.baseRatingReward + (input.wonMatchup ? 10 : 0);

    if (evsk.achievedRank !== 'none') {
      for (const tier of EVSK_NORMS_TIERS) {
        if (compareEvskRanks(tier, evsk.achievedRank) <= 0 && !nextBadges.includes(tier)) {
          coinsEarned += EVSK_RANKS[tier].coinBonus;
          ratingEarned += EVSK_RANKS[tier].ratingBonus;
          nextBadges.push(tier);
          newlyEarnedBadges.push(tier);
        }
      }
      if (compareEvskRanks(evsk.achievedRank, nextRank) > 0) {
        nextRank = evsk.achievedRank;
      }
    }

    const achievedAt = input.achievedAt ?? Date.now();
    if (evsk.isPersonalBest) {
      nextPersonalBests[input.distanceId] = {
        timeSec: roundTo(input.finishTimeSec, 2),
        stadiumId: input.stadiumId,
        lapLengthM: input.lapLengthM,
        achievedAt,
        evskRank: evsk.achievedRank,
      };
    }

    const prevArenaMap = { ...(nextStadiumRecords[input.stadiumId] ?? {}) };
    const prevArenaBest = prevArenaMap[input.distanceId];
    const finishRounded = roundTo(input.finishTimeSec, 2);
    if (prevArenaBest == null || finishRounded < prevArenaBest) {
      prevArenaMap[input.distanceId] = finishRounded;
      nextStadiumRecords[input.stadiumId] = prevArenaMap;
    }

    if (input.ghostRun) {
      const ghostKey = `${input.stadiumId}:${input.distanceId}`;
      if (Object.prototype.hasOwnProperty.call(nextSavedGhosts, ghostKey)) {
        delete nextSavedGhosts[ghostKey];
      }
      nextSavedGhosts[ghostKey] = input.ghostRun;
      const keys = Object.keys(nextSavedGhosts);
      if (keys.length > MAX_SAVED_GHOSTS) {
        for (const oldKey of keys.slice(0, keys.length - MAX_SAVED_GHOSTS)) {
          delete nextSavedGhosts[oldKey];
        }
      }
    }
  }

  return {
    ok: true,
    state: {
      ...state,
      coins: state.coins + coinsEarned,
      ratingPoints: state.ratingPoints + ratingEarned,
      day: zeroMeterRun ? state.day : state.day + 1,
      currentRank: nextRank,
      fatigue: nextFatigue,
      activeCoachId: nextActiveCoachId,
      assistantCoachId: nextAssistantCoachId,
      coachContractRacesLeft: nextContractRacesLeft,
      bladeSharpnessPct: nextSharpnessPct,
      emergencySharpenCharges: nextEmergencyCharges,
      personalBests: nextPersonalBests,
      stadiumRecords: nextStadiumRecords,
      savedGhosts: nextSavedGhosts,
      earnedEvskBadges: nextBadges,
    },
    extra: {
      coinsEarned,
      ratingEarned,
      evsk,
      newlyEarnedBadges,
      bladeWearPct,
      highFatigueWarning: isHighFatigue(nextFatigue),
      coachExpiredToDefault,
    },
  };
}

export function applyIapEntitlement(
  state: CareerState,
  productId: IapProductId,
  options?: { autoEquip?: boolean }
): MetaActionResult<{ productId: IapProductId; coinsGranted: number; gearGranted: string[] }> {
  const product = IAP_PRODUCTS[productId];
  if (!product) {
    return { ok: false, reason: 'unknown_item', state };
  }

  let nextCoins = state.coins;
  let coinsGranted = 0;
  const nextOwned = [...state.ownedGearIds];
  const nextEquipped = { ...state.equippedGear };
  const gearGranted: string[] = [];
  const autoEquip = options?.autoEquip !== false;

  if (product.grantsGearIds && product.grantsGearIds.length > 0) {
    const alreadyOwnedAll = product.grantsGearIds.every((id) => nextOwned.includes(id));
    if (product.grantsCoins && !alreadyOwnedAll) {
      nextCoins += product.grantsCoins;
      coinsGranted = product.grantsCoins;
    }

    for (const gearId of product.grantsGearIds) {
      if (!nextOwned.includes(gearId)) {
        nextOwned.push(gearId);
        gearGranted.push(gearId);
      }
      const item = getEquipmentById(gearId);
      if (autoEquip && item && (item.isPremiumCosmetic || product.grantsGearIds.length === 1)) {
        nextEquipped[item.slot] = gearId;
      }
    }
  } else if (product.grantsCoins) {
    nextCoins += product.grantsCoins;
    coinsGranted = product.grantsCoins;
  }

  return {
    ok: true,
    state: {
      ...state,
      coins: nextCoins,
      noAdsOwned: state.noAdsOwned || Boolean(product.unlocksNoAds),
      secondCoachSlotUnlocked:
        state.secondCoachSlotUnlocked || Boolean(product.unlocksSecondCoach),
      ownedGearIds: nextOwned,
      equippedGear: nextEquipped,
    },
    extra: {
      productId,
      coinsGranted,
      gearGranted,
    },
  };
}
