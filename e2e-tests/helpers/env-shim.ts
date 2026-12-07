import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  RawYandexSdk,
  VkBridgeEvent,
  VkBridgeLike,
  YandexPlayerApi,
  YandexProduct,
  YandexPurchase,
} from '@yandex-sdk';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_SRC_ROOT = path.resolve(__dirname, '../../src');

type EventListenerFn = (event: unknown) => void;

export interface SpyEvent {
  type: string;
  defaultPrevented: boolean;
  preventDefault: () => void;
  [key: string]: unknown;
}

export interface SpyEventTarget {
  addEventListener: (type: string, listener: EventListenerFn) => void;
  removeEventListener: (type: string, listener: EventListenerFn) => void;
  dispatchEvent: (event: string | { type: string; [key: string]: unknown }) => boolean;
  getListenerCount: (type: string) => number;
}

function createSpyEventTarget(): SpyEventTarget {
  const listeners = new Map<string, Set<EventListenerFn>>();
  return {
    addEventListener(type: string, listener: EventListenerFn) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(listener);
    },
    removeEventListener(type: string, listener: EventListenerFn) {
      listeners.get(type)?.delete(listener);
    },
    dispatchEvent(eventInput: string | { type: string; [key: string]: unknown }): boolean {
      const base: { type: string; [key: string]: unknown } =
        typeof eventInput === 'string' ? { type: eventInput } : { ...eventInput };
      let prevented = Boolean(base.defaultPrevented);
      const eventObj: SpyEvent = {
        ...base,
        type: base.type,
        get defaultPrevented() {
          return prevented;
        },
        preventDefault() {
          prevented = true;
        },
      };
      const set = listeners.get(eventObj.type);
      if (set) {
        for (const fn of [...set]) {
          fn(eventObj);
        }
      }
      return !prevented;
    },
    getListenerCount(type: string): number {
      return listeners.get(type)?.size ?? 0;
    },
  };
}

export interface MockAudioParam {
  value: number;
  setValueAtTime: (value: number, startTime: number) => MockAudioParam;
  linearRampToValueAtTime: (value: number, endTime: number) => MockAudioParam;
  exponentialRampToValueAtTime: (value: number, endTime: number) => MockAudioParam;
}

function createAudioParam(initial = 0): MockAudioParam {
  const param: MockAudioParam = {
    value: initial,
    setValueAtTime(v: number) {
      param.value = v;
      return param;
    },
    linearRampToValueAtTime(v: number) {
      param.value = v;
      return param;
    },
    exponentialRampToValueAtTime(v: number) {
      param.value = v;
      return param;
    },
  };
  return param;
}

export interface MockAudioContextInstance {
  state: 'running' | 'suspended';
  currentTime: number;
  destination: { kind: 'destination' };
  createOscillator: () => {
    type: string;
    frequency: MockAudioParam;
    connect: (dest: unknown) => unknown;
    disconnect: () => void;
    start: (when?: number) => void;
    stop: (when?: number) => void;
  };
  createGain: () => {
    gain: MockAudioParam;
    connect: (dest: unknown) => unknown;
    disconnect: () => void;
  };
  suspend: () => Promise<void>;
  resume: () => Promise<void>;
  close: () => Promise<void>;
}

export interface AudioContextSpy {
  contexts: MockAudioContextInstance[];
  oscillatorsCreated: number;
  gainsCreated: number;
  nodesCreated: number;
  suspendCalls: number;
  resumeCalls: number;
  lastState: 'running' | 'suspended' | null;
  reset: () => void;
}

export interface MockLocalStorage {
  readonly length: number;
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
  clear: () => void;
  key: (index: number) => string | null;
}

export interface BrowserEnvOptions {
  lang?: string;
  languages?: string[];
  hidden?: boolean;
  title?: string;
  htmlLang?: string;
  locationUrl?: string;
  innerWidth?: number;
  innerHeight?: number;
  devicePixelRatio?: number;
  coarsePointer?: boolean;
  initialStorage?: Record<string, string>;
  yaGames?: {
    init: (options?: Record<string, unknown>) => Promise<RawYandexSdk>;
  } | null;
  initialAudioState?: 'running' | 'suspended';
}

export interface BrowserEnvHandle {
  window: Record<string, unknown> & SpyEventTarget;
  document: {
    documentElement: { lang: string };
    title: string;
    hidden: boolean;
    visibilityState: 'visible' | 'hidden';
  } & SpyEventTarget;
  localStorage: MockLocalStorage;
  storageMap: Map<string, string>;
  navigator: { language: string; languages: string[]; userAgent: string };
  audioSpy: AudioContextSpy;
  setVisibilityHidden: (hidden: boolean) => void;
  blurWindow: () => void;
  focusWindow: () => void;
  pageHide: () => void;
  pageShow: () => void;
  clearPendingTimers: () => number;
  restore: () => void;
}

const GLOBAL_KEYS = [
  'window',
  'document',
  'localStorage',
  'navigator',
  'AudioContext',
  'webkitAudioContext',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'devicePixelRatio',
] as const;

type GlobalKey = (typeof GLOBAL_KEYS)[number];

let savedDescriptors: Map<GlobalKey, PropertyDescriptor | undefined> | null = null;

const TIMER_WRAPPER_META = Symbol('env-shim.timer-wrapper-meta');

interface TimerWrapperMeta {
  baseSetTimeout: typeof setTimeout;
  baseClearTimeout: typeof clearTimeout;
  origSetTimeoutDesc: PropertyDescriptor | undefined;
  origClearTimeoutDesc: PropertyDescriptor | undefined;
}

type MarkedTimerFn<T> = T & {
  [TIMER_WRAPPER_META]?: TimerWrapperMeta;
  hadOwnProperty?: boolean;
};

function getTimerWrapperMeta(fn: unknown): TimerWrapperMeta | undefined {
  if (typeof fn !== 'function') return undefined;
  return (fn as MarkedTimerFn<unknown>)[TIMER_WRAPPER_META];
}

const trackedTimers = new Map<ReturnType<typeof setTimeout>, () => void>();
let timerTrackingActive = false;
let savedTimerDescriptors: {
  setTimeout: PropertyDescriptor | undefined;
  clearTimeout: PropertyDescriptor | undefined;
} | null = null;
let installedTimerWrappers: {
  setTimeout: typeof setTimeout;
  clearTimeout: typeof clearTimeout;
} | null = null;

function clearTrackedTimers(): number {
  const cancellers = [...trackedTimers.values()];
  trackedTimers.clear();
  for (const cancel of cancellers) {
    try {
      cancel();
    } catch {
      // Ignore stale timer cancellation errors
    }
  }
  return cancellers.length;
}

function installTimerTracking(): void {
  const currentSetTimeout = globalThis.setTimeout;
  const currentClearTimeout = globalThis.clearTimeout;
  const existingSetMeta = getTimerWrapperMeta(currentSetTimeout);
  const existingClearMeta = getTimerWrapperMeta(currentClearTimeout);

  if (existingSetMeta && existingClearMeta) {
    if (savedTimerDescriptors === null) {
      savedTimerDescriptors = {
        setTimeout: existingSetMeta.origSetTimeoutDesc,
        clearTimeout: existingClearMeta.origClearTimeoutDesc,
      };
    }
    installedTimerWrappers = {
      setTimeout: currentSetTimeout,
      clearTimeout: currentClearTimeout,
    };
    timerTrackingActive = true;
    return;
  }

  const origSetTimeoutDesc = existingSetMeta
    ? existingSetMeta.origSetTimeoutDesc
    : Object.getOwnPropertyDescriptor(globalThis, 'setTimeout');
  const origClearTimeoutDesc = existingClearMeta
    ? existingClearMeta.origClearTimeoutDesc
    : Object.getOwnPropertyDescriptor(globalThis, 'clearTimeout');

  if (savedTimerDescriptors === null) {
    savedTimerDescriptors = {
      setTimeout: origSetTimeoutDesc,
      clearTimeout: origClearTimeoutDesc,
    };
  }

  const baseNativeSetTimeout = existingSetMeta
    ? existingSetMeta.baseSetTimeout
    : currentSetTimeout;
  const baseNativeClearTimeout = existingClearMeta
    ? existingClearMeta.baseClearTimeout
    : currentClearTimeout;

  const wrappedSetTimeout = ((
    handler: TimerHandler,
    timeout?: number,
    ...args: unknown[]
  ): ReturnType<typeof setTimeout> => {
    if (!timerTrackingActive) {
      return baseNativeSetTimeout(handler, timeout, ...args) as unknown as ReturnType<
        typeof setTimeout
      >;
    }
    let fired = false;
    let timerId!: ReturnType<typeof setTimeout>;
    if (typeof handler === 'function') {
      const fn = handler as (...cbArgs: unknown[]) => unknown;
      const wrappedFn = (...cbArgs: unknown[]) => {
        fired = true;
        trackedTimers.delete(timerId);
        return fn(...cbArgs);
      };
      timerId = baseNativeSetTimeout(wrappedFn, timeout, ...args) as unknown as ReturnType<
        typeof setTimeout
      >;
    } else {
      timerId = baseNativeSetTimeout(handler, timeout, ...args) as unknown as ReturnType<
        typeof setTimeout
      >;
    }
    if (!fired) {
      trackedTimers.set(timerId, () => baseNativeClearTimeout(timerId));
    }
    return timerId;
  }) as unknown as MarkedTimerFn<typeof setTimeout>;

  const wrappedClearTimeout = ((id?: ReturnType<typeof setTimeout>): void => {
    if (!timerTrackingActive) {
      baseNativeClearTimeout(id);
      return;
    }
    if (id !== undefined) {
      trackedTimers.delete(id);
    }
    baseNativeClearTimeout(id);
  }) as unknown as MarkedTimerFn<typeof clearTimeout>;

  const meta: TimerWrapperMeta = {
    baseSetTimeout: baseNativeSetTimeout,
    baseClearTimeout: baseNativeClearTimeout,
    origSetTimeoutDesc,
    origClearTimeoutDesc,
  };
  Object.defineProperty(wrappedSetTimeout, TIMER_WRAPPER_META, {
    value: meta,
    configurable: true,
  });
  Object.defineProperty(wrappedClearTimeout, TIMER_WRAPPER_META, {
    value: meta,
    configurable: true,
  });

  const hadOwnSet = (baseNativeSetTimeout as MarkedTimerFn<typeof setTimeout>)
    ?.hadOwnProperty;
  if (hadOwnSet !== undefined) {
    wrappedSetTimeout.hadOwnProperty = hadOwnSet;
  }
  const hadOwnClear = (
    baseNativeClearTimeout as MarkedTimerFn<typeof clearTimeout>
  )?.hadOwnProperty;
  if (hadOwnClear !== undefined) {
    wrappedClearTimeout.hadOwnProperty = hadOwnClear;
  }

  installedTimerWrappers = {
    setTimeout: wrappedSetTimeout,
    clearTimeout: wrappedClearTimeout,
  };
  timerTrackingActive = true;

  Object.defineProperty(globalThis, 'setTimeout', {
    value: wrappedSetTimeout,
    configurable: true,
    writable: true,
    enumerable: true,
  });
  Object.defineProperty(globalThis, 'clearTimeout', {
    value: wrappedClearTimeout,
    configurable: true,
    writable: true,
    enumerable: true,
  });
}

function restoreTimerTracking(): void {
  clearTrackedTimers();
  timerTrackingActive = false;

  if (savedTimerDescriptors !== null) {
    if (
      installedTimerWrappers !== null &&
      globalThis.setTimeout === installedTimerWrappers.setTimeout
    ) {
      if (savedTimerDescriptors.setTimeout === undefined) {
        Reflect.deleteProperty(globalThis, 'setTimeout');
      } else {
        Object.defineProperty(
          globalThis,
          'setTimeout',
          savedTimerDescriptors.setTimeout
        );
      }
    }
    if (
      installedTimerWrappers !== null &&
      globalThis.clearTimeout === installedTimerWrappers.clearTimeout
    ) {
      if (savedTimerDescriptors.clearTimeout === undefined) {
        Reflect.deleteProperty(globalThis, 'clearTimeout');
      } else {
        Object.defineProperty(
          globalThis,
          'clearTimeout',
          savedTimerDescriptors.clearTimeout
        );
      }
    }
    savedTimerDescriptors = null;
    installedTimerWrappers = null;
  }
}

function captureOriginalDescriptors(): void {
  if (savedDescriptors !== null) return;
  savedDescriptors = new Map();
  for (const key of GLOBAL_KEYS) {
    savedDescriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  }
}

function setGlobalProp(key: GlobalKey, value: unknown): void {
  Object.defineProperty(globalThis, key, {
    value,
    configurable: true,
    writable: true,
    enumerable: true,
  });
}

export function restoreBrowserEnv(): void {
  restoreTimerTracking();

  if (savedDescriptors === null) return;
  for (const [key, desc] of savedDescriptors.entries()) {
    if (desc === undefined) {
      Reflect.deleteProperty(globalThis, key);
    } else {
      Object.defineProperty(globalThis, key, desc);
    }
  }
  savedDescriptors = null;
}

export function installBrowserEnv(opts: BrowserEnvOptions = {}): BrowserEnvHandle {
  captureOriginalDescriptors();
  installTimerTracking();

  const lang = opts.lang ?? 'en-US';
  const languages = opts.languages ?? [lang];
  let isHidden = Boolean(opts.hidden);

  const storageMap = new Map<string, string>(
    Object.entries(opts.initialStorage ?? {})
  );
  const localStorageShim: MockLocalStorage = {
    get length() {
      return storageMap.size;
    },
    getItem(key: string) {
      return storageMap.has(key) ? (storageMap.get(key) ?? null) : null;
    },
    setItem(key: string, value: string) {
      storageMap.set(key, String(value));
    },
    removeItem(key: string) {
      storageMap.delete(key);
    },
    clear() {
      storageMap.clear();
    },
    key(index: number) {
      return [...storageMap.keys()][index] ?? null;
    },
  };

  const docTarget = createSpyEventTarget();
  const documentShim = {
    documentElement: { lang: opts.htmlLang ?? 'ru' },
    title: opts.title ?? 'Speed Skating Pro',
    get hidden() {
      return isHidden;
    },
    set hidden(val: boolean) {
      isHidden = Boolean(val);
    },
    get visibilityState(): 'visible' | 'hidden' {
      return isHidden ? 'hidden' : 'visible';
    },
    createElement(tag: string) {
      return {
        tagName: tag.toUpperCase(),
        style: {},
        setAttribute() {},
        appendChild() {},
        addEventListener() {},
        removeEventListener() {},
      };
    },
    ...docTarget,
  };

  const navigatorShim = {
    language: lang,
    languages,
    userAgent: opts.coarsePointer
      ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)'
      : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
  };

  const audioSpy: AudioContextSpy = {
    contexts: [],
    oscillatorsCreated: 0,
    gainsCreated: 0,
    nodesCreated: 0,
    suspendCalls: 0,
    resumeCalls: 0,
    lastState: null,
    reset() {
      audioSpy.contexts.length = 0;
      audioSpy.oscillatorsCreated = 0;
      audioSpy.gainsCreated = 0;
      audioSpy.nodesCreated = 0;
      audioSpy.suspendCalls = 0;
      audioSpy.resumeCalls = 0;
      audioSpy.lastState = null;
    },
  };

  const initialAudioState = opts.initialAudioState ?? 'running';

  class MockAudioContext implements MockAudioContextInstance {
    public state: 'running' | 'suspended' = initialAudioState;
    public currentTime = 0;
    public destination = { kind: 'destination' as const };

    constructor() {
      audioSpy.contexts.push(this);
      audioSpy.lastState = this.state;
    }

    public createOscillator() {
      audioSpy.oscillatorsCreated += 1;
      audioSpy.nodesCreated += 1;
      return {
        type: 'sine',
        frequency: createAudioParam(440),
        connect(dest: unknown) {
          return dest;
        },
        disconnect() {},
        start() {},
        stop() {},
      };
    }

    public createGain() {
      audioSpy.gainsCreated += 1;
      audioSpy.nodesCreated += 1;
      return {
        gain: createAudioParam(1),
        connect(dest: unknown) {
          return dest;
        },
        disconnect() {},
      };
    }

    public async suspend(): Promise<void> {
      audioSpy.suspendCalls += 1;
      this.state = 'suspended';
      audioSpy.lastState = 'suspended';
    }

    public async resume(): Promise<void> {
      audioSpy.resumeCalls += 1;
      this.state = 'running';
      audioSpy.lastState = 'running';
    }

    public async close(): Promise<void> {
      this.state = 'suspended';
      audioSpy.lastState = 'suspended';
    }
  }

  const parsedUrl = new URL(opts.locationUrl ?? 'http://127.0.0.1:5173/');
  const dpr = opts.devicePixelRatio ?? 1;
  const innerWidth = opts.innerWidth ?? 1280;
  const innerHeight = opts.innerHeight ?? 720;

  let rafSeq = 1;
  const rafTimers = new Map<number, ReturnType<typeof setTimeout>>();
  const raf = (cb: (ts: number) => void): number => {
    const id = rafSeq++;
    const timer = globalThis.setTimeout(() => {
      rafTimers.delete(id);
      cb(performance.now());
    }, 16);
    rafTimers.set(id, timer);
    return id;
  };
  const cancelRaf = (id: number): void => {
    const timer = rafTimers.get(id);
    if (timer !== undefined) {
      globalThis.clearTimeout(timer);
      rafTimers.delete(id);
    }
  };

  const matchMedia = (query: string) => ({
    matches: query.includes('coarse') ? Boolean(opts.coarsePointer) : false,
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => false,
  });

  const winTarget = createSpyEventTarget();
  const windowShim: Record<string, unknown> & SpyEventTarget = {
    ...winTarget,
    document: documentShim,
    localStorage: localStorageShim,
    navigator: navigatorShim,
    AudioContext: MockAudioContext,
    webkitAudioContext: MockAudioContext,
    innerWidth,
    innerHeight,
    devicePixelRatio: dpr,
    matchMedia,
    requestAnimationFrame: raf,
    cancelAnimationFrame: cancelRaf,
    location: {
      href: parsedUrl.href,
      hostname: parsedUrl.hostname,
      origin: parsedUrl.origin,
      pathname: parsedUrl.pathname,
      search: parsedUrl.search,
      hash: parsedUrl.hash,
    },
    ...(opts.yaGames ? { YaGames: opts.yaGames } : {}),
  };

  setGlobalProp('window', windowShim);
  setGlobalProp('document', documentShim);
  setGlobalProp('localStorage', localStorageShim);
  setGlobalProp('navigator', navigatorShim);
  setGlobalProp('AudioContext', MockAudioContext);
  setGlobalProp('webkitAudioContext', MockAudioContext);
  setGlobalProp('requestAnimationFrame', raf);
  setGlobalProp('cancelAnimationFrame', cancelRaf);
  setGlobalProp('devicePixelRatio', dpr);

  return {
    window: windowShim,
    document: documentShim,
    localStorage: localStorageShim,
    storageMap,
    navigator: navigatorShim,
    audioSpy,
    setVisibilityHidden(hidden: boolean) {
      isHidden = hidden;
      documentShim.dispatchEvent('visibilitychange');
    },
    blurWindow() {
      windowShim.dispatchEvent('blur');
    },
    focusWindow() {
      windowShim.dispatchEvent('focus');
    },
    pageHide() {
      windowShim.dispatchEvent('pagehide');
    },
    pageShow() {
      windowShim.dispatchEvent('pageshow');
    },
    clearPendingTimers: clearTrackedTimers,
    restore: restoreBrowserEnv,
  };
}

export type RewardedBehavior = 'reward' | 'close_no_reward' | 'error' | 'throw';
export type InterstitialBehavior = 'shown' | 'not_shown' | 'error' | 'throw';
export type PurchaseBehavior = 'ok' | 'cancel' | 'error';

export interface MockYaGamesOptions {
  lang?: string;
  tld?: string;
  deviceType?: 'desktop' | 'mobile' | 'tablet' | 'tv';
  initDelayMs?: number;
  initError?: Error | string;
  initHang?: boolean;
  getPlayerError?: Error | string;
  playerMode?: 'lite' | 'full';
  playerName?: string;
  playerId?: string;
  initialCloudData?: Record<string, unknown>;
  getDataError?: Error | string;
  setDataError?: Error | string;
  rewardedBehavior?: RewardedBehavior;
  rewardedDelayMs?: number;
  rewardedError?: unknown;
  interstitialBehavior?: InterstitialBehavior;
  interstitialDelayMs?: number;
  interstitialError?: unknown;
  catalog?: YandexProduct[];
  initialPurchases?: YandexPurchase[];
  getPaymentsError?: Error | string;
  purchaseBehavior?: PurchaseBehavior;
  purchaseError?: unknown;
  consumeError?: unknown;
  leaderboardError?: unknown;
  canReviewResult?: { value: boolean; reason?: string };
  canReviewError?: unknown;
  requestReviewResult?: { feedbackSent: boolean };
  requestReviewError?: unknown;
}

export interface MockYaGamesSpies {
  initCalls: number;
  loadingReadyCount: number;
  gameplayStartCount: number;
  gameplayStopCount: number;
  pauseListeners: Set<() => void>;
  resumeListeners: Set<() => void>;
  eventListeners: Map<string, Set<() => void>>;
  rewardedCalls: Array<{ timestamp: number; outcome: string }>;
  interstitialCalls: Array<{ timestamp: number; wasShown: boolean; outcome: string }>;
  bannerCalls: Array<{ action: 'show' | 'hide'; timestamp: number }>;
  cloudData: Record<string, unknown>;
  getDataCalls: Array<string[] | undefined>;
  setDataCalls: Array<{ data: Record<string, unknown>; flush?: boolean }>;
  purchases: YandexPurchase[];
  purchaseCalls: Array<{ id: string; developerPayload?: string }>;
  consumedTokens: string[];
  leaderboardCalls: Array<{
    method: 'setScore' | 'setLeaderboardScore';
    leaderboardName: string;
    score: number;
    extraData?: string;
  }>;
  canReviewResult: { value: boolean; reason?: string };
  canReviewCalls: number;
  requestReviewCalls: number;
}

export interface MockYaGamesController {
  yaGames: {
    init: (options?: Record<string, unknown>) => Promise<RawYandexSdk>;
  };
  rawSdk: RawYandexSdk;
  spies: MockYaGamesSpies;
  emitPause: () => void;
  emitResume: () => void;
  emitEvent: (eventName: string) => void;
  setRewardedBehavior: (behavior: RewardedBehavior) => void;
  setInterstitialBehavior: (behavior: InterstitialBehavior) => void;
  setCanReviewResult: (result: { value: boolean; reason?: string }) => void;
}

const DEFAULT_MOCK_CATALOG: YandexProduct[] = [
  {
    id: 'no_ads',
    title: 'No Ads',
    description: 'Disable interstitial ads',
    price: '99 YAN',
    priceValue: '99',
    priceCurrencyCode: 'YAN',
  },
  {
    id: 'starter_pack',
    title: 'Starter Pack',
    description: 'Bonus coins and gear',
    price: '49 YAN',
    priceValue: '49',
    priceCurrencyCode: 'YAN',
  },
];

function toError(err: Error | string): Error {
  return err instanceof Error ? err : new Error(err);
}

export function createMockYaGames(
  opts: MockYaGamesOptions = {}
): MockYaGamesController {
  let rewardedBehavior: RewardedBehavior = opts.rewardedBehavior ?? 'reward';
  let interstitialBehavior: InterstitialBehavior =
    opts.interstitialBehavior ?? 'shown';
  const purchaseBehavior: PurchaseBehavior = opts.purchaseBehavior ?? 'ok';
  const catalog: YandexProduct[] = opts.catalog
    ? opts.catalog.map((p) => ({ ...p }))
    : DEFAULT_MOCK_CATALOG.map((p) => ({ ...p }));

  const spies: MockYaGamesSpies = {
    initCalls: 0,
    loadingReadyCount: 0,
    gameplayStartCount: 0,
    gameplayStopCount: 0,
    pauseListeners: new Set(),
    resumeListeners: new Set(),
    eventListeners: new Map(),
    rewardedCalls: [],
    interstitialCalls: [],
    bannerCalls: [],
    cloudData: { ...(opts.initialCloudData ?? {}) },
    getDataCalls: [],
    setDataCalls: [],
    purchases: (opts.initialPurchases ?? []).map((p) => ({ ...p })),
    purchaseCalls: [],
    consumedTokens: [],
    leaderboardCalls: [],
    canReviewResult: opts.canReviewResult ?? { value: true },
    canReviewCalls: 0,
    requestReviewCalls: 0,
  };

  const deviceType = opts.deviceType ?? 'desktop';

  const playerApi: YandexPlayerApi = {
    getMode: () => opts.playerMode ?? 'lite',
    getName: () => opts.playerName ?? 'Skater',
    getUniqueID: () => opts.playerId ?? 'mock-player-1',
    async getData(keys?: string[]) {
      spies.getDataCalls.push(keys);
      if (opts.getDataError) throw toError(opts.getDataError);
      if (!keys || keys.length === 0) {
        return { ...spies.cloudData };
      }
      const out: Record<string, unknown> = {};
      for (const k of keys) {
        if (k in spies.cloudData) {
          out[k] = spies.cloudData[k];
        }
      }
      return out;
    },
    async setData(data: Record<string, unknown>, flush?: boolean) {
      spies.setDataCalls.push({ data: { ...data }, flush });
      if (opts.setDataError) throw toError(opts.setDataError);
      Object.assign(spies.cloudData, data);
    },
  };

  let tokenSeq = 1;

  const rawSdk: RawYandexSdk = {
    environment: {
      i18n: {
        lang: opts.lang ?? 'en',
        tld: opts.tld ?? 'com',
      },
    },
    deviceInfo: {
      type: deviceType,
      isMobile: () => deviceType === 'mobile' || deviceType === 'tablet',
      isDesktop: () => deviceType === 'desktop',
    },
    features: {
      LoadingAPI: {
        ready() {
          spies.loadingReadyCount += 1;
        },
      },
      GameplayAPI: {
        start() {
          spies.gameplayStartCount += 1;
        },
        stop() {
          spies.gameplayStopCount += 1;
        },
      },
    },
    adv: {
      showRewardedVideo({ callbacks } = {}) {
        if (rewardedBehavior === 'throw') {
          spies.rewardedCalls.push({ timestamp: Date.now(), outcome: 'throw' });
          throw opts.rewardedError ?? new Error('rewarded_throw');
        }
        const run = () => {
          callbacks?.onOpen?.();
          if (rewardedBehavior === 'error') {
            spies.rewardedCalls.push({ timestamp: Date.now(), outcome: 'error' });
            callbacks?.onError?.(opts.rewardedError ?? 'rewarded_error');
            return;
          }
          if (rewardedBehavior === 'reward') {
            callbacks?.onRewarded?.();
            spies.rewardedCalls.push({ timestamp: Date.now(), outcome: 'rewarded' });
          } else {
            spies.rewardedCalls.push({
              timestamp: Date.now(),
              outcome: 'close_no_reward',
            });
          }
          callbacks?.onClose?.();
        };
        const delay = opts.rewardedDelayMs ?? 0;
        if (delay > 0) {
          setTimeout(run, delay);
        } else {
          queueMicrotask(run);
        }
      },
      showFullscreenAdv({ callbacks } = {}) {
        if (interstitialBehavior === 'throw') {
          spies.interstitialCalls.push({
            timestamp: Date.now(),
            wasShown: false,
            outcome: 'throw',
          });
          throw opts.interstitialError ?? new Error('interstitial_throw');
        }
        const run = () => {
          callbacks?.onOpen?.();
          if (interstitialBehavior === 'error') {
            spies.interstitialCalls.push({
              timestamp: Date.now(),
              wasShown: false,
              outcome: 'error',
            });
            callbacks?.onError?.(opts.interstitialError ?? 'interstitial_error');
            return;
          }
          const wasShown = interstitialBehavior === 'shown';
          spies.interstitialCalls.push({
            timestamp: Date.now(),
            wasShown,
            outcome: wasShown ? 'shown' : 'not_shown',
          });
          callbacks?.onClose?.(wasShown);
        };
        const delay = opts.interstitialDelayMs ?? 0;
        if (delay > 0) {
          setTimeout(run, delay);
        } else {
          queueMicrotask(run);
        }
      },
      async showBannerAdv() {
        spies.bannerCalls.push({ action: 'show', timestamp: Date.now() });
      },
      async hideBannerAdv() {
        spies.bannerCalls.push({ action: 'hide', timestamp: Date.now() });
      },
    },
    feedback: {
      async canReview() {
        spies.canReviewCalls += 1;
        if (opts.canReviewError) throw opts.canReviewError;
        return { ...spies.canReviewResult };
      },
      async requestReview() {
        spies.requestReviewCalls += 1;
        if (opts.requestReviewError) throw opts.requestReviewError;
        return opts.requestReviewResult ?? { feedbackSent: true };
      },
    },
    leaderboards: {
      async setScore(options) {
        spies.leaderboardCalls.push({
          method: 'setScore',
          leaderboardName: options.leaderboardName,
          score: options.score,
          extraData: options.extraData,
        });
        if (opts.leaderboardError) throw opts.leaderboardError;
      },
      async setLeaderboardScore(leaderboardName, score, extraData) {
        spies.leaderboardCalls.push({
          method: 'setLeaderboardScore',
          leaderboardName,
          score,
          extraData,
        });
        if (opts.leaderboardError) throw opts.leaderboardError;
      },
    },
    async getLeaderboards() {
      return rawSdk.leaderboards!;
    },
    async getPlayer() {
      if (opts.getPlayerError) throw toError(opts.getPlayerError);
      return playerApi;
    },
    async getPayments() {
      if (opts.getPaymentsError) throw toError(opts.getPaymentsError);
      return {
        async getCatalog() {
          return catalog.map((p) => ({ ...p }));
        },
        async getPurchases() {
          return spies.purchases.map((p) => ({ ...p }));
        },
        async purchase(options) {
          spies.purchaseCalls.push({ ...options });
          if (purchaseBehavior === 'cancel') {
            throw opts.purchaseError ?? new Error('purchase_cancelled');
          }
          if (purchaseBehavior === 'error') {
            throw opts.purchaseError ?? new Error('purchase_error');
          }
          const purchase: YandexPurchase = {
            productID: options.id,
            purchaseToken: `mock-token-${tokenSeq++}`,
            developerPayload: options.developerPayload,
          };
          spies.purchases.push(purchase);
          return purchase;
        },
        async consumePurchase(purchaseToken: string) {
          if (opts.consumeError) throw opts.consumeError;
          spies.consumedTokens.push(purchaseToken);
          const idx = spies.purchases.findIndex(
            (p) => p.purchaseToken === purchaseToken
          );
          if (idx >= 0) {
            spies.purchases.splice(idx, 1);
          }
        },
      };
    },
    on(eventName: string, callback: () => void) {
      if (eventName === 'game_api_pause') {
        spies.pauseListeners.add(callback);
      } else if (eventName === 'game_api_resume') {
        spies.resumeListeners.add(callback);
      }
      let set = spies.eventListeners.get(eventName);
      if (!set) {
        set = new Set();
        spies.eventListeners.set(eventName, set);
      }
      set.add(callback);
    },
    off(eventName: string, callback: () => void) {
      if (eventName === 'game_api_pause') {
        spies.pauseListeners.delete(callback);
      } else if (eventName === 'game_api_resume') {
        spies.resumeListeners.delete(callback);
      }
      spies.eventListeners.get(eventName)?.delete(callback);
    },
  };

  const yaGames = {
    async init(): Promise<RawYandexSdk> {
      spies.initCalls += 1;
      if (opts.initHang) {
        return new Promise<RawYandexSdk>(() => {});
      }
      if (opts.initDelayMs && opts.initDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, opts.initDelayMs));
      }
      if (opts.initError) {
        throw toError(opts.initError);
      }
      return rawSdk;
    },
  };

  return {
    yaGames,
    rawSdk,
    spies,
    emitPause() {
      for (const fn of [...spies.pauseListeners]) fn();
    },
    emitResume() {
      for (const fn of [...spies.resumeListeners]) fn();
    },
    emitEvent(eventName: string) {
      const set = spies.eventListeners.get(eventName);
      if (set) {
        for (const fn of [...set]) fn();
      }
    },
    setRewardedBehavior(behavior: RewardedBehavior) {
      rewardedBehavior = behavior;
    },
    setInterstitialBehavior(behavior: InterstitialBehavior) {
      interstitialBehavior = behavior;
    },
    setCanReviewResult(result: { value: boolean; reason?: string }) {
      spies.canReviewResult = { ...result };
    },
  };
}

export interface MockVkBridgeOptions {
  embedded?: boolean;
  userId?: number;
  firstName?: string;
  lastName?: string;
  initialStorage?: Record<string, string>;
  rewardedResult?: boolean;
  interstitialResult?: boolean;
  purchaseSuccess?: boolean;
  wallPostId?: number;
  inviteSuccess?: boolean;
}

export interface MockVkBridgeSpies {
  calls: Array<{ method: string; params?: Record<string, unknown> }>;
  storage: Map<string, string>;
  wallPosts: string[];
  invites: number;
  orders: Array<{ item: string }>;
  leaderboardOpens: number[];
}

export interface MockVkBridgeController {
  bridge: VkBridgeLike;
  spies: MockVkBridgeSpies;
  emitViewHide: () => void;
  emitViewRestore: () => void;
  setRewardedResult: (ok: boolean) => void;
  setPurchaseSuccess: (ok: boolean) => void;
}

export function createMockVkBridge(
  opts: MockVkBridgeOptions = {}
): MockVkBridgeController {
  const embedded = opts.embedded ?? true;
  let rewardedResult = opts.rewardedResult ?? true;
  let purchaseSuccess = opts.purchaseSuccess ?? true;
  const listeners = new Set<(event: VkBridgeEvent) => void>();

  const spies: MockVkBridgeSpies = {
    calls: [],
    storage: new Map<string, string>(Object.entries(opts.initialStorage ?? {})),
    wallPosts: [],
    invites: 0,
    orders: [],
    leaderboardOpens: [],
  };

  const bridge: VkBridgeLike = {
    isEmbedded: () => embedded,
    isWebView: () => embedded,
    subscribe(listener) {
      listeners.add(listener);
    },
    unsubscribe(listener) {
      listeners.delete(listener);
    },
    async send(method: string, params?: Record<string, unknown>) {
      spies.calls.push({ method, params });
      switch (method) {
        case 'VKWebAppInit':
          return { result: true };
        case 'VKWebAppGetUserInfo':
          return {
            id: opts.userId ?? 42001,
            first_name: opts.firstName ?? 'Ivan',
            last_name: opts.lastName ?? 'Skobrev',
            photo_100: 'https://vk.com/images/camera_100.png',
          };
        case 'VKWebAppStorageGet': {
          const keys = Array.isArray(params?.keys)
            ? (params.keys as string[])
            : [];
          return {
            keys: keys.map((key) => ({
              key,
              value: spies.storage.get(key) ?? '',
            })),
          };
        }
        case 'VKWebAppStorageSet': {
          const key = String(params?.key ?? '');
          const value = String(params?.value ?? '');
          if (Buffer.byteLength(value, 'utf8') > 4096) {
            throw new Error(`VKWebAppStorageSet key "${key}" exceeds 4096 bytes`);
          }
          spies.storage.set(key, value);
          return { result: true };
        }
        case 'VKWebAppCheckNativeAds':
          return { result: true };
        case 'VKWebAppShowNativeAds':
          return {
            result:
              params?.ad_format === 'reward'
                ? rewardedResult
                : (opts.interstitialResult ?? true),
          };
        case 'VKWebAppShowBannerAd':
        case 'VKWebAppHideBannerAd':
        case 'VKWebAppAddToFavorites':
        case 'VKWebAppRecommend':
          return { result: true };
        case 'VKWebAppShowOrderBox': {
          const item = String(params?.item ?? '');
          spies.orders.push({ item });
          if (!purchaseSuccess) {
            throw new Error('vk_order_cancelled');
          }
          return { success: true };
        }
        case 'VKWebAppShowInviteBox':
          spies.invites += 1;
          return { success: opts.inviteSuccess ?? true };
        case 'VKWebAppShowWallPostBox': {
          const message = String(params?.message ?? '');
          spies.wallPosts.push(message);
          return { post_id: opts.wallPostId ?? 1001 };
        }
        case 'VKWebAppShowLeaderBoardBox':
          spies.leaderboardOpens.push(Number(params?.user_result ?? 0));
          return { result: true };
        default:
          return { result: true };
      }
    },
  };

  return {
    bridge,
    spies,
    emitViewHide() {
      for (const fn of [...listeners]) {
        fn({ detail: { type: 'VKWebAppViewHide' } });
      }
    },
    emitViewRestore() {
      for (const fn of [...listeners]) {
        fn({ detail: { type: 'VKWebAppViewRestore' } });
      }
    },
    setRewardedResult(ok: boolean) {
      rewardedResult = ok;
    },
    setPurchaseSuccess(ok: boolean) {
      purchaseSuccess = ok;
    },
  };
}

function resolveAppModuleFile(subpath: string): string | null {
  const clean = subpath.replace(/^@app\//, '').replace(/^\/+/, '');
  const base = path.resolve(APP_SRC_ROOT, clean);
  if (!base.startsWith(APP_SRC_ROOT)) {
    throw new Error(`Invalid @app subpath (escapes src root): "${subpath}"`);
  }
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    `${base}.jsx`,
    `${base}.json`,
    path.join(base, 'index.ts'),
    path.join(base, 'index.tsx'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

export async function loadAppModule<T = Record<string, unknown>>(
  subpath: string
): Promise<T> {
  const clean = subpath.replace(/^@app\//, '').replace(/^\/+/, '');
  const resolved = resolveAppModuleFile(clean);
  if (!resolved) {
    throw new Error(
      `Failed to load "@app/${clean}": module file not found under "${APP_SRC_ROOT}".`
    );
  }
  try {
    if (resolved.endsWith('.json')) {
      return JSON.parse(fs.readFileSync(resolved, 'utf8')) as T;
    }
    const vitestWorker = (globalThis as Record<string, unknown>).__vitest_worker__;
    if (vitestWorker) {
      const { vi } = await import('vitest');
      return (await vi.importActual<T>(resolved)) as T;
    }
    const { createServer } = await import('vite');
    const server = await createServer({
      configFile: false,
      root: path.resolve(APP_SRC_ROOT, '..'),
      resolve: {
        alias: {
          '@yandex-sdk': path.resolve(APP_SRC_ROOT, '../packages/platform-sdk/src'),
          '@app': APP_SRC_ROOT,
        },
      },
      server: { middlewareMode: true, watch: null },
      appType: 'custom',
      optimizeDeps: { noDiscovery: true },
      logLevel: 'silent',
    });
    try {
      return (await server.ssrLoadModule(resolved)) as T;
    } finally {
      await server.close();
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Failed to import "@app/${clean}" from "${resolved}": ${message}`
    );
  }
}
