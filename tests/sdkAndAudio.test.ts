import { afterEach, describe, expect, it } from 'vitest';
import {
  AudioFocusGuard,
  HybridCloudStorage,
  YandexGamesBridge,
  type VkBridgeEvent,
  type VkBridgeLike,
} from '@yandex-sdk';
import { SoundEngine } from '../src/audio/SoundEngine';
import { createInitialCareerState } from '../src/config/athlete';
import {
  MAX_GHOST_BYTES,
  buildGhostShareUrl,
  createSeededRivalGhost,
  decodeGhostRun,
  encodeGhostRun,
  extractGhostFromLocation,
} from '../src/sdk/ghostShare';
import { LeaderboardService } from '../src/sdk/leaderboard';
import { type ExtendedMockOverlay, PlatformService } from '../src/sdk/platform';
import { createGameStore } from '../src/store/gameStore';
import type { GhostRun, RaceSimEvent } from '../src/types/domain';

interface EnvBackup {
  hadWindow: boolean;
  windowDesc?: PropertyDescriptor;
  hadDocument: boolean;
  documentDesc?: PropertyDescriptor;
  hadLocalStorage: boolean;
  localStorageDesc?: PropertyDescriptor;
}

function backupGlobals(): EnvBackup {
  return {
    hadWindow: 'window' in globalThis,
    windowDesc: Object.getOwnPropertyDescriptor(globalThis, 'window'),
    hadDocument: 'document' in globalThis,
    documentDesc: Object.getOwnPropertyDescriptor(globalThis, 'document'),
    hadLocalStorage: 'localStorage' in globalThis,
    localStorageDesc: Object.getOwnPropertyDescriptor(globalThis, 'localStorage'),
  };
}

function restoreGlobals(backup: EnvBackup): void {
  const restoreOne = (name: string, had: boolean, desc?: PropertyDescriptor) => {
    if (had && desc) {
      Object.defineProperty(globalThis, name, desc);
    } else {
      delete (globalThis as Record<string, unknown>)[name];
    }
  };
  restoreOne('window', backup.hadWindow, backup.windowDesc);
  restoreOne('document', backup.hadDocument, backup.documentDesc);
  restoreOne('localStorage', backup.hadLocalStorage, backup.localStorageDesc);
}

function createFakeDomEnv(urlStr = 'http://127.0.0.1:5173/') {
  const winListeners = new Map<string, Set<() => void>>();
  const docListeners = new Map<string, Set<() => void>>();
  const storageMap = new Map<string, string>();
  const url = new URL(urlStr);

  const localStorageMock: Storage = {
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

  let ctxCount = 0;
  let oscillatorCount = 0;
  let gainCount = 0;
  const createdContexts: Array<{ state: string; suspendCalls: number; resumeCalls: number }> = [];

  class MinimalMockAudioContext {
    public state: 'running' | 'suspended' | 'interrupted' | 'closed' = 'running';
    public currentTime = 0;
    public destination = {};
    public suspendCalls = 0;
    public resumeCalls = 0;

    constructor() {
      ctxCount += 1;
      createdContexts.push(this);
    }

    createOscillator() {
      oscillatorCount += 1;
      return {
        type: 'sine',
        frequency: {
          value: 440,
          setValueAtTime() {},
          exponentialRampToValueAtTime() {},
        },
        connect() {},
        start() {},
        stop() {},
      };
    }

    createGain() {
      gainCount += 1;
      return {
        gain: {
          value: 1,
          setValueAtTime() {},
          linearRampToValueAtTime() {},
          exponentialRampToValueAtTime() {},
        },
        connect() {},
      };
    }

    async suspend() {
      this.suspendCalls += 1;
      this.state = 'suspended';
    }

    async resume() {
      this.resumeCalls += 1;
      this.state = 'running';
    }

    async close() {
      this.state = 'closed';
    }
  }

  const documentMock = {
    hidden: false,
    addEventListener(type: string, fn: () => void) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: () => void) {
      docListeners.get(type)?.delete(fn);
    },
  };

  const windowMock = {
    location: {
      href: url.href,
      hostname: url.hostname,
      search: url.search,
      hash: url.hash,
    },
    AudioContext: MinimalMockAudioContext,
    addEventListener(type: string, fn: () => void) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: () => void) {
      winListeners.get(type)?.delete(fn);
    },
  };

  Object.defineProperty(globalThis, 'localStorage', {
    value: localStorageMock,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'document', {
    value: documentMock,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'window', {
    value: windowMock,
    configurable: true,
    writable: true,
  });

  return {
    localStorageMock,
    getStats: () => ({ ctxCount, oscillatorCount, gainCount, createdContexts }),
    emitDocVisibility(hidden: boolean) {
      documentMock.hidden = hidden;
      for (const fn of docListeners.get('visibilitychange') ?? []) fn();
    },
    emitDoc(type: 'pointerdown' | 'touchend' | 'keydown' | 'click') {
      for (const fn of docListeners.get(type) ?? []) fn();
    },
    emitWindow(type: 'blur' | 'focus' | 'pagehide' | 'pageshow') {
      for (const fn of winListeners.get(type) ?? []) fn();
    },
  };
}

let envBackup: EnvBackup | null = null;

afterEach(() => {
  if (envBackup) {
    restoreGlobals(envBackup);
    envBackup = null;
  }
});

describe('GhostShare Encode/Decode & URL Extraction', () => {
  it('round-trips Cyrillic playerName and splits accurately', () => {
    const run: GhostRun = {
      v: 1,
      playerName: 'Иван Скобрев',
      stadiumId: 'kolomna_center',
      distanceId: '1500m',
      lapLengthM: 400,
      finishTimeCs: 10845,
      splitsCs: [2510, 5230, 8010, 10845],
      samples: [65, 72, 74, 71, 70, 69],
    };

    const encoded = encodeGhostRun(run);
    expect(Buffer.byteLength(encoded, 'utf8')).toBeLessThanOrEqual(MAX_GHOST_BYTES);
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);

    const decoded = decodeGhostRun(encoded);
    expect(decoded).toEqual(run);
  });

  it('downsamples 10000m (1600 samples) under 4096 bytes while preserving total distance', () => {
    const samples = Array.from({ length: 1600 }, (_, i) => (i % 3 === 0 ? 63 : 62));
    const expectedTotal = samples.reduce((a, b) => a + b, 0);

    const longRun: GhostRun = {
      v: 1,
      playerName: 'Александр Румянцев',
      stadiumId: 'heerenveen_thialf',
      distanceId: '10000m',
      lapLengthM: 400,
      finishTimeCs: 79500,
      splitsCs: Array.from({ length: 25 }, (_, i) => (i + 1) * 3180),
      samples,
    };

    const encoded = encodeGhostRun(longRun);
    expect(Buffer.byteLength(encoded, 'utf8')).toBeLessThanOrEqual(MAX_GHOST_BYTES);

    const decoded = decodeGhostRun(encoded);
    expect(decoded).not.toBeNull();
    const decodedTotal = decoded!.samples.reduce((a, b) => a + b, 0);
    expect(decodedTotal).toBe(expectedTotal);
  });

  it('extracts ghost from #ghost=, ?ghost=, and ?vk_hash= and rejects invalid payloads', () => {
    const rival = createSeededRivalGhost('yard_sshor', '500m', 333, 'men');
    const built = buildGhostShareUrl(rival, 'http://127.0.0.1:5173/?platform=vk');
    expect(Buffer.byteLength(built.encoded, 'utf8')).toBeLessThanOrEqual(MAX_GHOST_BYTES);

    expect(extractGhostFromLocation('', built.hash)).toEqual(rival);
    expect(extractGhostFromLocation(`?ghost=${built.encoded}`, '')).toEqual(rival);
    expect(
      extractGhostFromLocation(`?vk_hash=${encodeURIComponent(built.hash)}`, '')
    ).toEqual(rival);

    expect(decodeGhostRun('INVALID_BASE64_!!!')).toBeNull();
    expect(decodeGhostRun('')).toBeNull();
    const badLap = Buffer.from(
      JSON.stringify({ ...rival, lapLengthM: 250 }),
      'utf8'
    ).toString('base64url');
    expect(decodeGhostRun(badLap)).toBeNull();

    const negTime = Buffer.from(
      JSON.stringify({ ...rival, finishTimeCs: -50 }),
      'utf8'
    ).toString('base64url');
    expect(decodeGhostRun(negTime)).toBeNull();
  });

  it('rejects Object.prototype keys as distanceId in decodeGhostRun', () => {
    for (const protoKey of ['toString', 'constructor', '__proto__', 'valueOf', 'hasOwnProperty']) {
      const payloadJson = JSON.stringify({
        v: 1,
        playerName: 'ProtoTester',
        stadiumId: 'yard_sshor',
        distanceId: protoKey,
        lapLengthM: 400,
        finishTimeCs: 4000,
        splitsCs: [4000],
        samples: [100],
      });
      const token = Buffer.from(payloadJson, 'utf8').toString('base64url');
      expect(decodeGhostRun(token)).toBeNull();
      expect(decodeGhostRun(`#ghost=${token}`)).toBeNull();
    }
  });
});

describe('LeaderboardService', () => {
  it('returns sorted seeded rivals and persists player PB across instances', async () => {
    envBackup = backupGlobals();
    createFakeDomEnv();

    const storage1 = new HybridCloudStorage('lb_test');
    const lb1 = new LeaderboardService(storage1);

    const initial = await lb1.getEntries('kolomna_center', '500m', 'men');
    expect(initial.length).toBeGreaterThanOrEqual(6);
    for (let i = 0; i < initial.length - 1; i += 1) {
      expect(initial[i].timeSec).toBeLessThanOrEqual(initial[i + 1].timeSec);
      expect(initial[i].rank).toBe(i + 1);
    }

    const firstSubmit = await lb1.submitScore({
      stadiumId: 'kolomna_center',
      distanceId: '500m',
      lapLengthM: 400,
      timeSec: 39.42,
      playerName: 'Victor',
      evskRank: '1_adult',
    });
    expect(firstSubmit.isNewStadiumBest).toBe(true);

    // Slower run should not overwrite faster PB
    const slowerSubmit = await lb1.submitScore({
      stadiumId: 'kolomna_center',
      distanceId: '500m',
      lapLengthM: 400,
      timeSec: 42.1,
      playerName: 'Victor',
      evskRank: '2_adult',
    });
    expect(slowerSubmit.isNewStadiumBest).toBe(false);

    const lb2 = new LeaderboardService(new HybridCloudStorage('lb_test'));
    const reloaded = await lb2.getEntries('kolomna_center', '500m', 'men');
    const playerEntry = reloaded.find((e) => e.isCurrentPlayer);
    expect(playerEntry).toBeDefined();
    expect(playerEntry!.timeSec).toBe(39.42);

    const ruEntries = await lb2.getEntries('kolomna_center', '500m', 'men', 'ru');
    expect(ruEntries.some((e) => e.playerName === 'П. Кулижников')).toBe(true);
  });

  it('converts native millisecond leaderboard scores by dividing by 1000', async () => {
    envBackup = backupGlobals();
    createFakeDomEnv();
    const fakePlatform = {
      isMock: () => false,
      getNativeLeaderboard: async () => [
        { rank: 1, score: 38450, playerName: 'NativePro', isCurrentPlayer: false },
      ],
      submitLeaderboard: async () => {},
      getBridge: () => ({ storage: new HybridCloudStorage('lb_ms_test') }),
    } as unknown as PlatformService;

    const lb = new LeaderboardService(new HybridCloudStorage('lb_ms_test'), fakePlatform);
    const entries = await lb.getEntries('kolomna_center', '500m', 'men', 'en');
    const native = entries.find((e) => e.playerName === 'NativePro');
    expect(native).toBeDefined();
    expect(native!.timeSec).toBe(38.45);
  });
});

describe('AudioFocusGuard & SoundEngine', () => {
  it('runs safely in headless Node without window', () => {
    const engine = new SoundEngine();
    expect(() => {
      engine.playUiClick();
      engine.playMarks();
      engine.playReady();
      engine.playGunshot();
      engine.playFalseStart();
      engine.playDq();
      engine.playSkateScrape();
      engine.playClapBlade();
      engine.playBellLap();
      engine.playCrowdCheer();
      engine.playBonkWarning();
      engine.playBlockHit();
      engine.playPersonalBest();
    }).not.toThrow();
    expect(engine.hasContext()).toBe(false);
  });

  it('creates AudioContext lazily, falls back cleanly without createBuffer, and obeys AudioFocusGuard', () => {
    envBackup = backupGlobals();
    const dom = createFakeDomEnv();

    const guard = new AudioFocusGuard(false);
    const engine = new SoundEngine();
    engine.bindAudioGuard(guard);

    expect(dom.getStats().ctxCount).toBe(0);

    engine.playGunshot();
    expect(dom.getStats().ctxCount).toBe(1);
    expect(dom.getStats().oscillatorCount).toBeGreaterThan(0);

    // Visibility hidden & blur suspend AudioContext
    dom.emitDocVisibility(true);
    expect(engine.isMuted()).toBe(true);
    expect(dom.getStats().createdContexts[0].suspendCalls).toBeGreaterThanOrEqual(1);

    const oscBeforeMuted = dom.getStats().oscillatorCount;
    const events: RaceSimEvent[] = [
      { type: 'gun', skaterId: 'player', timeSec: 0 },
      { type: 'push_perfect', skaterId: 'player', timeSec: 1 },
      { type: 'bell_lap', skaterId: 'player', timeSec: 20 },
      { type: 'finish', skaterId: 'player', timeSec: 38 },
    ];
    engine.handleRaceEvents(events);
    expect(dom.getStats().oscillatorCount).toBe(oscBeforeMuted);

    // Restore visibility & check unmuted event synthesis
    dom.emitDocVisibility(false);
    dom.emitWindow('blur');
    expect(engine.isMuted()).toBe(true);
    dom.emitWindow('focus');
    expect(engine.isMuted()).toBe(false);

    guard.setSdkPaused(true);
    expect(engine.isMuted()).toBe(true);
    guard.setSdkPaused(false);
    expect(engine.isMuted()).toBe(false);

    guard.setAdOpen(true);
    expect(engine.isMuted()).toBe(true);
    guard.setAdOpen(false);
    expect(engine.isMuted()).toBe(false);

    engine.handleRaceEvents(events);
    expect(dom.getStats().oscillatorCount).toBeGreaterThan(oscBeforeMuted);

    // User mute stays sticky after focus/ad/sdk resume
    guard.setUserMuted(true);
    dom.emitWindow('blur');
    dom.emitWindow('focus');
    guard.setAdOpen(true);
    guard.setAdOpen(false);
    guard.setSdkPaused(true);
    guard.setSdkPaused(false);
    expect(guard.isEffectivelyMuted()).toBe(true);
    expect(engine.isMuted()).toBe(true);

    engine.destroy();
    guard.destroy();
  });

  it('recovers from iOS interrupted state, clears stuck blur on user gesture, and plays push_perfect scrape', () => {
    envBackup = backupGlobals();
    const dom = createFakeDomEnv();

    const guard = new AudioFocusGuard(false);
    const engine = new SoundEngine();
    engine.bindAudioGuard(guard);

    expect(engine.needsUnlock()).toBe(true);
    expect(engine.unlock()).toBe(true);
    expect(engine.needsUnlock()).toBe(false);

    // iOS Safari moves AudioContext to 'interrupted' instead of 'suspended'
    const ctx = dom.getStats().createdContexts[0];
    ctx.state = 'interrupted';
    expect(engine.needsUnlock()).toBe(true);
    expect(engine.unlock()).toBe(true);
    expect(ctx.resumeCalls).toBe(1);
    expect(ctx.state).toBe('running');
    expect(engine.needsUnlock()).toBe(false);

    // Mobile Safari can emit blur without window.focus on return; gesture while visible recovers audio
    dom.emitWindow('blur');
    expect(guard.isEffectivelyMuted()).toBe(true);
    expect(engine.isMuted()).toBe(true);

    dom.emitDoc('touchend');
    expect(guard.isEffectivelyMuted()).toBe(false);
    expect(engine.isMuted()).toBe(false);

    // Gesture recovery must not override explicit user mute
    dom.emitWindow('blur');
    guard.setUserMuted(true);
    dom.emitDoc('pointerdown');
    expect(guard.isEffectivelyMuted()).toBe(true);
    expect(engine.isMuted()).toBe(true);
    guard.setUserMuted(false);
    expect(guard.isEffectivelyMuted()).toBe(false);
    expect(engine.isMuted()).toBe(false);

    // push_perfect continues triggering scrape feedback
    const oscBefore = dom.getStats().oscillatorCount;
    engine.handleRaceEvents([{ type: 'push_perfect', skaterId: 'player', timeSec: 1 }]);
    expect(dom.getStats().oscillatorCount).toBeGreaterThan(oscBefore);

    engine.destroy();
    guard.destroy();
  });
});

describe('PlatformService (Mock Overlays, Cooldown, No-Ads, Chunked Storage & Language)', () => {
  it('supports VK chunked storage round-trip and corrupt localStorage recovery', async () => {
    envBackup = backupGlobals();
    const dom = createFakeDomEnv('http://127.0.0.1:5173/?platform=vk&vk_language=en&vk_app_id=99');
    const vkStore = new Map<string, string>();
    const vkListeners = new Set<(e: VkBridgeEvent) => void>();

    const mockVkBridge: VkBridgeLike = {
      isEmbedded: () => true,
      subscribe: (fn) => vkListeners.add(fn),
      unsubscribe: (fn) => vkListeners.delete(fn),
      async send(method, params) {
        if (method === 'VKWebAppInit') return { result: true };
        if (method === 'VKWebAppGetUserInfo') {
          return { id: 1, first_name: 'Pavel', last_name: 'K' };
        }
        if (method === 'VKWebAppStorageSet') {
          vkStore.set(String(params?.key ?? ''), String(params?.value ?? ''));
          return { result: true };
        }
        if (method === 'VKWebAppStorageGet') {
          const keys = (params?.keys as string[]) ?? [];
          return {
            keys: keys.map((key) => ({ key, value: vkStore.get(key) ?? '' })),
          };
        }
        return {};
      },
    };

    const ps = new PlatformService();
    const info = await ps.init({ platform: 'vk', vkBridge: mockVkBridge });
    expect(info.lang).toBe('en');
    expect(info.hasExplicitLaunchLang).toBe(true);

    const career = { ...createInitialCareerState(), coins: 777, playerName: 'Pavel' };
    const saved = await ps.saveCareer(career, true);
    expect(saved).toBe(true);
    expect(vkStore.size).toBeGreaterThan(0);

    // Clear localStorage so loadCareer must reconstruct from VK chunked cloud storage
    dom.localStorageMock.clear();
    const loadedFromCloud = await ps.loadCareer(createInitialCareerState());
    expect(loadedFromCloud.coins).toBe(777);

    // Corrupt localStorage JSON must recover cleanly
    vkStore.clear();
    dom.localStorageMock.setItem('yandex_game_save:career', '<<<CORRUPT>>>');
    const fallback = createInitialCareerState();
    const recovered = await ps.loadCareer(fallback);
    expect(recovered.coins).toBe(fallback.coins);
    ps.destroy();
  });

  it('drives mock overlays, enforces 90s interstitial cooldown & no-ads, and detects launch language', async () => {
    envBackup = backupGlobals();
    createFakeDomEnv('http://127.0.0.1:5173/?platform=vk&vk_language=uk');

    const ps = new PlatformService();
    const info = await ps.init({ platform: 'vk' });
    expect(info.lang).toBe('ru');

    const seenOverlays: Array<ExtendedMockOverlay | null> = [];
    const unsub = ps.subscribeMockOverlay((ov) => seenOverlays.push(ov));

    // Rewarded confirm & cancel + AudioFocusGuard check
    const rewConfirmPromise = ps.showRewarded('emergency_sharpen', 'en');
    expect(ps.getBridge().audioGuard.isEffectivelyMuted()).toBe(true);
    expect(ps.getCurrentMockOverlay()?.type).toBe('rewarded');
    ps.resolveMockOverlay(true);
    expect(await rewConfirmPromise).toEqual({ rewarded: true });
    expect(ps.getBridge().audioGuard.isEffectivelyMuted()).toBe(false);

    const rewCancelPromise = ps.showRewarded('double_coins', 'en');
    ps.resolveMockOverlay(false);
    expect(await rewCancelPromise).toEqual({ rewarded: false, error: 'cancelled' });

    // Interstitial cooldown (90s)
    const int1Promise = ps.showInterstitial({ now: 100_000, lang: 'en' });
    expect(ps.getCurrentMockOverlay()?.type).toBe('interstitial');
    ps.resolveMockOverlay(true);
    expect(await int1Promise).toEqual({ shown: true });

    const int2 = await ps.showInterstitial({ now: 120_000, lang: 'en' });
    expect(int2).toEqual({ shown: false, skippedReason: 'cooldown' });

    // After 90s cooldown expires, interstitial shows again
    const int3Promise = ps.showInterstitial({ now: 195_000, lang: 'en' });
    expect(ps.getCurrentMockOverlay()?.type).toBe('interstitial');
    ps.resolveMockOverlay(true);
    expect(await int3Promise).toEqual({ shown: true });

    // Purchasing no_ads disables interstitials while rewarded still works
    const iapPromise = ps.purchase('no_ads', 'en');
    expect(ps.getCurrentMockOverlay()?.type).toBe('iap');
    ps.resolveMockOverlay(true);
    const iapRes = await iapPromise;
    expect(iapRes.ok).toBe(true);

    expect(await ps.showInterstitial({ forceIgnoreCooldown: true })).toEqual({
      shown: false,
      skippedReason: 'no_ads',
    });

    const rewWithNoAdsPromise = ps.showRewarded('instant_recovery', 'en');
    expect(ps.getCurrentMockOverlay()?.type).toBe('rewarded');
    ps.resolveMockOverlay(true);
    expect(await rewWithNoAdsPromise).toEqual({ rewarded: true });

    // Rank card wall share & ghost invite overlays
    const sharePromise = ps.shareRankCard(
      { rank: '1_adult', distanceId: '500m', stadiumId: 'kolomna_center', timeSec: 40.15 },
      { lang: 'en' }
    );
    expect(ps.getCurrentMockOverlay()?.type).toBe('wall_share');
    expect(ps.getCurrentMockOverlay()?.subtitle).toContain('40.15');
    ps.resolveMockOverlay(true);
    expect(await sharePromise).toBe(true);

    const ghostToken = encodeGhostRun(createSeededRivalGhost('yard_sshor', '500m', 333, 'men'));
    const invitePromise = ps.inviteWithGhost(ghostToken, {
      lang: 'en',
      playerName: 'Victor',
      distanceId: '500m',
      stadiumId: 'yard_sshor',
      finishTimeCs: 4125,
    });
    expect(ps.getCurrentMockOverlay()?.type).toBe('invite');
    expect(ps.getCurrentMockOverlay()?.ghostEncoded).toBe(ghostToken);
    ps.resolveMockOverlay(true);
    expect(await invitePromise).toBe(true);

    expect(seenOverlays.some((o) => o?.type === 'rewarded')).toBe(true);
    unsub();
    ps.destroy();

    // Unsupported ?lang=de falls back to 'en'
    createFakeDomEnv('http://127.0.0.1:5173/?lang=de');
    const psFallback = new PlatformService();
    const fallbackInfo = await psFallback.init();
    expect(fallbackInfo.lang).toBe('en');
    expect(fallbackInfo.hasExplicitLaunchLang).toBe(true);
    psFallback.destroy();
  });

  it('syncGhostFromLocation updates activeGhost on valid #ghost=, dismisses open mock overlay, and clears stale errors', async () => {
    envBackup = backupGlobals();
    createFakeDomEnv('http://127.0.0.1:5173/?platform=vk');

    const ps = new PlatformService();
    const store = createGameStore(ps);
    await store.getState().hydrate(ps);

    // Trigger a stale error and an open mock share modal
    store.setState({ lastErrorKey: 'errors.notEnoughCoins' });
    const initialGhost = createSeededRivalGhost('yard_sshor', '500m', 400, 'men', 'InitialGhost');
    store.getState().setActiveGhost(initialGhost);

    const invitePromise = ps.inviteWithGhost(encodeGhostRun(initialGhost), { lang: 'en' });
    expect(ps.getCurrentMockOverlay()?.type).toBe('invite');

    // Empty or invalid hash must not corrupt activeGhost or dismiss overlay
    window.location.hash = '';
    expect(store.getState().syncGhostFromLocation()).toBeNull();
    expect(store.getState().activeGhost).toEqual(initialGhost);

    window.location.hash = '#ghost=INVALID_TOKEN!!!';
    expect(store.getState().syncGhostFromLocation()).toBeNull();
    expect(store.getState().activeGhost).toEqual(initialGhost);

    // Valid #ghost= hash updates activeGhost, clears error, and resolves open overlay cleanly
    const incomingGhost = createSeededRivalGhost('kolomna_center', '1000m', 400, 'men', 'FriendHash');
    const built = buildGhostShareUrl(incomingGhost, 'http://127.0.0.1:5173/?platform=vk');
    window.location.hash = built.hash;

    const synced = store.getState().syncGhostFromLocation();
    expect(synced).toEqual(incomingGhost);
    expect(store.getState().activeGhost).toEqual(incomingGhost);
    expect(store.getState().lastErrorKey).toBeNull();
    expect(ps.getCurrentMockOverlay()).toBeNull();
    expect(await invitePromise).toBe(false);

    ps.destroy();
  });

  it('syncGhostFromLocation parses hash-only and does NOT resurrect ?ghost= / ?vk_hash= on unrelated hashchange', async () => {
    envBackup = backupGlobals();
    const ghostA = createSeededRivalGhost('yard_sshor', '500m', 333, 'men', 'GhostA');
    const ghostB = createSeededRivalGhost('kolomna_center', '1000m', 400, 'men', 'GhostB');
    const tokA = encodeGhostRun(ghostA);
    const tokB = encodeGhostRun(ghostB);

    createFakeDomEnv(`http://127.0.0.1:5173/?ghost=${tokA}`);
    const ps = new PlatformService();
    const store = createGameStore(ps);
    await store.getState().hydrate(ps);
    expect(store.getState().activeGhost?.playerName).toBe('GhostA');

    // Clear active ghost, then simulate unrelated hashchange & invalid #ghost=
    store.getState().setActiveGhost(null);
    window.location.hash = '#other';
    expect(store.getState().syncGhostFromLocation()).toBeNull();
    expect(store.getState().activeGhost).toBeNull();

    window.location.hash = '#ghost=INVALID_BAD';
    expect(store.getState().syncGhostFromLocation()).toBeNull();
    expect(store.getState().activeGhost).toBeNull();

    // Also test ?vk_hash= query parameter does not resurrect on #settings
    window.location.search = `?vk_hash=${encodeURIComponent('#ghost=' + tokA)}`;
    window.location.hash = '#settings';
    expect(store.getState().syncGhostFromLocation()).toBeNull();
    expect(store.getState().activeGhost).toBeNull();

    // Valid #ghost=B updates activeGhost
    window.location.hash = `#ghost=${tokB}`;
    expect(store.getState().syncGhostFromLocation()).toEqual(ghostB);
    expect(store.getState().activeGhost).toEqual(ghostB);

    ps.destroy();
  });

  it('exercises SoundEngine playNoiseBurst primary path and throwing AudioContext fallback', () => {
    envBackup = backupGlobals();
    createFakeDomEnv();

    let bufferCalls = 0;
    let bufferSourceStarts = 0;
    let biquadCalls = 0;

    class FullNoiseAudioContext {
      public state: 'running' | 'suspended' = 'running';
      public currentTime = 0;
      public sampleRate = 44100;
      public destination = {};
      createOscillator() {
        return {
          type: 'sine',
          frequency: { value: 440, setValueAtTime() {}, exponentialRampToValueAtTime() {} },
          connect() {},
          start() {},
          stop() {},
        };
      }
      createGain() {
        return {
          gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} },
          connect() {},
        };
      }
      createBuffer(_ch: number, len: number) {
        bufferCalls += 1;
        return { getChannelData: () => new Float32Array(len) };
      }
      createBufferSource() {
        return {
          buffer: null,
          connect() {},
          start() {
            bufferSourceStarts += 1;
          },
          stop() {},
        };
      }
      createBiquadFilter() {
        biquadCalls += 1;
        return { type: 'bandpass', frequency: { value: 1000 }, connect() {} };
      }
      async suspend() {}
      async resume() {}
      async close() {}
    }

    (window as unknown as { AudioContext: unknown }).AudioContext = FullNoiseAudioContext;
    const engine = new SoundEngine();
    engine.playGunshot();
    engine.playSkateScrape(0.8);
    engine.playCrowdCheer();

    expect(bufferCalls).toBe(3);
    expect(bufferSourceStarts).toBe(3);
    expect(biquadCalls).toBe(3);
    engine.destroy();

    // Throwing AudioContext constructor must fail safely without setting context
    (window as unknown as { AudioContext: unknown }).AudioContext = class {
      constructor() {
        throw new Error('Blocked by browser policy');
      }
    };
    const blockedEngine = new SoundEngine();
    expect(blockedEngine.unlock()).toBe(false);
    expect(blockedEngine.hasContext()).toBe(false);
    expect(() => blockedEngine.playGunshot()).not.toThrow();
    blockedEngine.destroy();
  });

  it('integrates YandexGamesBridge with YaGames mock (rewarded callbacks, game_api_pause/resume, LoadingAPI.ready)', async () => {
    envBackup = backupGlobals();
    createFakeDomEnv('http://127.0.0.1:5173/');

    let readyCalls = 0;
    const sdkListeners = new Map<string, Set<() => void>>();
    let rewardedMode: 'success' | 'error' = 'success';

    const mockRawSdk = {
      environment: { i18n: { lang: 'ru', tld: 'ru' } },
      deviceInfo: { isDesktop: () => true },
      features: {
        LoadingAPI: {
          ready: () => {
            readyCalls += 1;
          },
        },
        GameplayAPI: {
          start: () => {},
          stop: () => {},
        },
      },
      on(evt: string, fn: () => void) {
        if (!sdkListeners.has(evt)) sdkListeners.set(evt, new Set());
        sdkListeners.get(evt)!.add(fn);
      },
      adv: {
        showRewardedVideo: (opts: {
          callbacks?: {
            onOpen?: () => void;
            onRewarded?: () => void;
            onClose?: () => void;
            onError?: (e: unknown) => void;
          };
        }) => {
          opts.callbacks?.onOpen?.();
          if (rewardedMode === 'success') {
            opts.callbacks?.onRewarded?.();
            opts.callbacks?.onClose?.();
          } else {
            opts.callbacks?.onError?.(new Error('ad failed'));
          }
        },
      },
    };

    (window as unknown as { YaGames: { init: () => Promise<unknown> } }).YaGames = {
      init: async () => mockRawSdk,
    };

    const pauseEvents: boolean[] = [];
    const bridge = new YandexGamesBridge({
      platform: 'yandex',
      onPauseChange: (p) => pauseEvents.push(p),
    });
    await bridge.init();

    expect(bridge.getPlatform()).toBe('yandex');
    expect(bridge.isMock()).toBe(false);
    expect(bridge.getLanguage()).toBe('ru');

    // LoadingAPI.ready() is strictly idempotent
    bridge.markGameReady();
    bridge.markGameReady();
    expect(readyCalls).toBe(1);

    // Rewarded success & error paths
    rewardedMode = 'success';
    expect(await bridge.showRewarded('test_placement')).toEqual({ rewarded: true });
    expect(bridge.audioGuard.isEffectivelyMuted()).toBe(false);

    rewardedMode = 'error';
    const errRes = await bridge.showRewarded('test_placement');
    expect(errRes.rewarded).toBe(false);
    expect(bridge.audioGuard.isEffectivelyMuted()).toBe(false);

    // game_api_pause / game_api_resume pause & mute audio
    for (const fn of sdkListeners.get('game_api_pause') ?? []) fn();
    expect(bridge.audioGuard.isEffectivelyMuted()).toBe(true);
    for (const fn of sdkListeners.get('game_api_resume') ?? []) fn();
    expect(bridge.audioGuard.isEffectivelyMuted()).toBe(false);
    expect(pauseEvents).toContain(true);
    expect(pauseEvents).toContain(false);

    bridge.destroy();
  });

  it('guards claimRewarded before showing ads and pays fallback coins when summary has 0 coins', async () => {
    envBackup = backupGlobals();
    createFakeDomEnv();

    let adCalls = 0;
    const ps = new PlatformService();
    const store = createGameStore(ps);
    await store.getState().hydrate(ps);
    const origShow = ps.showRewarded.bind(ps);
    ps.showRewarded = async () => {
      adCalls += 1;
      return { rewarded: true };
    };

    // Fatigue 0 -> instant_recovery skips ad completely
    expect(await store.getState().claimRewarded('instant_recovery')).toBe(false);
    expect(adCalls).toBe(0);

    // No prior race summary -> double_coins grants 100 fallback coins
    const startCoins = store.getState().career.coins;
    expect(await store.getState().claimRewarded('double_coins')).toBe(true);
    expect(adCalls).toBe(1);
    expect(store.getState().career.coins).toBe(startCoins + 100);

    // Already claimed positive race summary -> double_coins skips ad completely
    store.setState({
      lastRaceSummary: {
        distanceId: '500m',
        stadiumId: 'yard_sshor',
        finishTimeSec: 42.1,
        disqualified: false,
        wonMatchup: true,
        coinsEarned: 150,
        ratingEarned: 25,
        evsk: {
          achievedRank: '2_adult',
          uncappedRank: '2_adult',
          wasCappedByArena: false,
          isPersonalBest: false,
          nextRank: '1_adult',
          deltaToNextSec: 0.4,
        },
        doubleCoinsClaimed: true,
      },
    });
    expect(await store.getState().claimRewarded('double_coins')).toBe(false);
    expect(adCalls).toBe(1);

    ps.showRewarded = origShow;
    ps.destroy();
  });
});
