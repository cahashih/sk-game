import { faceIndex } from '../config/appearance';
import {
  AudioFocusGuard,
  type InterstitialResult,
  type PlatformId,
  type PurchaseResult,
  type RewardedResult,
  type SupportedLang,
} from '@yandex-sdk';
import { create } from 'zustand';
import { soundEngine } from '../audio/SoundEngine';
import { HOME_RINK } from '../config/stadiums';
import { createHomeCareer, INFINITE_COINS, INFINITE_COINS_AMOUNT } from '../config/athlete';
import {
  type MetaActionResult,
  type RaceOutcomeExtra,
  type RaceOutcomeInput,
  applyEmergencySharpenReward,
  applyIapEntitlement,
  applyInstantRecoveryReward,
  applyRaceResult,
  applyRestRecovery,
  applyTrainingCamp,
  assignAssistantCoach,
  equipGear,
  hireHeadCoach,
  isHighFatigue,
  purchaseGearWithCoins,
  selectStadium,
  selectTrackLength,
  sharpenBlades,
  tuneBladeBend,
  unlockStadium,
  upgradeAthleteStat,
} from '../meta/careerLogic';
import { extractGhostFromLocation } from '../sdk/ghostShare';
import { type PlatformInitInfo, type PlatformService, platformService } from '../sdk/platform';
import type {
  AthleteStatKey,
  BladeBendPreset,
  CameraPreference,
  CareerState,
  CoachArchetypeId,
  DistanceId,
  EvskEvaluationResult,
  GhostRun,
  IapProductId,
  RewardedPlacementId,
  SkaterCategory,
  TrainingCampId,
} from '../types/domain';

export interface PlatformServiceLike {
  init(options?: Record<string, unknown>): Promise<PlatformInitInfo>;
  getInitInfo(): PlatformInitInfo;
  getLanguage(): SupportedLang;
  isMock(): boolean;
  loadCareer(fallback: CareerState): Promise<CareerState>;
  saveCareer(state: CareerState, flush?: boolean): Promise<boolean>;
  showRewarded(placement: RewardedPlacementId, lang?: SupportedLang): Promise<RewardedResult>;
  showInterstitial(options?: {
    forceIgnoreCooldown?: boolean;
    now?: number;
    lang?: SupportedLang;
  }): Promise<InterstitialResult>;
  purchase(productId: IapProductId, lang?: SupportedLang): Promise<PurchaseResult>;
  setNoAds(owned: boolean): void;
  submitLeaderboard(stadiumId: string, distanceId: DistanceId, timeMs: number): Promise<void>;
  getCurrentMockOverlay?: () => unknown;
  resolveMockOverlay?: (confirmed: boolean) => void;
  getBridge(): {
    audioGuard: Pick<AudioFocusGuard, 'setUserMuted' | 'isEffectivelyMuted' | 'subscribe'>;
  };
}

export interface LastRaceSummary {
  distanceId: DistanceId;
  stadiumId: string;
  finishTimeSec: number | null;
  disqualified: boolean;
  wonMatchup: boolean;
  coinsEarned: number;
  ratingEarned: number;
  evsk: EvskEvaluationResult;
  doubleCoinsClaimed: boolean;
}

export interface GameStoreState {
  career: CareerState;
  hydrated: boolean;
  platformId: PlatformId;
  isMockMode: boolean;
  effectiveMuted: boolean;
  activeGhost: GhostRun | null;
  lastRaceSummary: LastRaceSummary | null;
  highFatigueWarning: boolean;
  lastErrorKey: string | null;

  hydrate: (platform?: PlatformServiceLike) => Promise<void>;
  persist: (flush?: boolean) => Promise<boolean>;

  upgradeStat: (stat: AthleteStatKey) => MetaActionResult<{ costCoins: number; newLevel: number }>;
  runTrainingCamp: (
    campId: TrainingCampId
  ) => MetaActionResult<{
    xpGain: number;
    leveledUpStats: AthleteStatKey[];
    highFatigueWarning: boolean;
  }>;
  restRecovery: () => MetaActionResult<{ fatigueDropped: number; highFatigueWarning: boolean }>;
  buyEquipment: (itemId: string) => MetaActionResult<{ itemId: string; costCoins: number }>;
  equipEquipment: (itemId: string) => MetaActionResult<{ itemId: string }>;
  sharpenBlades: () => MetaActionResult<{ costCoins: number }>;
  tuneBladeBend: (
    bend: BladeBendPreset
  ) => MetaActionResult<{ bend: BladeBendPreset; costCoins: number }>;
  hireCoach: (
    coachId: CoachArchetypeId
  ) => MetaActionResult<{ coachId: CoachArchetypeId; costCoins: number }>;
  setAssistantCoach: (
    coachId: CoachArchetypeId | null
  ) => MetaActionResult<{ assistantCoachId: CoachArchetypeId | null; costCoins: number }>;
  unlockStadium: (stadiumId: string) => MetaActionResult<{ stadiumId: string; costCoins: number }>;
  selectStadium: (stadiumId: string) => MetaActionResult<{ stadiumId: string; trackLengthM: number }>;
  selectTrackLength: (lapLengthM: number) => MetaActionResult<{ trackLengthM: number }>;

  selectDistance: (distanceId: DistanceId) => void;
  setLanguage: (lang: SupportedLang) => void;
  toggleMute: () => void;
  setMuted: (muted: boolean) => void;
  setCameraPref: (pref: CameraPreference) => void;
  toggleBodyFollow: () => void;
  toggleStarterHeel: () => void;
  setCategory: (category: SkaterCategory) => void;
  setFace: (index: number) => void;
  setPlayerName: (name: string) => void;
  setActiveGhost: (ghost: GhostRun | null) => void;
  syncGhostFromLocation: () => GhostRun | null;

  recordRaceResult: (outcome: RaceOutcomeInput) => MetaActionResult<RaceOutcomeExtra>;
  claimRewarded: (placement: RewardedPlacementId) => Promise<boolean>;
  purchaseIap: (productId: IapProductId) => Promise<PurchaseResult>;
  resetCareer: () => void;
  clearError: () => void;
}

const SHOP_REWARDED_FALLBACK_COINS = 100;

export function createGameStore(initialPlatform: PlatformServiceLike = platformService) {
  let activePlatform: PlatformServiceLike = initialPlatform;
  let audioUnsub: (() => void) | null = null;

  return create<GameStoreState>((set, get) => {
    const applyResult = <TExtra>(
      result: MetaActionResult<TExtra>
    ): MetaActionResult<TExtra> => {
      if (result.ok) {
        const nextCareer: CareerState = INFINITE_COINS
          ? { ...result.state, coins: Math.max(result.state.coins, INFINITE_COINS_AMOUNT) }
          : result.state;
        set({
          career: nextCareer,
          highFatigueWarning: isHighFatigue(nextCareer.fatigue),
          lastErrorKey: null,
        });
        void get().persist();
      } else {
        set({
          lastErrorKey: result.reason ? `errors.${result.reason}` : 'errors.unknown',
        });
      }
      return result;
    };

    return {
      career: createHomeCareer(),
      hydrated: false,
      platformId: 'mock',
      isMockMode: true,
      effectiveMuted: false,
      activeGhost: null,
      lastRaceSummary: null,
      highFatigueWarning: false,
      lastErrorKey: null,

      hydrate: async (customPlatform?: PlatformServiceLike) => {
        if (customPlatform) {
          activePlatform = customPlatform;
        }
        const info = await activePlatform.init();
        const baseInitial = createHomeCareer();
        const fallback: CareerState = {
          ...baseInitial,
          lang: info.lang,
          playerName: info.playerName || baseInitial.playerName,
        };

        const loaded = await activePlatform.loadCareer(fallback);
        const resolvedLang = info.hasExplicitLaunchLang ? info.lang : loaded.lang;
        const finalCareer: CareerState = {
          ...loaded,
          coins: INFINITE_COINS ? Math.max(loaded.coins, INFINITE_COINS_AMOUNT) : loaded.coins,
          unlockedStadiumIds: loaded.unlockedStadiumIds.includes(HOME_RINK.id)
            ? loaded.unlockedStadiumIds
            : [HOME_RINK.id, ...loaded.unlockedStadiumIds],
          lang: resolvedLang,
        };

        const bridge = activePlatform.getBridge();
        bridge.audioGuard.setUserMuted(finalCareer.soundMuted);
        activePlatform.setNoAds(finalCareer.noAdsOwned);

        audioUnsub?.();
        audioUnsub = bridge.audioGuard.subscribe((effectiveMuted) => {
          soundEngine.applyMuted(effectiveMuted);
          set({ effectiveMuted });
        });

        const urlGhost = extractGhostFromLocation();

        set({
          career: finalCareer,
          hydrated: true,
          platformId: info.platform,
          isMockMode: info.isMock,
          effectiveMuted: bridge.audioGuard.isEffectivelyMuted(),
          activeGhost: urlGhost ?? get().activeGhost,
          highFatigueWarning: isHighFatigue(finalCareer.fatigue),
          lastErrorKey: null,
        });
      },

      persist: async (flush = false) => {
        return activePlatform.saveCareer(get().career, flush);
      },

      upgradeStat: (stat) => applyResult(upgradeAthleteStat(get().career, stat)),
      runTrainingCamp: (campId) => applyResult(applyTrainingCamp(get().career, campId)),
      restRecovery: () => applyResult(applyRestRecovery(get().career)),
      buyEquipment: (itemId) => applyResult(purchaseGearWithCoins(get().career, itemId)),
      equipEquipment: (itemId) => applyResult(equipGear(get().career, itemId)),
      sharpenBlades: () => applyResult(sharpenBlades(get().career)),
      tuneBladeBend: (bend) => applyResult(tuneBladeBend(get().career, bend)),
      hireCoach: (coachId) => applyResult(hireHeadCoach(get().career, coachId)),
      setAssistantCoach: (coachId) => applyResult(assignAssistantCoach(get().career, coachId)),
      unlockStadium: (stadiumId) => applyResult(unlockStadium(get().career, stadiumId)),
      selectStadium: (stadiumId) => applyResult(selectStadium(get().career, stadiumId)),
      selectTrackLength: (lapLengthM) => applyResult(selectTrackLength(get().career, lapLengthM)),

      selectDistance: (distanceId) => {
        set((state) => ({
          career: { ...state.career, selectedDistanceId: distanceId },
        }));
        void get().persist();
      },

      setLanguage: (lang) => {
        set((state) => ({
          career: { ...state.career, lang },
        }));
        void get().persist();
      },

      toggleMute: () => {
        const nextMuted = !get().career.soundMuted;
        get().setMuted(nextMuted);
      },

      setMuted: (muted) => {
        activePlatform.getBridge().audioGuard.setUserMuted(muted);
        set((state) => ({
          career: { ...state.career, soundMuted: muted },
          effectiveMuted: activePlatform.getBridge().audioGuard.isEffectivelyMuted(),
        }));
        void get().persist();
      },

      toggleStarterHeel: () => {
        set(({ career }) => ({ career: { ...career, starterHeelLocked: !career.starterHeelLocked } }));
        void get().persist();
      },
      toggleBodyFollow: () => {
        set(({ career }) => ({ career: { ...career, followBody: !career.followBody } }));
        void get().persist();
      },
      setCameraPref: (cameraPref) => {
        set((state) => ({
          career: { ...state.career, cameraPref },
        }));
        void get().persist();
      },

      setCategory: (category) => {
        set((state) => ({
          career: { ...state.career, category },
        }));
        void get().persist();
      },

      setFace: (index) => {
        set(({ career }) => ({
          career: { ...career, faces: { ...career.faces, [career.category]: faceIndex(index) } },
        }));
        void get().persist();
      },

      setPlayerName: (name) => {
        const clean = name.trim().slice(0, 24) || 'Skater';
        set((state) => ({
          career: { ...state.career, playerName: clean },
        }));
        void get().persist();
      },

      setActiveGhost: (ghost) => {
        set({ activeGhost: ghost });
      },

      syncGhostFromLocation: () => {
        const urlGhost = extractGhostFromLocation(undefined, undefined, { hashOnly: true });
        if (!urlGhost) return null;

        if (activePlatform.getCurrentMockOverlay?.()) {
          activePlatform.resolveMockOverlay?.(false);
        }
        set({
          activeGhost: urlGhost,
          lastErrorKey: null,
        });
        return urlGhost;
      },

      recordRaceResult: (outcome) => {
        const res = applyRaceResult(get().career, outcome);
        const extra = res.extra!;
        set({
          career: res.state,
          highFatigueWarning: extra.highFatigueWarning,
          lastErrorKey: null,
          lastRaceSummary: {
            distanceId: outcome.distanceId,
            stadiumId: outcome.stadiumId,
            finishTimeSec: outcome.finishTimeSec,
            disqualified: outcome.disqualified,
            wonMatchup: outcome.wonMatchup,
            coinsEarned: extra.coinsEarned,
            ratingEarned: extra.ratingEarned,
            evsk: extra.evsk,
            doubleCoinsClaimed: false,
          },
        });
        void get().persist();

        if (!outcome.disqualified && outcome.finishTimeSec != null && outcome.finishTimeSec > 0) {
          void activePlatform
            .submitLeaderboard(
              outcome.stadiumId,
              outcome.distanceId,
              Math.round(outcome.finishTimeSec * 1000)
            )
            .catch(() => {});
        }
        return res;
      },

      claimRewarded: async (placement) => {
        const res = await activePlatform.showRewarded(placement, get().career.lang);
        if (!res.rewarded) return false;

        if (placement === 'emergency_sharpen') {
          const applied = applyEmergencySharpenReward(get().career);
          set({ career: applied.state });
          void get().persist();
          return true;
        }

        if (placement === 'instant_recovery') {
          const applied = applyInstantRecoveryReward(get().career);
          set({
            career: applied.state,
            highFatigueWarning: isHighFatigue(applied.state.fatigue),
          });
          void get().persist();
          return true;
        }

        if (placement === 'double_coins') {
          const summary = get().lastRaceSummary;
          if (summary) {
            if (summary.doubleCoinsClaimed) {
              return false;
            }
            const bonus = summary.coinsEarned;
            set((state) => ({
              career: {
                ...state.career,
                coins: state.career.coins + bonus,
              },
              lastRaceSummary: state.lastRaceSummary
                ? { ...state.lastRaceSummary, doubleCoinsClaimed: true }
                : null,
            }));
          } else {
            set((state) => ({
              career: {
                ...state.career,
                coins: state.career.coins + SHOP_REWARDED_FALLBACK_COINS,
              },
            }));
          }
          void get().persist();
          return true;
        }

        if (placement === 'false_start_retry') {
          return true;
        }

        return false;
      },

      purchaseIap: async (productId) => {
        const res = await activePlatform.purchase(productId, get().career.lang);
        if (!res.ok) return res;

        const applied = applyIapEntitlement(get().career, productId);
        if (applied.ok) {
          activePlatform.setNoAds(applied.state.noAdsOwned);
          set({ career: applied.state });
          void get().persist(true);
        }
        return res;
      },

      resetCareer: () => {
        const fresh = createHomeCareer();
        activePlatform.setNoAds(false);
        activePlatform.getBridge().audioGuard.setUserMuted(fresh.soundMuted);
        set({
          career: fresh,
          lastRaceSummary: null,
          highFatigueWarning: false,
          lastErrorKey: null,
          effectiveMuted: activePlatform.getBridge().audioGuard.isEffectivelyMuted(),
        });
        void get().persist(true);
      },

      clearError: () => {
        set({ lastErrorKey: null });
      },
    };
  });
}

export const useGameStore = createGameStore();
export type { PlatformService };
