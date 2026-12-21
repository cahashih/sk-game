import { AdsManager } from './ads';
import { AudioFocusGuard } from './audioGuard';
import { detectLanguage } from './i18n';
import { PaymentsManager } from './payments';
import { HybridCloudStorage } from './storage';
import type {
  DeviceType,
  InterstitialResult,
  LeaderboardEntry,
  PlatformId,
  PurchaseResult,
  RawYandexSdk,
  RewardedResult,
  SdkInitOptions,
  ShortcutPromptResult,
  SupportedLang,
  YandexProduct,
} from './types';
import type { VkGamesAdapter } from './vkAdapter';
import {
  isVkLaunchEnvironment,
  mapVkLanguage,
  mapVkPlatformToDevice,
  parseVkLaunchParams,
} from './vkParams';

function detectDeviceType(sdk: RawYandexSdk | null): DeviceType {
  const info = sdk?.deviceInfo;
  if (info) {
    if (info.isMobile?.()) return 'mobile';
    if (info.isTablet?.()) return 'tablet';
    if (info.isTV?.()) return 'tv';
    if (info.isDesktop?.()) return 'desktop';
    if (info.type) return info.type;
  }
  if (typeof window !== 'undefined') {
    const coarse = window.matchMedia?.('(pointer: coarse)')?.matches ?? false;
    const narrow = Math.min(window.innerWidth || 1280, window.innerHeight || 720) <= 600;
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    if (/iPad|Tablet/i.test(ua)) return 'tablet';
    if (/Mobi|Android|iPhone|iPod/i.test(ua) || (coarse && narrow)) return 'mobile';
    if (coarse) return 'tablet';
  }
  return 'desktop';
}

export * from './types';
export { AudioFocusGuard } from './audioGuard';
export { detectLanguage, normalizeLangCode } from './i18n';
export { HybridCloudStorage } from './storage';
export { AdsManager } from './ads';
export { PaymentsManager } from './payments';
export {
  isVkLaunchEnvironment,
  mapVkLanguage,
  mapVkPlatformToDevice,
  parseVkLaunchParams,
  splitUtf8Chunks,
} from './vkParams';

export class YandexGamesBridge {
  public readonly audioGuard: AudioFocusGuard;
  public readonly storage: HybridCloudStorage;
  public readonly ads: AdsManager;
  public readonly payments: PaymentsManager;

  private rawSdk: RawYandexSdk | null = null;
  private vkAdapter: VkGamesAdapter | null = null;
  private initOptions: SdkInitOptions;
  private platform: PlatformId = 'mock';
  private isMockMode = true;
  private readyCalled = false;
  private gameplayActive = false;
  private detectedLang: SupportedLang = 'en';
  private deviceType: DeviceType = 'desktop';
  private playerUniqueId: string | null = null;
  private playerName: string | null = null;
  private playerAvatar: string | null = null;
  private vkIsFavorite = false;
  private pauseCallback?: (paused: boolean) => void;
  private platformPaused = false;
  private overlayPaused = false;
  private visibilityPaused = false;
  private blurPaused = false;
  private lastEmittedPaused = false;
  private cleanupFns: Array<() => void> = [];

  constructor(options: SdkInitOptions = {}) {
    this.initOptions = options;
    this.pauseCallback = options.onPauseChange;
    this.audioGuard = new AudioFocusGuard(false);
    this.storage = new HybridCloudStorage(options.storageNamespace ?? 'yandex_game_save');

    this.ads = new AdsManager({
      getRawSdk: () => this.rawSdk,
      getVkAdapter: () => this.vkAdapter,
      audioGuard: this.audioGuard,
      onGameplayPause: () => this.pauseForOverlay(),
      onGameplayResume: () => this.resumeFromOverlay(),
      interstitialCooldownMs: options.interstitialCooldownMs ?? 90_000,
      mockAdDelayMs: options.mockAdDelayMs ?? 450,
    });

    this.payments = new PaymentsManager({
      audioGuard: this.audioGuard,
      onGameplayPause: () => this.pauseForOverlay(),
      onGameplayResume: () => this.resumeFromOverlay(),
    });

    this.attachVisibilityLifecycle();
  }

  private wasGameplayActiveBeforeOverlay = false;

  private attachVisibilityLifecycle(): void {
    if (typeof document !== 'undefined') {
      const handleVisibility = () => {
        const hidden = Boolean(document.hidden);
        if (hidden === this.visibilityPaused) return;
        this.visibilityPaused = hidden;
        if (hidden) {
          if (this.gameplayActive) {
            this.wasGameplayActiveBeforeOverlay = true;
            this.stopGameplayInternal();
          }
          this.emitPauseChange();
        } else {
          if (this.blurPaused && typeof document.hasFocus === 'function' && document.hasFocus()) {
            this.blurPaused = false;
          }
          this.emitPauseChange();
          if (
            this.wasGameplayActiveBeforeOverlay &&
            !this.platformPaused &&
            !this.overlayPaused &&
            !this.blurPaused
          ) {
            this.wasGameplayActiveBeforeOverlay = false;
            this.gameplayStart();
          }
        }
      };
      document.addEventListener('visibilitychange', handleVisibility);
      this.cleanupFns.push(() => document.removeEventListener('visibilitychange', handleVisibility));
    }

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      const handleBlur = () => {
        if (this.blurPaused) return;
        this.blurPaused = true;
        if (this.gameplayActive) {
          this.wasGameplayActiveBeforeOverlay = true;
          this.stopGameplayInternal();
        }
        this.emitPauseChange();
      };
      const handleFocus = () => {
        if (!this.blurPaused) return;
        this.blurPaused = false;
        this.emitPauseChange();
        if (
          this.wasGameplayActiveBeforeOverlay &&
          !this.platformPaused &&
          !this.overlayPaused &&
          !this.visibilityPaused
        ) {
          this.wasGameplayActiveBeforeOverlay = false;
          this.gameplayStart();
        }
      };
      window.addEventListener('blur', handleBlur);
      window.addEventListener('focus', handleFocus);
      this.cleanupFns.push(() => {
        window.removeEventListener?.('blur', handleBlur);
        window.removeEventListener?.('focus', handleFocus);
      });
    }
  }

  private emitPauseChange(): void {
    const nextPaused =
      this.platformPaused || this.overlayPaused || this.visibilityPaused || this.blurPaused;
    if (nextPaused !== this.lastEmittedPaused) {
      this.lastEmittedPaused = nextPaused;
      this.pauseCallback?.(nextPaused);
    }
  }

  private stopGameplayInternal(): void {
    if (!this.gameplayActive) return;
    this.gameplayActive = false;
    try {
      this.rawSdk?.features?.GameplayAPI?.stop();
    } catch {
      // Safe no-op
    }
  }

  private pauseForOverlay(): void {
    if (this.gameplayActive) {
      this.wasGameplayActiveBeforeOverlay = true;
      this.stopGameplayInternal();
    }
    this.overlayPaused = true;
    this.emitPauseChange();
  }

  private resumeFromOverlay(): void {
    this.overlayPaused = false;
    this.emitPauseChange();
    if (
      this.wasGameplayActiveBeforeOverlay &&
      !this.platformPaused &&
      !this.visibilityPaused &&
      !this.blurPaused
    ) {
      this.wasGameplayActiveBeforeOverlay = false;
      this.gameplayStart();
    }
  }

  private handlePlatformPause(paused: boolean): void {
    this.platformPaused = paused;
    this.audioGuard.setSdkPaused(paused);
    if (paused) {
      if (this.gameplayActive) {
        this.wasGameplayActiveBeforeOverlay = true;
        this.stopGameplayInternal();
      }
      this.emitPauseChange();
    } else {
      this.emitPauseChange();
      if (
        this.wasGameplayActiveBeforeOverlay &&
        !this.overlayPaused &&
        !this.visibilityPaused &&
        !this.blurPaused
      ) {
        this.wasGameplayActiveBeforeOverlay = false;
        this.gameplayStart();
      }
    }
  }

  public async init(): Promise<this> {
    const buildTarget =
      (import.meta as unknown as { env?: { VITE_PLATFORM?: string } }).env?.VITE_PLATFORM ?? 'auto';
    const hasYandexSdk =
      buildTarget !== 'vk' && typeof window !== 'undefined' && Boolean(window.YaGames?.init);
    const vkLaunch = buildTarget !== 'yandex' ? parseVkLaunchParams() : null;
    const shouldUseVk =
      buildTarget !== 'yandex' &&
      (this.initOptions.platform === 'vk' ||
        (this.initOptions.platform !== 'yandex' &&
          !hasYandexSdk &&
          (Boolean(this.initOptions.vkBridge) || isVkLaunchEnvironment(undefined, undefined, null))));

    if (buildTarget !== 'yandex' && shouldUseVk && vkLaunch) {
      this.platform = 'vk';
      this.vkIsFavorite = Boolean(vkLaunch.isFavorite);
      if (this.initOptions.vkBridge) {
        const { VkGamesAdapter, createVkChunkedCloudPlayer } = await import('./vkAdapter');
        const adapter = new VkGamesAdapter(this.initOptions.vkBridge);
        this.vkAdapter = adapter;
        const embeddedOk = await adapter.init((paused) => this.handlePlatformPause(paused));
        this.isMockMode = !embeddedOk;
        this.detectedLang = vkLaunch.language
          ? mapVkLanguage(vkLaunch.language)
          : detectLanguage(null, undefined, 'ru');
        this.deviceType = mapVkPlatformToDevice(vkLaunch.platform) ?? detectDeviceType(null);

        if (adapter.isEmbedded()) {
          const vkPlayer = createVkChunkedCloudPlayer(this.initOptions.vkBridge, vkLaunch.userId);
          this.playerUniqueId = vkPlayer.getUniqueID?.() ?? null;
          this.storage.setPlayer(vkPlayer);
          const profile = await adapter.getUserInfo();
          if (profile) {
            this.playerName = profile.fullName || null;
            this.playerAvatar = profile.photoUrl || null;
          }
        }
        this.payments.initVk(adapter, this.initOptions.vkCatalog ?? []);
        return this;
      }

      // VK explicit mode without bridge instance (safe preview mock)
      this.isMockMode = true;
      this.detectedLang = vkLaunch.language
        ? mapVkLanguage(vkLaunch.language)
        : detectLanguage(null, undefined, 'ru');
      this.deviceType = mapVkPlatformToDevice(vkLaunch.platform) ?? detectDeviceType(null);
      return this;
    }

    if (buildTarget !== 'vk' && hasYandexSdk && window.YaGames?.init) {
      try {
        const sdk = await Promise.race([
          window.YaGames.init(),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('YaGames.init timeout')), 4500)
          ),
        ]);
        this.rawSdk = sdk;
        this.platform = 'yandex';
        this.isMockMode = false;
        this.detectedLang = detectLanguage(sdk.environment?.i18n?.lang);
        this.deviceType = detectDeviceType(sdk);

        sdk.on?.('game_api_pause', () => this.handlePlatformPause(true));
        sdk.on?.('game_api_resume', () => this.handlePlatformPause(false));

        // Guest-safe player init (never triggers login modal!)
        if (sdk.getPlayer) {
          try {
            const player = await sdk.getPlayer({ scopes: false });
            this.playerUniqueId = player.getUniqueID?.() ?? null;
            const rawName = player.getName?.()?.trim() ?? '';
            this.playerName = rawName ? rawName.slice(0, 48) : null;
            const rawPhoto = player.getPhoto?.('small')?.trim() ?? '';
            this.playerAvatar = rawPhoto.startsWith('https://') ? rawPhoto : null;
            this.storage.setPlayer(player);
          } catch {
            this.playerUniqueId = null;
            this.playerName = null;
            this.playerAvatar = null;
            this.storage.setPlayer(null);
          }
        }

        await this.payments.init(sdk);
        return this;
      } catch {
        this.rawSdk = null;
        this.isMockMode = true;
      }
    }

    this.platform = 'mock';
    this.detectedLang = detectLanguage(null);
    this.deviceType = detectDeviceType(null);
    return this;
  }

  public getPlatform(): PlatformId {
    return this.platform;
  }

  public isMock(): boolean {
    return this.isMockMode;
  }

  public getLanguage(): SupportedLang {
    return this.detectedLang;
  }

  public getDeviceType(): DeviceType {
    return this.deviceType;
  }

  public isMobileOrTablet(): boolean {
    return this.deviceType === 'mobile' || this.deviceType === 'tablet';
  }

  public getPlayerName(): string | null {
    return this.playerName;
  }

  public getPlayerAvatar(): string | null {
    return this.playerAvatar;
  }

  public supportsInviteFriends(): boolean {
    return this.platform === 'vk';
  }

  public supportsShare(): boolean {
    return this.platform === 'vk';
  }

  public supportsNativeLeaderboard(): boolean {
    return this.platform === 'vk';
  }

  public showStickyBanner(): Promise<boolean> {
    return this.ads.showStickyBanner();
  }

  public hideStickyBanner(): Promise<void> {
    return this.ads.hideStickyBanner();
  }

  public markGameReady(): void {
    if (this.readyCalled) return;
    this.readyCalled = true;
    try {
      this.rawSdk?.features?.LoadingAPI?.ready();
    } catch {
      // Safe no-op
    }
  }

  public isGameReadyCalled(): boolean {
    return this.readyCalled;
  }

  public gameplayStart(): void {
    if (this.platformPaused || this.overlayPaused || this.visibilityPaused || this.blurPaused) {
      this.wasGameplayActiveBeforeOverlay = true;
      return;
    }
    if (this.gameplayActive) return;
    this.gameplayActive = true;
    this.wasGameplayActiveBeforeOverlay = false;
    try {
      this.rawSdk?.features?.GameplayAPI?.start();
    } catch {
      // Safe no-op
    }
  }

  public gameplayStop(): void {
    this.wasGameplayActiveBeforeOverlay = false;
    this.stopGameplayInternal();
  }

  public showRewarded(reason?: string): Promise<RewardedResult> {
    return this.ads.showRewarded(reason);
  }

  public showInterstitial(options?: {
    forceIgnoreCooldown?: boolean;
    now?: number;
  }): Promise<InterstitialResult> {
    return this.ads.showInterstitial(options);
  }

  public getCatalog(): YandexProduct[] {
    return this.payments.getCatalog();
  }

  public purchase(productId: string, consume = false): Promise<PurchaseResult> {
    return this.payments.purchase(productId, { consume });
  }

  public async submitLeaderboardScore(leaderboardName: string, score: number): Promise<void> {
    const cleanScore = Math.max(0, Math.floor(score));
    if (!this.rawSdk) return;

    try {
      if (this.rawSdk.leaderboards?.setScore) {
        await this.rawSdk.leaderboards.setScore({ leaderboardName, score: cleanScore });
        return;
      }
      if (this.rawSdk.getLeaderboards) {
        const lb = await this.rawSdk.getLeaderboards();
        if (lb.setLeaderboardScore) {
          await lb.setLeaderboardScore(leaderboardName, cleanScore);
        }
      }
    } catch {
      // Leaderboards require authorized player on Yandex; ignore guest errors silently.
    }
  }

  public async getLeaderboardEntries(
    leaderboardName: string,
    quantityTop = 10
  ): Promise<LeaderboardEntry[]> {
    if (!this.rawSdk) return [];

    try {
      let rawEntries: Array<{
        rank: number;
        score: number;
        player?: { publicName?: string; uniqueID?: string };
      }> = [];

      if (this.rawSdk.leaderboards?.getEntries) {
        const res = await this.rawSdk.leaderboards.getEntries({
          leaderboardName,
          includeUser: true,
          quantityTop,
        });
        rawEntries = res?.entries ?? [];
      } else if (this.rawSdk.getLeaderboards) {
        const lb = await this.rawSdk.getLeaderboards();
        if (lb.getLeaderboardEntries) {
          const res = await lb.getLeaderboardEntries(leaderboardName, {
            includeUser: true,
            quantityTop,
          });
          rawEntries = res?.entries ?? [];
        } else if (lb.getEntries) {
          const res = await lb.getEntries({
            leaderboardName,
            includeUser: true,
            quantityTop,
          });
          rawEntries = res?.entries ?? [];
        }
      }

      return rawEntries.map((entry) => ({
        rank: entry.rank,
        score: entry.score,
        playerName: entry.player?.publicName?.trim() || 'Player',
        isCurrentPlayer: Boolean(
          this.playerUniqueId && entry.player?.uniqueID === this.playerUniqueId
        ),
      }));
    } catch {
      return [];
    }
  }

  public isVkFavorite(): boolean {
    return this.vkIsFavorite;
  }

  public getPlayerUniqueId(): string | null {
    return this.playerUniqueId;
  }

  public async canShowShortcut(): Promise<boolean> {
    if (this.platform === 'vk') {
      if (this.vkIsFavorite) return false;
      if (this.vkAdapter) {
        return this.vkAdapter.canAddToFavorites();
      }
      return true;
    }
    if (this.isMockMode || !this.rawSdk?.shortcut?.canShowPrompt) {
      return false;
    }
    try {
      const res = await this.rawSdk.shortcut.canShowPrompt();
      return Boolean(res?.canShow);
    } catch {
      return false;
    }
  }

  public async promptShortcutDetailed(): Promise<ShortcutPromptResult> {
    if (this.platform === 'vk' && this.vkAdapter) {
      if (this.vkIsFavorite) return { ok: true };
      const res = await this.vkAdapter.addToFavoritesDetailed();
      if (res.ok) this.vkIsFavorite = true;
      return res;
    }
    if (!this.rawSdk?.shortcut?.showPrompt) {
      return { ok: false, unsupported: true, error: 'shortcut_unsupported' };
    }
    try {
      const res = await this.rawSdk.shortcut.showPrompt();
      const accepted = res?.outcome === 'accepted';
      return { ok: accepted, cancelled: !accepted };
    } catch (err) {
      return { ok: false, cancelled: false, error: String(err ?? 'shortcut_error') };
    }
  }

  public async promptShortcut(): Promise<boolean> {
    return (await this.promptShortcutDetailed()).ok;
  }

  public async inviteFriends(): Promise<boolean> {
    if (!this.vkAdapter) return false;
    return this.vkAdapter.inviteFriends();
  }

  public async shareScore(message: string): Promise<boolean> {
    if (!this.vkAdapter) return false;
    return this.vkAdapter.shareWallPost(message);
  }

  public async openNativeLeaderboard(score: number): Promise<boolean> {
    if (!this.vkAdapter) return false;
    return this.vkAdapter.openLeaderboard(score);
  }

  public async tryRequestReview(): Promise<boolean> {
    if (this.platform === 'vk' && this.vkAdapter) {
      return this.vkAdapter.recommend();
    }
    if (!this.rawSdk?.feedback?.canReview || !this.rawSdk.feedback.requestReview) {
      return false;
    }
    try {
      const check = await this.rawSdk.feedback.canReview();
      if (!check.value) return false;
      const res = await this.rawSdk.feedback.requestReview();
      return Boolean(res.feedbackSent);
    } catch {
      return false;
    }
  }

  public destroy(): void {
    for (const fn of this.cleanupFns) {
      fn();
    }
    this.cleanupFns = [];
    this.vkAdapter?.destroy();
    this.vkAdapter = null;
    this.gameplayStop();
    this.audioGuard.destroy();
  }
}

export async function initYandexSdk(options?: SdkInitOptions): Promise<YandexGamesBridge> {
  const bridge = new YandexGamesBridge(options);
  return bridge.init();
}
