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
import { DISTANCES_CONFIG } from '../config/distances';
import { t } from '../i18n';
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
import {
  backendClient,
  type ClaimAwardResponse,
  type CloudSyncStatus,
  type EventDto,
  type EventsCatalogPayload,
} from '../sdk/backendClient';
import { mergeCareerStates } from '../meta/careerMerge';
import { type PlatformInitInfo, type PlatformService, platformService } from '../sdk/platform';
import type {
  AthleteStatKey,
  BladeBendPreset,
  CameraPreference,
  CareerState,
  CoachArchetypeId,
  DistanceId,
  EventRhythm,
  EvskEvaluationResult,
  GhostRun,
  IapProductId,
  LaneId,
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
  matchupBonusGranted?: boolean;
}

export interface ActiveRaceSession {
  kind: 'regular' | 'event_warmup' | 'event_official';
  eventId?: string;
  templateId?: string;
  nameKey?: string;
  stadiumId?: string;
  distanceId?: DistanceId;
  lapLengthM?: number;
  rhythm?: EventRhythm;
  attemptToken?: string;
  startLane?: LaneId;
  packSlot?: number | null;
  startStraight?: 'finish' | 'back' | null;
  opponentGhost?: GhostRun | null;
  opponentName?: string | null;
  lastEventRank?: number | null;
  lastEventTotal?: number | null;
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
  cloudSyncStatus: CloudSyncStatus;
  cloudSaveRev: number;
  cloudUserId: string | null;
  eventsCatalog: EventsCatalogPayload | null;
  activeRaceSession: ActiveRaceSession | null;
  onlineMatchmakingEnabled: boolean;
  onlinePlayersCount: number;

  hydrate: (platform?: PlatformServiceLike) => Promise<void>;
  persist: (flush?: boolean) => Promise<boolean>;
  syncCloudNow: (forceReplace?: boolean) => Promise<boolean>;
  refreshEvents: () => Promise<EventsCatalogPayload | null>;
  refreshOnlineStatus: () => Promise<number>;
  setOnlineMatchmakingEnabled: (enabled: boolean) => void;
  startRegularRace: () => void;
  launchEventWarmup: (event: EventDto) => Promise<boolean>;
  launchEventOfficial: (event: EventDto) => Promise<{ ok: boolean; error?: string }>;
  claimEventAward: (eventId: string) => Promise<ClaimAwardResponse | null>;
  setEventFinishInfo: (rank: number | null, total: number | null) => void;
  clearRaceSession: () => void;

  upgradeStat: (stat: AthleteStatKey) => MetaActionResult<{ costCoins: number; newLevel: number }>;
  runTrainingCamp: (
    campId: TrainingCampId
  ) => MetaActionResult<{
    xpGain: number;
    leveledUpStats: AthleteStatKey[];
    highFatigueWarning: boolean;
  }>;
  restRecovery: () => MetaActionResult<{ fatigueDropped: number; highFatigueWarning: boolean }>;
  buyEquipment: (
    itemId: string,
    options?: { autoEquip?: boolean }
  ) => MetaActionResult<{ itemId: string; costCoins: number }>;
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
  reconcileLiveOnlineOutcome: (wonMatchup: boolean) => void;
  claimRewarded: (placement: RewardedPlacementId) => Promise<boolean>;
  purchaseIap: (
    productId: IapProductId,
    options?: { autoEquip?: boolean }
  ) => Promise<PurchaseResult>;
  resetCareer: () => void;
  clearError: () => void;
}

const SHOP_REWARDED_FALLBACK_COINS = 100;

export function createGameStore(initialPlatform: PlatformServiceLike = platformService) {
  let activePlatform: PlatformServiceLike = initialPlatform;
  let audioUnsub: (() => void) | null = null;
  let cloudSyncTimer: ReturnType<typeof setTimeout> | null = null;
  let onlineListenerBound = false;
  let lastLocalSaveAt = 0;
  let localMutationSeq = 0;
  let cloudSyncInFlight = false;
  let cloudSyncPending = false;
  let cloudForceReplacePending = false;
  let lastPreDqSnapshot: Pick<
    CareerState,
    | 'fatigue'
    | 'bladeSharpnessPct'
    | 'emergencySharpenCharges'
    | 'coachContractRacesLeft'
    | 'activeCoachId'
    | 'day'
  > | null = null;

  return create<GameStoreState>((set, get) => {
    const scheduleCloudSync = (flush = false) => {
      if (typeof window === 'undefined' || import.meta.env.MODE === 'test') return;
      if (!get().cloudUserId) return;
      if (cloudSyncTimer) {
        clearTimeout(cloudSyncTimer);
        cloudSyncTimer = null;
      }
      if (flush) {
        void get().syncCloudNow();
        return;
      }
      cloudSyncTimer = setTimeout(() => {
        cloudSyncTimer = null;
        void get().syncCloudNow();
      }, 1500);
    };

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
        localMutationSeq += 1;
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
      cloudSyncStatus: 'offline',
      cloudSaveRev: 0,
      cloudUserId: null,
      eventsCatalog: null,
      activeRaceSession: null,
      onlineMatchmakingEnabled: false,
      onlinePlayersCount: 0,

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

        // Non-blocking cloud session hydration & events fetch (never fails offline / in tests)
        if (typeof window !== 'undefined' && import.meta.env.MODE !== 'test') {
          if (!onlineListenerBound) {
            onlineListenerBound = true;
            window.addEventListener('online', () => {
              void get().syncCloudNow();
              void get().refreshEvents();
            });
          }

          void (async () => {
            const sp = new URLSearchParams(window.location.search || '');
            const vkQuery = info.platform === 'vk' && window.location.search ? window.location.search : undefined;
            const yandexUniqueId = info.platform === 'yandex' ? info.playerUniqueId : undefined;
            const devUser = sp.get('devUser');
            const session = await backendClient.initSession({
              vkQuery,
              yandexUniqueId,
              devUser,
              displayName: finalCareer.playerName,
              avatarUrl: info.playerAvatar,
            });
            if (!session.ok || !session.userId) {
              set({ cloudSyncStatus: 'offline' });
              return;
            }
            set({ cloudUserId: session.userId, cloudSyncStatus: 'syncing' });

            const seqBeforeCloud = localMutationSeq;
            const remote = await backendClient.loadCloudSave();
            if (remote.ok && remote.state) {
              const localChangedDuringLoad = localMutationSeq > seqBeforeCloud;
              const merged = mergeCareerStates(
                remote.state,
                get().career,
                remote.updatedAt,
                localChangedDuringLoad
                  ? Math.max(remote.updatedAt + 1, lastLocalSaveAt || Date.now())
                  : lastLocalSaveAt
              );
              const nextCareer: CareerState = {
                ...merged,
                coins: INFINITE_COINS ? Math.max(merged.coins, INFINITE_COINS_AMOUNT) : merged.coins,
              };
              set({
                career: nextCareer,
                cloudSaveRev: remote.rev,
                cloudSyncStatus: 'saved',
                highFatigueWarning: isHighFatigue(nextCareer.fatigue),
              });
              void activePlatform.saveCareer(nextCareer, true);
              void get().refreshEvents();
            } else if (remote.ok) {
              set({ cloudSaveRev: remote.rev });
              await get().syncCloudNow();
              void get().refreshEvents();
            } else {
              set({ cloudSyncStatus: 'offline' });
            }
          })();
        }
      },

      persist: async (flush = false) => {
        localMutationSeq += 1;
        lastLocalSaveAt = Date.now();
        const saved = await activePlatform.saveCareer(get().career, flush);
        scheduleCloudSync(flush);
        return saved;
      },

      syncCloudNow: async (forceReplace = false) => {
        if (typeof window === 'undefined' || import.meta.env.MODE === 'test') return false;
        if (cloudSyncInFlight) {
          cloudSyncPending = true;
          if (forceReplace) cloudForceReplacePending = true;
          return true;
        }
        cloudSyncInFlight = true;
        const doForceReplace = forceReplace;
        try {
          if (!get().cloudUserId) {
            const sp = new URLSearchParams(window.location.search || '');
            const session = await backendClient.initSession({
              displayName: get().career.playerName,
              devUser: sp.get('devUser'),
            });
            if (!session.ok || !session.userId) {
              set({ cloudSyncStatus: 'offline' });
              return false;
            }
            set({ cloudUserId: session.userId });
          }
          set({ cloudSyncStatus: 'syncing' });
          const seqAtSend = localMutationSeq;
          const res = await backendClient.putCloudSave(
            get().career,
            lastLocalSaveAt || Date.now(),
            doForceReplace
          );
          if (!res.ok || !res.state) {
            set({ cloudSyncStatus: 'offline' });
            return false;
          }
          // If the player edited gear or selections while this PUT was in flight,
          // keep current local selections and queue a follow-up PUT instead of clobbering.
          const resolvedState =
            !doForceReplace && localMutationSeq !== seqAtSend
              ? mergeCareerStates(res.state, get().career, 0, 1)
              : res.state;
          if (!doForceReplace && localMutationSeq !== seqAtSend) {
            cloudSyncPending = true;
          }
          const nextCareer: CareerState = {
            ...resolvedState,
            coins: INFINITE_COINS
              ? Math.max(resolvedState.coins, INFINITE_COINS_AMOUNT)
              : resolvedState.coins,
          };
          set({
            career: nextCareer,
            cloudSaveRev: res.rev,
            cloudSyncStatus: 'saved',
            highFatigueWarning: isHighFatigue(nextCareer.fatigue),
          });
          return true;
        } finally {
          cloudSyncInFlight = false;
          if (cloudSyncPending) {
            const pendingForce = cloudForceReplacePending;
            cloudSyncPending = false;
            cloudForceReplacePending = false;
            if (pendingForce) {
              void get().syncCloudNow(true);
            } else {
              scheduleCloudSync(false);
            }
          }
        }
      },

      refreshEvents: async () => {
        const data = await backendClient.fetchEvents();
        if (data) {
          set({ eventsCatalog: data });
        }
        return data;
      },

      startRegularRace: () => {
        set({ activeRaceSession: { kind: 'regular' }, lastErrorKey: null });
      },

      launchEventWarmup: async (event) => {
        const res = await backendClient.startEventWarmup(event.eventId);
        set({
          activeRaceSession: {
            kind: 'event_warmup',
            eventId: event.eventId,
            templateId: event.templateId,
            nameKey: event.nameKey,
            stadiumId: event.stadiumId,
            distanceId: event.distanceId,
            lapLengthM: event.lapLengthM,
            rhythm: event.rhythm,
            startLane: res.ok ? res.startLane : undefined,
            packSlot: res.ok ? res.packSlot : undefined,
            startStraight: res.ok ? res.startStraight : undefined,
            opponentGhost: res.ok ? (res.opponentGhost ?? null) : null,
            opponentName: res.ok ? (res.opponentName ?? null) : null,
          },
          lastErrorKey: null,
        });
        return true;
      },

      launchEventOfficial: async (event) => {
        const career = get().career;
        const res = await backendClient.startEventAttempt(event.eventId, {
          playerName: career.playerName,
          category: career.category,
          currentRank: career.currentRank,
        });
        if (!res.ok || !res.attemptToken) {
          const errKey =
            res.error === 'attempt_already_used'
              ? 'events.attemptUsedError'
              : res.error === 'rank_too_low'
                ? 'events.rankTooLow'
                : res.offline
                  ? 'events.offlineError'
                  : 'errors.unknown';
          set({ lastErrorKey: errKey });
          void get().refreshEvents();
          return { ok: false, error: res.error ?? 'failed' };
        }
        set({
          activeRaceSession: {
            kind: 'event_official',
            eventId: event.eventId,
            templateId: event.templateId,
            nameKey: event.nameKey,
            stadiumId: event.stadiumId,
            distanceId: event.distanceId,
            lapLengthM: event.lapLengthM,
            rhythm: event.rhythm,
            attemptToken: res.attemptToken,
            startLane: res.startLane,
            packSlot: res.packSlot,
            startStraight: res.startStraight,
            opponentGhost: res.opponentGhost ?? null,
            opponentName: res.opponentName ?? null,
            lastEventRank: null,
            lastEventTotal: null,
          },
          lastErrorKey: null,
        });
        void get().refreshEvents();
        return { ok: true };
      },

      claimEventAward: async (eventId) => {
        const res = await backendClient.claimEventReward(eventId);
        if (!res.ok) {
          void get().refreshEvents();
          return null;
        }
        const cur = get().career;
        const bonusCoins = res.coins ?? 0;
        const bonusRating = res.rating ?? 0;
        const nextClaimed = Array.from(new Set([...(cur.claimedEventRewardIds ?? []), eventId]));
        const nextTrophies = [...(cur.eventTrophies ?? [])];
        if (res.trophyId && !nextTrophies.some((t) => t.eventId === eventId)) {
          nextTrophies.unshift({
            eventId,
            templateId: res.templateId ?? '',
            stadiumId: res.stadiumId ?? 'yard_sshor',
            distanceId: res.distanceId ?? '500m',
            rank: res.rank ?? 1,
            totalParticipants: res.totalParticipants ?? 1,
            tier: res.rewardTier ?? 'participant',
            trophyId: res.trophyId,
            awardedAt: res.claimedAt ?? Date.now(),
          });
        }
        const updatedCoins = cur.coins + bonusCoins;
        const nextCareer: CareerState = {
          ...cur,
          coins: INFINITE_COINS ? Math.max(updatedCoins, INFINITE_COINS_AMOUNT) : updatedCoins,
          ratingPoints: cur.ratingPoints + bonusRating,
          eventTrophies: nextTrophies,
          claimedEventRewardIds: nextClaimed,
        };
        set({ career: nextCareer });
        void get().persist(true);
        void get().refreshEvents();
        return res;
      },

      setEventFinishInfo: (rank, total) => {
        set((state) => ({
          activeRaceSession: state.activeRaceSession
            ? { ...state.activeRaceSession, lastEventRank: rank, lastEventTotal: total }
            : null,
        }));
      },

      clearRaceSession: () => {
        set({ activeRaceSession: null });
      },

      upgradeStat: (stat) => applyResult(upgradeAthleteStat(get().career, stat)),
      runTrainingCamp: (campId) => applyResult(applyTrainingCamp(get().career, campId)),
      restRecovery: () => applyResult(applyRestRecovery(get().career)),
      buyEquipment: (itemId, options) =>
        applyResult(purchaseGearWithCoins(get().career, itemId, options)),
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
        const fallback = t(get().career.lang, 'common.defaultSkaterName');
        const clean = name.trim().slice(0, 24) || fallback;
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
        const before = get().career;
        const res = applyRaceResult(before, outcome);
        const extra = res.extra!;
        if (outcome.disqualified && !outcome.isWarmup) {
          lastPreDqSnapshot = {
            fatigue: before.fatigue,
            bladeSharpnessPct: before.bladeSharpnessPct,
            emergencySharpenCharges: before.emergencySharpenCharges,
            coachContractRacesLeft: before.coachContractRacesLeft,
            activeCoachId: before.activeCoachId,
            day: before.day,
          };
        } else {
          lastPreDqSnapshot = null;
        }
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
            matchupBonusGranted: !outcome.disqualified && outcome.wonMatchup,
          },
        });
        void get().persist();
        return res;
      },

      reconcileLiveOnlineOutcome: (wonMatchup) => {
        const summary = get().lastRaceSummary;
        if (!summary || summary.disqualified) return;
        if (wonMatchup && !summary.matchupBonusGranted) {
          const distCfg = DISTANCES_CONFIG[summary.distanceId];
          const bonusCoins = Math.round(distCfg.baseCoinReward * 0.35);
          const bonusRating = 10;
          const nextCoins = get().career.coins + bonusCoins;
          set((state) => ({
            career: {
              ...state.career,
              coins: INFINITE_COINS ? Math.max(nextCoins, INFINITE_COINS_AMOUNT) : nextCoins,
              ratingPoints: state.career.ratingPoints + bonusRating,
            },
            lastRaceSummary: state.lastRaceSummary
              ? {
                  ...state.lastRaceSummary,
                  wonMatchup: true,
                  coinsEarned: state.lastRaceSummary.coinsEarned + bonusCoins,
                  ratingEarned: state.lastRaceSummary.ratingEarned + bonusRating,
                  matchupBonusGranted: true,
                }
              : null,
          }));
          void get().persist(true);
          return;
        }
        if (summary.wonMatchup !== wonMatchup) {
          set((state) => ({
            lastRaceSummary: state.lastRaceSummary
              ? { ...state.lastRaceSummary, wonMatchup }
              : null,
          }));
        }
      },

      claimRewarded: async (placement) => {
        if (placement === 'instant_recovery' && get().career.fatigue <= 0) {
          return false;
        }
        if (placement === 'double_coins') {
          const prevSummary = get().lastRaceSummary;
          if (prevSummary && prevSummary.coinsEarned > 0 && prevSummary.doubleCoinsClaimed) {
            return false;
          }
        }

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
          if (summary && summary.coinsEarned > 0) {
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
          if (lastPreDqSnapshot) {
            const snap = lastPreDqSnapshot;
            lastPreDqSnapshot = null;
            set((state) => ({
              career: {
                ...state.career,
                fatigue: Math.min(state.career.fatigue, snap.fatigue),
                bladeSharpnessPct: Math.max(state.career.bladeSharpnessPct, snap.bladeSharpnessPct),
                emergencySharpenCharges: Math.max(
                  state.career.emergencySharpenCharges,
                  snap.emergencySharpenCharges
                ),
                coachContractRacesLeft: Math.max(
                  state.career.coachContractRacesLeft,
                  snap.coachContractRacesLeft
                ),
                activeCoachId: snap.activeCoachId,
                day: Math.min(state.career.day, snap.day),
              },
              highFatigueWarning: isHighFatigue(Math.min(get().career.fatigue, snap.fatigue)),
            }));
            void get().persist();
          }
          return true;
        }

        return false;
      },

      purchaseIap: async (productId, options) => {
        const res = await activePlatform.purchase(productId, get().career.lang);
        if (!res.ok) return res;

        const applied = applyIapEntitlement(get().career, productId, options);
        if (applied.ok) {
          activePlatform.setNoAds(applied.state.noAdsOwned);
          set({ career: applied.state });
          void get().persist(true);
        }
        return res;
      },

      resetCareer: () => {
        const fresh = createHomeCareer();
        if (cloudSyncTimer) {
          clearTimeout(cloudSyncTimer);
          cloudSyncTimer = null;
        }
        localMutationSeq += 1;
        lastLocalSaveAt = Date.now();
        activePlatform.setNoAds(false);
        activePlatform.getBridge().audioGuard.setUserMuted(fresh.soundMuted);
        set({
          career: fresh,
          lastRaceSummary: null,
          highFatigueWarning: false,
          lastErrorKey: null,
          effectiveMuted: activePlatform.getBridge().audioGuard.isEffectivelyMuted(),
        });
        void activePlatform.saveCareer(fresh, true);
        void get().syncCloudNow(true);
      },

      clearError: () => {
        set({ lastErrorKey: null });
      },

      setOnlineMatchmakingEnabled: (enabled: boolean) => {
        set({ onlineMatchmakingEnabled: enabled });
      },

      refreshOnlineStatus: async () => {
        const status = await backendClient.fetchOnlineStatus();
        if (!status) return get().onlinePlayersCount;
        const count = Math.max(0, status.onlinePlayers);
        set({ onlinePlayersCount: count });
        return count;
      },
    };
  });
}

export const useGameStore = createGameStore();
export type { PlatformService };
