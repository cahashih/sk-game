export type SupportedLang = 'ru' | 'en' | 'tr';
export type DeviceType = 'desktop' | 'mobile' | 'tablet' | 'tv';
export type PlatformId = 'yandex' | 'vk' | 'mock';

export interface VkBridgeEvent {
  detail?: {
    type?: string;
    data?: Record<string, unknown>;
  };
}

export interface VkBridgeLike {
  send: (method: string, params?: Record<string, unknown>) => Promise<Record<string, unknown>>;
  subscribe?: (listener: (event: VkBridgeEvent) => void) => void;
  unsubscribe?: (listener: (event: VkBridgeEvent) => void) => void;
  supportsAsync?: (method: string) => Promise<boolean>;
  isWebView?: () => boolean;
  isEmbedded?: () => boolean;
}

export interface VkLaunchParams {
  appId?: string;
  userId?: string;
  language?: string;
  platform?: string;
  isFavorite?: boolean;
  explicitVk: boolean;
}

export interface YandexProduct {
  id: string;
  title: string;
  description: string;
  imageURI?: string;
  price: string;
  priceValue: string;
  priceCurrencyCode: string;
  getPriceCurrencyImage?: (size?: 'small' | 'medium' | 'svg') => string;
}

export interface YandexPurchase {
  productID: string;
  purchaseToken: string;
  developerPayload?: string;
}

export interface YandexPaymentsApi {
  getCatalog: () => Promise<YandexProduct[]>;
  getPurchases: () => Promise<YandexPurchase[]>;
  purchase: (options: { id: string; developerPayload?: string }) => Promise<YandexPurchase>;
  consumePurchase: (purchaseToken: string) => Promise<void>;
}

export interface YandexPlayerApi {
  getMode?: () => 'lite' | 'full';
  getName?: () => string;
  getPhoto?: (size: 'small' | 'medium' | 'large') => string;
  getUniqueID?: () => string;
  getData: (keys?: string[]) => Promise<Record<string, unknown>>;
  setData: (data: Record<string, unknown>, flush?: boolean) => Promise<void>;
}

export interface VkUserProfile {
  id?: number;
  firstName: string;
  lastName: string;
  fullName: string;
  photoUrl?: string;
}

export interface LeaderboardEntry {
  rank: number;
  score: number;
  playerName: string;
  isCurrentPlayer?: boolean;
}

export interface YandexLeaderboardsApi {
  setScore?: (options: { leaderboardName: string; score: number; extraData?: string }) => Promise<void>;
  setLeaderboardScore?: (leaderboardName: string, score: number, extraData?: string) => Promise<void>;
  getEntries?: (options: {
    leaderboardName: string;
    includeUser?: boolean;
    quantityTop?: number;
  }) => Promise<{
    entries: Array<{
      rank: number;
      score: number;
      player?: { publicName?: string; uniqueID?: string };
    }>;
  }>;
  getLeaderboardEntries?: (
    leaderboardName: string,
    options?: {
      includeUser?: boolean;
      quantityTop?: number;
      quantityAround?: number;
    }
  ) => Promise<{
    entries: Array<{
      rank: number;
      score: number;
      player?: { publicName?: string; uniqueID?: string };
    }>;
  }>;
}

export interface RawYandexSdk {
  environment?: {
    i18n?: {
      lang?: string;
      tld?: string;
    };
  };
  deviceInfo?: {
    type?: DeviceType;
    isMobile?: () => boolean;
    isDesktop?: () => boolean;
    isTablet?: () => boolean;
    isTV?: () => boolean;
  };
  features?: {
    LoadingAPI?: {
      ready: () => void;
    };
    GameplayAPI?: {
      start: () => void;
      stop: () => void;
    };
  };
  adv?: {
    showFullscreenAdv?: (options: {
      callbacks?: {
        onOpen?: () => void;
        onClose?: (wasShown: boolean) => void;
        onError?: (error: unknown) => void;
      };
    }) => void;
    showRewardedVideo?: (options: {
      callbacks?: {
        onOpen?: () => void;
        onRewarded?: () => void;
        onClose?: () => void;
        onError?: (error: unknown) => void;
      };
    }) => void;
    showBannerAdv?: () => Promise<{ stickyAdvIsShowing?: boolean; reason?: string } | void>;
    hideBannerAdv?: () => Promise<{ stickyAdvIsShowing?: boolean } | void>;
    getBannerAdvStatus?: () => Promise<{ stickyAdvIsShowing: boolean; reason?: string }>;
  };
  feedback?: {
    canReview?: () => Promise<{ value: boolean; reason?: string }>;
    requestReview?: () => Promise<{ feedbackSent: boolean }>;
  };
  shortcut?: {
    canShowPrompt?: () => Promise<{ canShow: boolean }>;
    showPrompt?: () => Promise<{ outcome: 'accepted' | 'rejected' | string }>;
  };
  leaderboards?: YandexLeaderboardsApi;
  getLeaderboards?: () => Promise<YandexLeaderboardsApi>;
  getPlayer?: (options?: { scopes?: boolean }) => Promise<YandexPlayerApi>;
  getPayments?: (options?: { signed?: boolean }) => Promise<YandexPaymentsApi>;
  on?: (eventName: string, callback: () => void) => void;
  off?: (eventName: string, callback: () => void) => void;
}

declare global {
  interface Window {
    YaGames?: {
      init: (options?: Record<string, unknown>) => Promise<RawYandexSdk>;
    };
  }
}

export interface RewardedResult {
  rewarded: boolean;
  error?: string;
}

export interface InterstitialResult {
  shown: boolean;
  skippedReason?: 'cooldown' | 'no_ads' | 'busy' | 'error';
}

export interface PurchaseResult {
  ok: boolean;
  productId: string;
  purchaseToken?: string;
  error?: string;
}

export interface ShortcutPromptResult {
  ok: boolean;
  cancelled?: boolean;
  unsupported?: boolean;
  error?: string;
}

export interface SdkInitOptions {
  platform?: 'auto' | 'yandex' | 'vk';
  vkBridge?: VkBridgeLike;
  vkCatalog?: YandexProduct[];
  storageNamespace?: string;
  mockAdDelayMs?: number;
  interstitialCooldownMs?: number;
  onPauseChange?: (paused: boolean) => void;
}
