import { faceIndex } from '../config/appearance';
import {
  type InterstitialResult,
  type LeaderboardEntry,
  type PlatformId,
  type PurchaseResult,
  type RewardedResult,
  type SdkInitOptions,
  type SupportedLang,
  type VkBridgeLike,
  type YandexProduct,
  YandexGamesBridge,
  detectLanguage,
  initYandexSdk,
  mapVkLanguage,
  parseVkLaunchParams,
} from '@yandex-sdk';
import { COACHES_CONFIG } from '../config/coaches';
import { DISTANCES_CONFIG } from '../config/distances';
import { getEquipmentById } from '../config/equipment';
import { EVSK_RANKS } from '../config/evsk';
import { IAP_PRODUCTS, IAP_PRODUCT_LIST, REWARDED_PLACEMENTS } from '../config/shop';
import { STADIUMS_CONFIG } from '../config/stadiums';
import { TRACK_MAX_LENGTH_M, TRACK_MIN_LENGTH_M } from '../config/tracks';
import { t } from '../i18n';
import { formatRaceTime } from '../ui/format';
import { sanitizeGhostRun } from './ghostShare';
import type {
  CareerState,
  CoachArchetypeId,
  DistanceId,
  EvskRankId,
  IapProductId,
  MockOverlayState,
  RankSharePayload,
  RewardedPlacementId,
} from '../types/domain';

export type PauseReason = 'menu' | 'visibility' | 'blur' | 'platform' | 'ad' | 'iap' | 'share';

export interface PlatformInitInfo {
  lang: SupportedLang;
  hasExplicitLaunchLang: boolean;
  platform: PlatformId;
  isMock: boolean;
  isMobile: boolean;
  playerName: string | null;
  playerUniqueId?: string | null;
  playerAvatar?: string | null;
}

export interface ExtendedMockOverlay extends MockOverlayState {
  countdownSec?: number;
  priceLabel?: string;
  ghostEncoded?: string;
  rankPayload?: RankSharePayload;
  stadiumName?: string;
  rankLabel?: string;
}

export type MockOverlayListener = (overlay: ExtendedMockOverlay | null) => void;
export type PauseListener = (paused: boolean, reasons: ReadonlySet<PauseReason>) => void;

const CAREER_STORAGE_KEY = 'career';
const DEFAULT_INTERSTITIAL_COOLDOWN_MS = 90_000;
const MAX_VK_SAVE_BYTES = 120_000;

function utf8ByteLength(str: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).length;
  }
  return str.length;
}

function clampNum(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function readUrlParam(name: string): string | null {
  if (typeof window === 'undefined') return null;
  const search = window.location?.search ?? '';
  if (search) {
    const clean = search.startsWith('?') ? search.slice(1) : search;
    const sp = new URLSearchParams(clean);
    const val = sp.get(name);
    if (val !== null) return val;
  }
  const hash = window.location?.hash ?? '';
  const qIdx = hash.indexOf('?');
  if (qIdx >= 0) {
    const sp = new URLSearchParams(hash.slice(qIdx + 1));
    const val = sp.get(name);
    if (val !== null) return val;
  }
  return null;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

export function sanitizeCareerState(raw: unknown, fallback: CareerState): CareerState {
  if (!isPlainObject(raw)) return fallback;
  const candidate = raw as Partial<CareerState>;
  if (candidate.version !== 1) return fallback;

  const stats = { ...fallback.stats };
  if (isPlainObject(candidate.stats)) {
    for (const key of Object.keys(fallback.stats) as Array<keyof CareerState['stats']>) {
      const val = candidate.stats[key];
      if (typeof val === 'number' && Number.isFinite(val) && val >= 1 && val <= 25) {
        stats[key] = Math.floor(val);
      }
    }
  }

  const statXp = { ...fallback.statXp };
  if (isPlainObject(candidate.statXp)) {
    for (const key of Object.keys(fallback.statXp) as Array<keyof CareerState['statXp']>) {
      const val = candidate.statXp[key];
      if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
        statXp[key] = Math.floor(val);
      }
    }
  }

  const validStadiumIds = new Set(STADIUMS_CONFIG.map((s) => s.id));
  const hasOwn = (obj: object, key: string): boolean =>
    Object.prototype.hasOwnProperty.call(obj, key);

  const equippedGear = { ...fallback.equippedGear };
  if (isPlainObject(candidate.equippedGear)) {
    for (const slot of Object.keys(fallback.equippedGear) as Array<keyof CareerState['equippedGear']>) {
      const val = candidate.equippedGear[slot];
      const item = typeof val === 'string' ? getEquipmentById(val) : undefined;
      if (item && item.slot === slot) {
        equippedGear[slot] = item.id;
      }
    }
  }

  const coins =
    typeof candidate.coins === 'number' && Number.isFinite(candidate.coins) && candidate.coins >= 0
      ? Math.floor(candidate.coins)
      : fallback.coins;

  const ratingPoints =
    typeof candidate.ratingPoints === 'number' &&
    Number.isFinite(candidate.ratingPoints) &&
    candidate.ratingPoints >= 0
      ? Math.floor(candidate.ratingPoints)
      : fallback.ratingPoints;

  const day =
    typeof candidate.day === 'number' && Number.isFinite(candidate.day) && candidate.day >= 1
      ? Math.floor(candidate.day)
      : fallback.day;

  const lang: SupportedLang =
    candidate.lang === 'ru' || candidate.lang === 'en' || candidate.lang === 'tr'
      ? candidate.lang
      : fallback.lang;

  const category =
    candidate.category === 'men' || candidate.category === 'women'
      ? candidate.category
      : fallback.category;

  const cameraPref =
    candidate.cameraPref === 'auto' ||
    candidate.cameraPref === 'ice_level' ||
    candidate.cameraPref === 'tv_oval' ||
    candidate.cameraPref === 'chase_cam'
      ? candidate.cameraPref
      : fallback.cameraPref;

  const bladeBend =
    candidate.bladeBend === 'soft' ||
    candidate.bladeBend === 'medium' ||
    candidate.bladeBend === 'hard'
      ? candidate.bladeBend
      : fallback.bladeBend;

  const rawUnlockedStadiums = Array.isArray(candidate.unlockedStadiumIds)
    ? candidate.unlockedStadiumIds.filter(
        (s): s is string => typeof s === 'string' && validStadiumIds.has(s)
      )
    : [];
  const unlockedStadiumIds =
    rawUnlockedStadiums.length > 0
      ? Array.from(new Set(rawUnlockedStadiums))
      : [...fallback.unlockedStadiumIds];

  if (!unlockedStadiumIds.includes('yard_sshor')) {
    unlockedStadiumIds.unshift('yard_sshor');
  }

  const rawOwnedGear = Array.isArray(candidate.ownedGearIds)
    ? candidate.ownedGearIds.filter(
        (s): s is string => typeof s === 'string' && Boolean(getEquipmentById(s))
      )
    : [];
  const ownedGearIds =
    rawOwnedGear.length > 0
      ? Array.from(new Set([...fallback.ownedGearIds, ...rawOwnedGear]))
      : [...fallback.ownedGearIds];

  const currentRank: EvskRankId =
    typeof candidate.currentRank === 'string' && hasOwn(EVSK_RANKS, candidate.currentRank)
      ? (candidate.currentRank as EvskRankId)
      : fallback.currentRank;

  const selectedStadiumId =
    typeof candidate.selectedStadiumId === 'string' &&
    validStadiumIds.has(candidate.selectedStadiumId) &&
    unlockedStadiumIds.includes(candidate.selectedStadiumId)
      ? candidate.selectedStadiumId
      : unlockedStadiumIds.includes(fallback.selectedStadiumId)
        ? fallback.selectedStadiumId
        : unlockedStadiumIds[0];

  const selectedDistanceId: DistanceId =
    typeof candidate.selectedDistanceId === 'string' &&
    hasOwn(DISTANCES_CONFIG, candidate.selectedDistanceId)
      ? (candidate.selectedDistanceId as DistanceId)
      : fallback.selectedDistanceId;

  const activeCoachId: CoachArchetypeId =
    typeof candidate.activeCoachId === 'string' && hasOwn(COACHES_CONFIG, candidate.activeCoachId)
      ? (candidate.activeCoachId as CoachArchetypeId)
      : fallback.activeCoachId;

  const assistantCoachId: CoachArchetypeId | null =
    typeof candidate.assistantCoachId === 'string' &&
    hasOwn(COACHES_CONFIG, candidate.assistantCoachId) &&
    candidate.assistantCoachId !== activeCoachId
      ? (candidate.assistantCoachId as CoachArchetypeId)
      : null;

  const earnedEvskBadges = Array.isArray(candidate.earnedEvskBadges)
    ? Array.from(
        new Set(
          candidate.earnedEvskBadges.filter(
            (b): b is EvskRankId =>
              typeof b === 'string' && hasOwn(EVSK_RANKS, b) && b !== 'none'
          )
        )
      )
    : [...fallback.earnedEvskBadges];

  const personalBests: CareerState['personalBests'] = isPlainObject(candidate.personalBests)
    ? {}
    : candidate.personalBests === undefined
      ? { ...fallback.personalBests }
      : {};
  if (isPlainObject(candidate.personalBests)) {
    for (const [distId, rawPb] of Object.entries(candidate.personalBests)) {
      if (!hasOwn(DISTANCES_CONFIG, distId) || !isPlainObject(rawPb)) continue;
      const { timeSec, stadiumId, lapLengthM, achievedAt, evskRank } = rawPb;
      if (
        typeof timeSec === 'number' &&
        Number.isFinite(timeSec) &&
        timeSec > 0 &&
        typeof stadiumId === 'string' &&
        validStadiumIds.has(stadiumId) &&
        typeof lapLengthM === 'number' &&
        Number.isFinite(lapLengthM) &&
        lapLengthM >= TRACK_MIN_LENGTH_M &&
        lapLengthM <= TRACK_MAX_LENGTH_M &&
        typeof achievedAt === 'number' &&
        Number.isFinite(achievedAt) &&
        achievedAt >= 0 &&
        typeof evskRank === 'string' &&
        hasOwn(EVSK_RANKS, evskRank)
      ) {
        personalBests[distId as DistanceId] = {
          timeSec,
          stadiumId,
          lapLengthM,
          achievedAt,
          evskRank: evskRank as EvskRankId,
        };
      }
    }
  }

  const stadiumRecords: CareerState['stadiumRecords'] = isPlainObject(candidate.stadiumRecords)
    ? {}
    : candidate.stadiumRecords === undefined
      ? { ...fallback.stadiumRecords }
      : {};
  if (isPlainObject(candidate.stadiumRecords)) {
    for (const [stadiumId, rawRecMap] of Object.entries(candidate.stadiumRecords)) {
      if (!validStadiumIds.has(stadiumId) || !isPlainObject(rawRecMap)) continue;
      const cleanRecMap: Partial<Record<DistanceId, number>> = {};
      let hasEntry = false;
      for (const [distId, rawTime] of Object.entries(rawRecMap)) {
        if (
          hasOwn(DISTANCES_CONFIG, distId) &&
          typeof rawTime === 'number' &&
          Number.isFinite(rawTime) &&
          rawTime > 0
        ) {
          cleanRecMap[distId as DistanceId] = rawTime;
          hasEntry = true;
        }
      }
      if (hasEntry) {
        stadiumRecords[stadiumId] = cleanRecMap;
      }
    }
  }

  const savedGhosts: CareerState['savedGhosts'] = isPlainObject(candidate.savedGhosts)
    ? {}
    : candidate.savedGhosts === undefined
      ? { ...fallback.savedGhosts }
      : {};
  if (isPlainObject(candidate.savedGhosts)) {
    for (const [key, rawGhost] of Object.entries(candidate.savedGhosts)) {
      const cleanGhost = sanitizeGhostRun(rawGhost);
      if (!cleanGhost) continue;
      if (
        validStadiumIds.has(cleanGhost.stadiumId) &&
        key === `${cleanGhost.stadiumId}:${cleanGhost.distanceId}`
      ) {
        savedGhosts[key] = cleanGhost;
      }
    }
  }

  const eventTrophies = Array.isArray(candidate.eventTrophies)
    ? candidate.eventTrophies
        .filter((t): t is NonNullable<CareerState['eventTrophies']>[number] => {
          return (
            isPlainObject(t) &&
            typeof t.eventId === 'string' &&
            t.eventId.length > 0 &&
            typeof t.templateId === 'string' &&
            typeof t.stadiumId === 'string' &&
            typeof t.trophyId === 'string' &&
            typeof t.rank === 'number' &&
            Number.isFinite(t.rank) &&
            t.rank >= 1
          );
        })
        .slice(0, 100)
    : [...(fallback.eventTrophies ?? [])];

  const claimedEventRewardIds = Array.isArray(candidate.claimedEventRewardIds)
    ? Array.from(
        new Set(
          candidate.claimedEventRewardIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
        )
      ).slice(0, 500)
    : [...(fallback.claimedEventRewardIds ?? [])];

  return {
    ...fallback,
    version: 1,
    playerName:
      typeof candidate.playerName === 'string' && candidate.playerName.trim().length > 0
        ? candidate.playerName.trim().slice(0, 24)
        : fallback.playerName,
    category,
    lang,
    soundMuted: Boolean(candidate.soundMuted),
    cameraPref,
    followBody: candidate.followBody === true,
    faces: { men: faceIndex(candidate.faces?.men), women: faceIndex(candidate.faces?.women) },
    coins,
    ratingPoints,
    day,
    currentRank,
    stats,
    statXp,
    form: clampNum(candidate.form, -20, 15, fallback.form),
    fatigue: clampNum(candidate.fatigue, 0, 100, fallback.fatigue),
    selectedStadiumId,
    selectedDistanceId,
    selectedTrackLengthM: clampNum(
      candidate.selectedTrackLengthM,
      333,
      500,
      fallback.selectedTrackLengthM
    ),
    unlockedStadiumIds,
    activeCoachId,
    assistantCoachId,
    coachContractRacesLeft:
      typeof candidate.coachContractRacesLeft === 'number' &&
      Number.isFinite(candidate.coachContractRacesLeft) &&
      candidate.coachContractRacesLeft >= 0
        ? Math.floor(candidate.coachContractRacesLeft)
        : fallback.coachContractRacesLeft,
    secondCoachSlotUnlocked: Boolean(candidate.secondCoachSlotUnlocked),
    noAdsOwned: Boolean(candidate.noAdsOwned),
    ownedGearIds,
    equippedGear,
    starterHeelLocked: candidate.starterHeelLocked === true,
    bladeSharpnessPct: clampNum(candidate.bladeSharpnessPct, 0, 100, fallback.bladeSharpnessPct),
    bladeBend,
    emergencySharpenCharges:
      typeof candidate.emergencySharpenCharges === 'number' &&
      Number.isFinite(candidate.emergencySharpenCharges) &&
      candidate.emergencySharpenCharges >= 0
        ? Math.floor(candidate.emergencySharpenCharges)
        : fallback.emergencySharpenCharges,
    personalBests,
    stadiumRecords,
    savedGhosts,
    earnedEvskBadges,
    eventTrophies,
    claimedEventRewardIds,
  };
}

function trimGhostsForBudget(state: CareerState): CareerState {
  let current: CareerState = {
    ...state,
    savedGhosts: { ...state.savedGhosts },
  };

  for (const limit of [20, 10, 5, 0]) {
    const keys = Object.keys(current.savedGhosts);
    if (keys.length > limit) {
      const nextGhosts = { ...current.savedGhosts };
      for (const oldKey of keys.slice(0, keys.length - limit)) {
        delete nextGhosts[oldKey];
      }
      current = { ...current, savedGhosts: nextGhosts };
    }
    if (utf8ByteLength(JSON.stringify(current)) <= MAX_VK_SAVE_BYTES) {
      return current;
    }
  }
  return current;
}

export class PlatformService {
  private bridge: YandexGamesBridge | null = null;
  private initialized = false;
  private initPromise: Promise<PlatformInitInfo> | null = null;
  private initInfo: PlatformInitInfo = {
    lang: 'en',
    hasExplicitLaunchLang: false,
    platform: 'mock',
    isMock: true,
    isMobile: false,
    playerName: null,
    playerUniqueId: null,
    playerAvatar: null,
  };

  private pauseReasons = new Set<PauseReason>();
  private pauseListeners = new Set<PauseListener>();
  private overlayListeners = new Set<MockOverlayListener>();
  private currentOverlay: ExtendedMockOverlay | null = null;
  private pendingOverlayResolve: ((confirmed: boolean) => void) | null = null;

  private lastInterstitialAt = 0;
  private interstitialCooldownMs = DEFAULT_INTERSTITIAL_COOLDOWN_MS;
  private adBusy = false;

  public async init(options: SdkInitOptions = {}): Promise<PlatformInitInfo> {
    if (this.initialized) return this.initInfo;
    if (this.initPromise) return this.initPromise;

    this.initPromise = this.performInit(options);
    try {
      return await this.initPromise;
    } finally {
      this.initPromise = null;
    }
  }

  private async performInit(options: SdkInitOptions): Promise<PlatformInitInfo> {
    const buildTarget = import.meta.env.VITE_PLATFORM ?? 'auto';
    let loadedVkBridge: VkBridgeLike | undefined = options.vkBridge;

    if (!loadedVkBridge && buildTarget !== 'yandex') {
      try {
        const mod = await import('@vkontakte/vk-bridge');
        loadedVkBridge = (mod.default ?? mod) as unknown as VkBridgeLike;
      } catch {
        loadedVkBridge = undefined;
      }
    }

    this.interstitialCooldownMs =
      options.interstitialCooldownMs ?? DEFAULT_INTERSTITIAL_COOLDOWN_MS;

    const resolvedPlatform: SdkInitOptions['platform'] =
      options.platform ??
      (buildTarget === 'yandex' ? 'yandex' : buildTarget === 'vk' ? 'vk' : 'auto');

    this.bridge = await initYandexSdk({
      ...options,
      platform: resolvedPlatform,
      vkBridge: buildTarget === 'yandex' ? undefined : loadedVkBridge,
      vkCatalog: options.vkCatalog ?? IAP_PRODUCT_LIST.map((p) => p.yandexProduct),
      storageNamespace: options.storageNamespace ?? 'yandex_game_save',
      interstitialCooldownMs: this.interstitialCooldownMs,
      onPauseChange: (paused) => {
        if (paused) {
          this.addPauseReason('platform');
        } else {
          this.removePauseReason('platform');
        }
        options.onPauseChange?.(paused);
      },
    });

    const vkLaunch = buildTarget !== 'yandex' ? parseVkLaunchParams() : null;
    const urlLang = readUrlParam('lang');

    let lang: SupportedLang = this.bridge.getLanguage();
    let hasExplicitLaunchLang = false;

    if (vkLaunch?.language) {
      lang = mapVkLanguage(vkLaunch.language);
      hasExplicitLaunchLang = true;
    } else if (urlLang) {
      lang = detectLanguage(urlLang, ['ru', 'en', 'tr'], 'en');
      hasExplicitLaunchLang = true;
    } else if (!this.bridge.isMock()) {
      hasExplicitLaunchLang = true;
    }

    this.initInfo = {
      lang,
      hasExplicitLaunchLang,
      platform: this.bridge.getPlatform(),
      isMock: this.bridge.isMock(),
      isMobile: this.bridge.isMobileOrTablet(),
      playerName: this.bridge.getPlayerName(),
      playerUniqueId: this.bridge.getPlayerUniqueId?.() ?? null,
      playerAvatar: this.bridge.getPlayerAvatar?.() ?? null,
    };
    this.initialized = true;
    return this.initInfo;
  }

  public getBridge(): YandexGamesBridge {
    if (!this.bridge) {
      this.bridge = new YandexGamesBridge({
        storageNamespace: 'yandex_game_save',
        interstitialCooldownMs: this.interstitialCooldownMs,
      });
    }
    return this.bridge;
  }

  public getInitInfo(): PlatformInitInfo {
    return this.initInfo;
  }

  public getLanguage(): SupportedLang {
    return this.initInfo.lang;
  }

  public isMock(): boolean {
    return this.bridge ? this.bridge.isMock() : true;
  }

  public markGameReady(): void {
    this.bridge?.markGameReady();
  }

  public gameplayStart(): void {
    this.bridge?.gameplayStart();
  }

  public gameplayStop(): void {
    this.bridge?.gameplayStop();
  }

  public isPaused(): boolean {
    return this.pauseReasons.size > 0;
  }

  public addPauseReason(reason: PauseReason): void {
    const prev = this.isPaused();
    this.pauseReasons.add(reason);
    if (prev !== this.isPaused()) {
      this.emitPause();
    }
  }

  public removePauseReason(reason: PauseReason): void {
    const prev = this.isPaused();
    this.pauseReasons.delete(reason);
    if (prev !== this.isPaused()) {
      this.emitPause();
    }
  }

  public subscribePause(listener: PauseListener): () => void {
    this.pauseListeners.add(listener);
    listener(this.isPaused(), new Set(this.pauseReasons));
    return () => {
      this.pauseListeners.delete(listener);
    };
  }

  private emitPause(): void {
    const paused = this.isPaused();
    const snapshot = new Set(this.pauseReasons);
    for (const listener of this.pauseListeners) {
      listener(paused, snapshot);
    }
  }

  public async loadCareer(fallback: CareerState): Promise<CareerState> {
    const bridge = this.getBridge();
    const loaded = await bridge.storage.load<unknown>(CAREER_STORAGE_KEY, fallback);
    const sanitized = sanitizeCareerState(loaded, fallback);
    bridge.ads.setNoAds(Boolean(sanitized.noAdsOwned));
    bridge.audioGuard.setUserMuted(Boolean(sanitized.soundMuted));
    return sanitized;
  }

  public async saveCareer(state: CareerState, flush = false): Promise<boolean> {
    const bridge = this.getBridge();
    const budgeted = trimGhostsForBudget(state);
    return bridge.storage.save(CAREER_STORAGE_KEY, budgeted, flush);
  }

  public setNoAds(owned: boolean): void {
    this.getBridge().ads.setNoAds(owned);
  }

  public isNoAds(): boolean {
    return this.getBridge().ads.isNoAds();
  }

  public async showStickyBanner(): Promise<boolean> {
    return this.getBridge().showStickyBanner();
  }

  public async hideStickyBanner(): Promise<void> {
    await this.getBridge().hideStickyBanner();
  }

  public resetInterstitialCooldown(): void {
    this.lastInterstitialAt = 0;
    this.bridge?.ads.resetCooldown();
  }

  public async showRewarded(
    placement: RewardedPlacementId,
    lang: SupportedLang = this.initInfo.lang
  ): Promise<RewardedResult> {
    const bridge = this.getBridge();
    if (this.adBusy) {
      return { rewarded: false, error: 'ad_busy' };
    }

    this.adBusy = true;
    this.addPauseReason('ad');
    bridge.audioGuard.setAdOpen(true);

    try {
      if (!bridge.isMock()) {
        return await bridge.showRewarded(placement);
      }

      const placementCfg = REWARDED_PLACEMENTS[placement];
      const confirmed = await this.openMockOverlay({
        type: 'rewarded',
        title: t(lang, 'mock.adTitle'),
        subtitle: `${t(lang, placementCfg.nameKey)} — ${t(lang, 'mock.rewardedSubtitle')}`,
        placement,
      });

      return confirmed ? { rewarded: true } : { rewarded: false, error: 'cancelled' };
    } finally {
      bridge.audioGuard.setAdOpen(false);
      this.removePauseReason('ad');
      this.adBusy = false;
    }
  }

  public async showInterstitial(options?: {
    forceIgnoreCooldown?: boolean;
    now?: number;
    lang?: SupportedLang;
  }): Promise<InterstitialResult> {
    const bridge = this.getBridge();
    if (bridge.ads.isNoAds()) {
      return { shown: false, skippedReason: 'no_ads' };
    }
    if (this.adBusy) {
      return { shown: false, skippedReason: 'busy' };
    }

    const now = options?.now ?? Date.now();
    if (
      !options?.forceIgnoreCooldown &&
      this.lastInterstitialAt > 0 &&
      now - this.lastInterstitialAt < this.interstitialCooldownMs
    ) {
      return { shown: false, skippedReason: 'cooldown' };
    }

    this.adBusy = true;
    this.addPauseReason('ad');
    bridge.audioGuard.setAdOpen(true);

    try {
      if (!bridge.isMock()) {
        const res = await bridge.showInterstitial(options);
        if (res.shown) {
          this.lastInterstitialAt = now;
        }
        return res;
      }

      const lang = options?.lang ?? this.initInfo.lang;
      await this.openMockOverlay({
        type: 'interstitial',
        title: t(lang, 'mock.adTitle'),
        subtitle: t(lang, 'mock.interstitialSubtitle'),
      });
      this.lastInterstitialAt = now;
      return { shown: true };
    } finally {
      bridge.audioGuard.setAdOpen(false);
      this.removePauseReason('ad');
      this.adBusy = false;
    }
  }

  public getCatalog(): YandexProduct[] {
    const nativeCatalog = this.bridge?.getCatalog() ?? [];
    if (nativeCatalog.length > 0) return nativeCatalog;
    return IAP_PRODUCT_LIST.map((item) => item.yandexProduct);
  }

  public async purchase(
    productId: IapProductId,
    lang: SupportedLang = this.initInfo.lang
  ): Promise<PurchaseResult> {
    const bridge = this.getBridge();
    const product = IAP_PRODUCTS[productId];
    if (!product) {
      return { ok: false, productId, error: 'unknown_product' };
    }
    if (this.adBusy) {
      return { ok: false, productId, error: 'busy' };
    }

    this.adBusy = true;
    this.addPauseReason('iap');
    bridge.audioGuard.setAdOpen(true);

    try {
      if (!bridge.isMock()) {
        const res = await bridge.purchase(productId, product.consumable);
        if (res.ok && productId === 'no_ads') {
          this.setNoAds(true);
        }
        return res;
      }

      const confirmed = await this.openMockOverlay({
        type: 'iap',
        title: t(lang, 'mock.iapTitle'),
        subtitle: `${t(lang, product.nameKey)} — ${t(lang, product.descKey)}`,
        productId,
        priceLabel: t(lang, product.priceLabelKey),
      });

      if (!confirmed) {
        return { ok: false, productId, error: 'cancelled' };
      }

      if (productId === 'no_ads') {
        this.setNoAds(true);
      }

      return {
        ok: true,
        productId,
        purchaseToken: `mock_${productId}_${Date.now()}`,
      };
    } finally {
      bridge.audioGuard.setAdOpen(false);
      this.removePauseReason('iap');
      this.adBusy = false;
    }
  }

  public async shareRankCard(
    payload: RankSharePayload,
    options?: {
      lang?: SupportedLang;
      stadiumName?: string;
      rankLabel?: string;
    }
  ): Promise<boolean> {
    const bridge = this.getBridge();
    const lang = options?.lang ?? this.initInfo.lang;
    const stadium = STADIUMS_CONFIG.find((s) => s.id === payload.stadiumId);
    const stadiumName =
      options?.stadiumName ?? (stadium ? t(lang, stadium.nameKey) : payload.stadiumId);
    const rankLabel = options?.rankLabel ?? t(lang, `evsk.${payload.rank}_short`);
    const distLabel = t(lang, `distances.${payload.distanceId}`);
    const formattedTime = formatRaceTime(payload.timeSec);
    const shareMessage = `Speed Skating Pro • ${stadiumName} • ${distLabel}: ${formattedTime} (${rankLabel})`;

    if (!bridge.isMock() && bridge.supportsShare()) {
      return bridge.shareScore(shareMessage);
    }

    this.addPauseReason('share');
    try {
      return await this.openMockOverlay({
        type: 'wall_share',
        title: t(lang, 'mock.shareTitle'),
        subtitle: shareMessage,
        shareMessage,
        rankPayload: payload,
        stadiumName,
        rankLabel,
      });
    } finally {
      this.removePauseReason('share');
    }
  }

  public async inviteWithGhost(
    ghostEncoded: string,
    options?: {
      lang?: SupportedLang;
      playerName?: string;
      distanceId?: DistanceId;
      stadiumId?: string;
      finishTimeCs?: number;
    }
  ): Promise<boolean> {
    const bridge = this.getBridge();
    const lang = options?.lang ?? this.initInfo.lang;
    const cleanToken = ghostEncoded.replace(/^#?ghost=/, '');
    const hashToken = `#ghost=${cleanToken}`;

    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(hashToken).catch(() => {
        // Ignore clipboard denial in headless/sandbox environments
      });
    }

    const timeStr =
      options?.finishTimeCs != null ? formatRaceTime(options.finishTimeCs / 100) : '--:--.--';
    const distLabel = options?.distanceId ? t(lang, `distances.${options.distanceId}`) : '';
    const shareMessage = `${options?.playerName ?? 'Skater'} ${distLabel} ${timeStr} ${hashToken}`.trim();

    if (!bridge.isMock() && bridge.supportsInviteFriends()) {
      const invited = await bridge.inviteFriends();
      if (invited) return true;
    }

    this.addPauseReason('share');
    try {
      return await this.openMockOverlay({
        type: 'invite',
        title: t(lang, 'leaderboard.inviteFriend'),
        subtitle: shareMessage,
        shareMessage,
        ghostEncoded: cleanToken,
        rankPayload:
          options?.distanceId && options?.stadiumId && options?.finishTimeCs != null
            ? {
                rank: 'none',
                distanceId: options.distanceId,
                stadiumId: options.stadiumId,
                timeSec: options.finishTimeCs / 100,
              }
            : undefined,
      });
    } finally {
      this.removePauseReason('share');
    }
  }

  public async submitLeaderboard(
    stadiumId: string,
    distanceId: DistanceId,
    timeMs: number
  ): Promise<void> {
    const bridge = this.getBridge();
    const scoreCs = Math.max(1, Math.round(timeMs / 10));
    await bridge.submitLeaderboardScore(`${stadiumId}_${distanceId}`, scoreCs);
  }

  public async getNativeLeaderboard(
    stadiumId: string,
    distanceId: DistanceId,
    quantityTop = 10
  ): Promise<LeaderboardEntry[]> {
    return this.getBridge().getLeaderboardEntries(`${stadiumId}_${distanceId}`, quantityTop);
  }

  public async openNativeLeaderboard(scoreCs: number): Promise<boolean> {
    return this.getBridge().openNativeLeaderboard(scoreCs);
  }

  public subscribeMockOverlay(listener: MockOverlayListener): () => void {
    this.overlayListeners.add(listener);
    listener(this.currentOverlay);
    return () => {
      this.overlayListeners.delete(listener);
    };
  }

  public getCurrentMockOverlay(): ExtendedMockOverlay | null {
    return this.currentOverlay;
  }

  private openMockOverlay(overlay: ExtendedMockOverlay): Promise<boolean> {
    if (this.pendingOverlayResolve) {
      this.pendingOverlayResolve(false);
      this.pendingOverlayResolve = null;
    }
    this.currentOverlay = overlay;
    this.emitOverlay();

    return new Promise<boolean>((resolve) => {
      this.pendingOverlayResolve = resolve;
    });
  }

  public resolveMockOverlay(confirmed: boolean): void {
    const resolver = this.pendingOverlayResolve;
    this.pendingOverlayResolve = null;
    this.currentOverlay = null;
    this.emitOverlay();
    resolver?.(confirmed);
  }

  private emitOverlay(): void {
    for (const listener of this.overlayListeners) {
      listener(this.currentOverlay);
    }
  }

  public destroy(): void {
    if (this.pendingOverlayResolve) {
      this.pendingOverlayResolve(false);
      this.pendingOverlayResolve = null;
    }
    this.currentOverlay = null;
    this.emitOverlay();
    this.bridge?.destroy();
    this.bridge = null;
    this.initialized = false;
    this.pauseReasons.clear();
  }
}

export const platformService = new PlatformService();
