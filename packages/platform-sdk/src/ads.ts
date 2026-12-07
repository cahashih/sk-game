import type { AudioFocusGuard } from './audioGuard';
import type { InterstitialResult, RawYandexSdk, RewardedResult } from './types';
import type { VkGamesAdapter } from './vkAdapter';

const AD_TIMEOUT_MS = 45_000;

function isLocalMockHost(): boolean {
  if (typeof window === 'undefined') return true;
  const host = (window.location?.hostname || '').toLowerCase();
  return !host || host === 'localhost' || host === '127.0.0.1';
}

export interface AdsManagerDeps {
  getRawSdk: () => RawYandexSdk | null;
  getVkAdapter?: () => VkGamesAdapter | null;
  audioGuard: AudioFocusGuard;
  onGameplayPause: () => void;
  onGameplayResume: () => void;
  interstitialCooldownMs: number;
  mockAdDelayMs: number;
}

export class AdsManager {
  private deps: AdsManagerDeps;
  private adBusy = false;
  private lastInterstitialAt = 0;
  private noAdsEnabled = false;

  constructor(deps: AdsManagerDeps) {
    this.deps = deps;
  }

  public setNoAds(enabled: boolean): void {
    this.noAdsEnabled = enabled;
    if (enabled) {
      void this.hideStickyBanner();
    }
  }

  public async showStickyBanner(): Promise<boolean> {
    if (this.noAdsEnabled) return false;
    const vk = this.deps.getVkAdapter?.();
    if (vk) {
      return vk.showBanner();
    }
    const sdk = this.deps.getRawSdk();
    if (!sdk?.adv?.showBannerAdv) return false;
    try {
      if (sdk.adv.getBannerAdvStatus) {
        const status = await sdk.adv.getBannerAdvStatus();
        if (status.stickyAdvIsShowing) return true;
        if (status.reason === 'ADV_IS_NOT_CONNECTED' || status.reason === 'UNKNOWN') {
          return false;
        }
      }
      await sdk.adv.showBannerAdv();
      return true;
    } catch {
      return false;
    }
  }

  public async hideStickyBanner(): Promise<void> {
    const vk = this.deps.getVkAdapter?.();
    if (vk) {
      await vk.hideBanner();
      return;
    }
    const sdk = this.deps.getRawSdk();
    if (!sdk?.adv?.hideBannerAdv) return;
    try {
      await sdk.adv.hideBannerAdv();
    } catch {
      // Safe no-op
    }
  }

  public isNoAds(): boolean {
    return this.noAdsEnabled;
  }

  public resetCooldown(): void {
    this.lastInterstitialAt = 0;
  }

  public async showRewarded(_reason = 'reward'): Promise<RewardedResult> {
    if (this.adBusy) {
      return { rewarded: false, error: 'ad_busy' };
    }

    const vk = this.deps.getVkAdapter?.();
    const sdk = this.deps.getRawSdk();
    this.adBusy = true;

    if (vk) {
      if (vk.isEmbedded()) {
        this.deps.audioGuard.setAdOpen(true);
        this.deps.onGameplayPause();
        let timer: ReturnType<typeof setTimeout> | null = null;
        try {
          return await Promise.race([
            vk.showRewarded(),
            new Promise<RewardedResult>((resolve) => {
              timer = setTimeout(() => resolve({ rewarded: false, error: 'ad_timeout' }), AD_TIMEOUT_MS);
            }),
          ]);
        } finally {
          if (timer) clearTimeout(timer);
          this.deps.audioGuard.setAdOpen(false);
          this.deps.onGameplayResume();
          this.adBusy = false;
        }
      }
      if (!isLocalMockHost()) {
        this.adBusy = false;
        return { rewarded: false, error: 'vk_not_embedded' };
      }
    }

    if (!sdk?.adv?.showRewardedVideo) {
      // Safe localhost mock mode
      this.deps.audioGuard.setAdOpen(true);
      this.deps.onGameplayPause();
      if (this.deps.mockAdDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, this.deps.mockAdDelayMs));
      }
      this.deps.audioGuard.setAdOpen(false);
      this.deps.onGameplayResume();
      this.adBusy = false;
      return { rewarded: true };
    }

    return new Promise<RewardedResult>((resolve) => {
      let rewarded = false;
      let finished = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const finish = (result: RewardedResult) => {
        if (finished) return;
        finished = true;
        if (timer) clearTimeout(timer);
        this.deps.audioGuard.setAdOpen(false);
        this.deps.onGameplayResume();
        this.adBusy = false;
        resolve(result);
      };

      timer = setTimeout(() => finish({ rewarded: false, error: 'ad_timeout' }), AD_TIMEOUT_MS);
      this.deps.audioGuard.setAdOpen(true);
      this.deps.onGameplayPause();

      try {
        sdk.adv!.showRewardedVideo!({
          callbacks: {
            onOpen: () => {
              this.deps.audioGuard.setAdOpen(true);
              this.deps.onGameplayPause();
            },
            onRewarded: () => {
              rewarded = true;
            },
            onClose: () => {
              finish({ rewarded });
            },
            onError: (err) => {
              finish({ rewarded: false, error: String(err ?? 'rewarded_error') });
            },
          },
        });
      } catch (err) {
        finish({ rewarded: false, error: String(err) });
      }
    });
  }

  public async showInterstitial(options?: {
    forceIgnoreCooldown?: boolean;
    now?: number;
  }): Promise<InterstitialResult> {
    if (this.noAdsEnabled) {
      return { shown: false, skippedReason: 'no_ads' };
    }
    if (this.adBusy) {
      return { shown: false, skippedReason: 'busy' };
    }

    const now = options?.now ?? Date.now();
    if (
      !options?.forceIgnoreCooldown &&
      this.lastInterstitialAt > 0 &&
      now - this.lastInterstitialAt < this.deps.interstitialCooldownMs
    ) {
      return { shown: false, skippedReason: 'cooldown' };
    }

    const vk = this.deps.getVkAdapter?.();
    const sdk = this.deps.getRawSdk();
    this.adBusy = true;

    if (vk) {
      if (vk.isEmbedded()) {
        this.deps.audioGuard.setAdOpen(true);
        this.deps.onGameplayPause();
        let timer: ReturnType<typeof setTimeout> | null = null;
        try {
          const shown = await Promise.race([
            vk.showInterstitial(),
            new Promise<boolean>((resolve) => {
              timer = setTimeout(() => resolve(false), AD_TIMEOUT_MS);
            }),
          ]);
          if (shown) {
            this.lastInterstitialAt = now;
          }
          return { shown, skippedReason: shown ? undefined : 'error' };
        } finally {
          if (timer) clearTimeout(timer);
          this.deps.audioGuard.setAdOpen(false);
          this.deps.onGameplayResume();
          this.adBusy = false;
        }
      }
      if (!isLocalMockHost()) {
        this.adBusy = false;
        return { shown: false, skippedReason: 'error' };
      }
    }

    if (!sdk?.adv?.showFullscreenAdv) {
      this.deps.audioGuard.setAdOpen(true);
      this.deps.onGameplayPause();
      if (this.deps.mockAdDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, Math.min(this.deps.mockAdDelayMs, 350)));
      }
      this.lastInterstitialAt = now;
      this.deps.audioGuard.setAdOpen(false);
      this.deps.onGameplayResume();
      this.adBusy = false;
      return { shown: true };
    }

    return new Promise<InterstitialResult>((resolve) => {
      let finished = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const finish = (result: InterstitialResult) => {
        if (finished) return;
        finished = true;
        if (timer) clearTimeout(timer);
        if (result.shown) {
          this.lastInterstitialAt = now;
        }
        this.deps.audioGuard.setAdOpen(false);
        this.deps.onGameplayResume();
        this.adBusy = false;
        resolve(result);
      };

      timer = setTimeout(() => finish({ shown: false, skippedReason: 'error' }), AD_TIMEOUT_MS);
      this.deps.audioGuard.setAdOpen(true);
      this.deps.onGameplayPause();

      try {
        sdk.adv!.showFullscreenAdv!({
          callbacks: {
            onOpen: () => {
              this.deps.audioGuard.setAdOpen(true);
              this.deps.onGameplayPause();
            },
            onClose: (wasShown) => {
              finish({ shown: Boolean(wasShown) });
            },
            onError: () => {
              finish({ shown: false, skippedReason: 'error' });
            },
          },
        });
      } catch {
        finish({ shown: false, skippedReason: 'error' });
      }
    });
  }
}
