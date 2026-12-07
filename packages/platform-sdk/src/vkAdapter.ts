import type {
  ShortcutPromptResult,
  VkBridgeEvent,
  VkBridgeLike,
  VkUserProfile,
  YandexPlayerApi,
} from './types';
import { splitUtf8Chunks } from './vkParams';

export * from './vkParams';

const VK_CHUNK_META_SUFFIX = '__meta';
const VK_CHUNK_PREFIX = '__c';
const VK_MAX_CHUNKS = 40; // ~144 KB across VK storage keys, safely under Yandex 200 KB cap too
const VK_DEFAULT_CHUNK_BYTES = 3600; // Strict margin under VKWebAppStorageSet 4096-byte limit

interface VkChunkMeta {
  v: 1;
  chunks: number;
  updatedAt: number;
}

function sanitizeVkKey(key: string): string {
  return key.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
}

/**
 * Adapts VKWebAppStorageGet/Set (4096-byte per-key hard cap) into the standard YandexPlayerApi interface.
 */
export function createVkChunkedCloudPlayer(
  bridge: VkBridgeLike,
  userId?: string
): YandexPlayerApi {
  const knownCounts: Record<string, number> = {};

  return {
    getMode: () => 'full',
    getUniqueID: () => (userId ? `vk_${userId}` : 'vk_player'),

    async getData(keys?: string[]): Promise<Record<string, unknown>> {
      const targetKeys = keys && keys.length > 0 ? keys : ['perekup_v1'];
      const out: Record<string, unknown> = {};
      const metaKeyByOrig = new Map<string, string>();
      for (const orig of targetKeys) {
        metaKeyByOrig.set(orig, `${sanitizeVkKey(orig)}${VK_CHUNK_META_SUFFIX}`);
      }

      const metaRes = await bridge.send('VKWebAppStorageGet', {
        keys: Array.from(metaKeyByOrig.values()),
      });
      const metaEntries = Array.isArray(metaRes?.keys)
        ? (metaRes.keys as Array<{ key: string; value: string }>)
        : [];
      const metaValueMap = new Map(metaEntries.map((e) => [e.key, e.value]));

      const chunkFetchKeys: string[] = [];
      const parsedMeta = new Map<string, VkChunkMeta>();

      for (const orig of targetKeys) {
        const metaKey = metaKeyByOrig.get(orig)!;
        const rawMeta = metaValueMap.get(metaKey);
        if (!rawMeta) continue;
        try {
          const meta = JSON.parse(rawMeta) as VkChunkMeta;
          if (!meta || typeof meta.chunks !== 'number' || meta.chunks <= 0) continue;
          const safe = sanitizeVkKey(orig);
          parsedMeta.set(orig, meta);
          knownCounts[orig] = meta.chunks;
          for (let i = 0; i < meta.chunks; i += 1) {
            chunkFetchKeys.push(`${safe}${VK_CHUNK_PREFIX}${i}`);
          }
        } catch {
          // Ignore malformed cloud metadata; caller falls back to localStorage cleanly
        }
      }

      if (chunkFetchKeys.length === 0) return out;

      const chunkMap = new Map<string, string>();
      for (let offset = 0; offset < chunkFetchKeys.length; offset += 50) {
        const batch = chunkFetchKeys.slice(offset, offset + 50);
        const res = await bridge.send('VKWebAppStorageGet', { keys: batch });
        const rows = Array.isArray(res?.keys)
          ? (res.keys as Array<{ key: string; value: string }>)
          : [];
        for (const row of rows) {
          chunkMap.set(row.key, row.value ?? '');
        }
      }

      for (const [orig, meta] of parsedMeta.entries()) {
        const safe = sanitizeVkKey(orig);
        let combined = '';
        let complete = true;
        for (let i = 0; i < meta.chunks; i += 1) {
          const part = chunkMap.get(`${safe}${VK_CHUNK_PREFIX}${i}`);
          if (typeof part !== 'string' || part.length === 0) {
            complete = false;
            break;
          }
          combined += part;
        }
        if (complete && combined.length > 0) {
          try {
            out[orig] = JSON.parse(combined);
          } catch {
            // Incomplete or corrupt JSON; leave omitted for local fallback
          }
        }
      }

      return out;
    },

    async setData(data: Record<string, unknown>): Promise<void> {
      for (const [origKey, value] of Object.entries(data)) {
        const safe = sanitizeVkKey(origKey);
        const serialized = JSON.stringify(value);
        const chunks = splitUtf8Chunks(serialized, VK_DEFAULT_CHUNK_BYTES);
        if (chunks.length > VK_MAX_CHUNKS) {
          throw new Error(`VK storage overflow: ${chunks.length} chunks > ${VK_MAX_CHUNKS}`);
        }

        const prevCount = knownCounts[origKey] ?? 0;
        for (let i = 0; i < chunks.length; i += 1) {
          await bridge.send('VKWebAppStorageSet', {
            key: `${safe}${VK_CHUNK_PREFIX}${i}`,
            value: chunks[i],
          });
        }

        const meta: VkChunkMeta = {
          v: 1,
          chunks: chunks.length,
          updatedAt: Date.now(),
        };
        await bridge.send('VKWebAppStorageSet', {
          key: `${safe}${VK_CHUNK_META_SUFFIX}`,
          value: JSON.stringify(meta),
        });

        for (let i = chunks.length; i < prevCount; i += 1) {
          await bridge.send('VKWebAppStorageSet', {
            key: `${safe}${VK_CHUNK_PREFIX}${i}`,
            value: '',
          });
        }
        knownCounts[origKey] = chunks.length;
      }
    },
  };
}

function formatVkBridgeError(err: unknown, fallback: string): string {
  if (err instanceof Error) return err.message || fallback;
  if (err && typeof err === 'object') {
    const rec = err as Record<string, unknown>;
    const data =
      rec.error_data && typeof rec.error_data === 'object'
        ? (rec.error_data as Record<string, unknown>)
        : rec;
    const parts = [
      typeof rec.error_type === 'string' ? rec.error_type : '',
      data.error_code !== undefined ? String(data.error_code) : '',
      typeof data.error_reason === 'string' ? data.error_reason : '',
      typeof data.error_description === 'string' ? data.error_description : '',
      typeof rec.message === 'string' ? rec.message : '',
    ].filter(Boolean);
    if (parts.length > 0) return parts.join(':');
  }
  return String(err ?? fallback);
}

function isVkUserCancelError(errMsg: string): boolean {
  const low = errMsg.toLowerCase();
  return (
    low.includes('cancel') ||
    low.includes('closed') ||
    low.includes('dismiss') ||
    low.includes('user_denied') ||
    low.includes('user denied')
  );
}

export class VkGamesAdapter {
  private bridge: VkBridgeLike;
  private listener: ((event: VkBridgeEvent) => void) | null = null;

  constructor(bridge: VkBridgeLike) {
    this.bridge = bridge;
  }

  public isEmbedded(): boolean {
    return Boolean(this.bridge.isEmbedded?.() || this.bridge.isWebView?.());
  }

  public async init(onLifecyclePause?: (paused: boolean) => void): Promise<boolean> {
    if (onLifecyclePause && this.bridge.subscribe) {
      this.listener = (event: VkBridgeEvent) => {
        const type = event?.detail?.type;
        if (type === 'VKWebAppViewHide') {
          onLifecyclePause(true);
        } else if (type === 'VKWebAppViewRestore') {
          onLifecyclePause(false);
        }
      };
      this.bridge.subscribe(this.listener);
    }

    if (!this.isEmbedded()) {
      return false;
    }

    try {
      const res = await Promise.race([
        this.bridge.send('VKWebAppInit'),
        new Promise<Record<string, unknown>>((_, reject) =>
          setTimeout(() => reject(new Error('VKWebAppInit timeout')), 4500)
        ),
      ]);
      void this.preloadAds();
      return res?.result !== false;
    } catch {
      return false;
    }
  }

  public async getUserInfo(): Promise<VkUserProfile | null> {
    if (!this.isEmbedded()) return null;
    try {
      const res = await Promise.race([
        this.bridge.send('VKWebAppGetUserInfo'),
        new Promise<Record<string, unknown>>((_, reject) =>
          setTimeout(() => reject(new Error('VKWebAppGetUserInfo timeout')), 2500)
        ),
      ]);
      const firstName = typeof res?.first_name === 'string' ? res.first_name.trim() : '';
      const lastName = typeof res?.last_name === 'string' ? res.last_name.trim() : '';
      const fullName = [firstName, lastName].filter(Boolean).join(' ').trim().slice(0, 48);
      if (!fullName) return null;
      const rawPhoto =
        typeof res?.photo_100 === 'string'
          ? res.photo_100
          : typeof res?.photo_200 === 'string'
            ? res.photo_200
            : '';
      const trimmedPhoto = rawPhoto.trim();
      const photoUrl = trimmedPhoto.startsWith('https://') ? trimmedPhoto : undefined;
      const id =
        typeof res?.id === 'number' && Number.isFinite(res.id) ? res.id : undefined;
      return { id, firstName, lastName, fullName, photoUrl };
    } catch {
      return null;
    }
  }

  public async preloadAds(): Promise<void> {
    if (!this.isEmbedded()) return;
    try {
      await Promise.allSettled([
        this.bridge.send('VKWebAppCheckNativeAds', { ad_format: 'interstitial' }),
        this.bridge.send('VKWebAppCheckNativeAds', {
          ad_format: 'reward',
          use_waterfall: true,
        }),
      ]);
    } catch {
      // Non-fatal
    }
  }

  public async showRewarded(): Promise<{ rewarded: boolean; error?: string }> {
    let lastError = 'vk_rewarded_not_shown';
    try {
      try {
        const res = await this.bridge.send('VKWebAppShowNativeAds', {
          ad_format: 'reward',
          use_waterfall: true,
        });
        if (res?.result === true) {
          return { rewarded: true };
        }
        lastError = 'vk_rewarded_result_false';
      } catch (err) {
        lastError = formatVkBridgeError(err, 'vk_rewarded_error');
      }

      if (!isVkUserCancelError(lastError)) {
        const low = lastError.toLowerCase();
        if (low.includes('param') || low.includes('waterfall')) {
          try {
            const fallbackRes = await this.bridge.send('VKWebAppShowNativeAds', {
              ad_format: 'reward',
            });
            if (fallbackRes?.result === true) {
              return { rewarded: true };
            }
          } catch (fallbackErr) {
            lastError = formatVkBridgeError(fallbackErr, lastError);
          }
        } else {
          try {
            const chk = await this.bridge.send('VKWebAppCheckNativeAds', {
              ad_format: 'reward',
              use_waterfall: true,
            });
            if (chk?.result === true) {
              const retryRes = await this.bridge.send('VKWebAppShowNativeAds', {
                ad_format: 'reward',
                use_waterfall: true,
              });
              if (retryRes?.result === true) {
                return { rewarded: true };
              }
            }
          } catch (retryErr) {
            lastError = formatVkBridgeError(retryErr, lastError);
          }
        }
      }

      return { rewarded: false, error: lastError };
    } finally {
      void this.bridge
        .send('VKWebAppCheckNativeAds', { ad_format: 'reward', use_waterfall: true })
        .catch(() => {});
    }
  }

  public async showInterstitial(): Promise<boolean> {
    try {
      const res = await this.bridge.send('VKWebAppShowNativeAds', { ad_format: 'interstitial' });
      return Boolean(res?.result);
    } catch {
      return false;
    } finally {
      void this.bridge
        .send('VKWebAppCheckNativeAds', { ad_format: 'interstitial' })
        .catch(() => {});
    }
  }

  public async showBanner(): Promise<boolean> {
    if (!this.isEmbedded()) return false;
    try {
      const res = await this.bridge.send('VKWebAppShowBannerAd', {
        banner_location: 'bottom',
      });
      return Boolean(res?.result ?? true);
    } catch {
      return false;
    }
  }

  public async hideBanner(): Promise<void> {
    if (!this.isEmbedded()) return;
    try {
      await this.bridge.send('VKWebAppHideBannerAd');
    } catch {
      // Safe no-op
    }
  }

  public async purchase(productId: string): Promise<{ ok: boolean; error?: string }> {
    if (!this.isEmbedded()) {
      return { ok: true };
    }
    try {
      const res = await this.bridge.send('VKWebAppShowOrderBox', {
        type: 'item',
        item: productId,
      });
      const status = typeof res?.status === 'string' ? res.status.trim().toLowerCase() : '';
      const ok =
        res?.success === true ||
        res?.result === true ||
        status === 'success' ||
        status === 'chargeable' ||
        (Boolean(res?.order_id) && status !== 'cancel' && status !== 'fail');
      if (ok) {
        return { ok: true };
      }
      return {
        ok: false,
        error: status ? `vk_order_${status}` : 'vk_purchase_not_confirmed',
      };
    } catch (err) {
      return { ok: false, error: formatVkBridgeError(err, 'vk_purchase_cancelled') };
    }
  }

  private async supportsMethod(method: string): Promise<boolean | null> {
    if (!this.isEmbedded()) return true;
    if (typeof this.bridge.supportsAsync !== 'function') return null;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    try {
      const supported = await Promise.race([
        this.bridge.supportsAsync(method),
        new Promise<null>((resolve) => {
          timerId = setTimeout(() => resolve(null), 1500);
        }),
      ]);
      return typeof supported === 'boolean' ? supported : null;
    } catch {
      return null;
    } finally {
      if (timerId !== null) {
        clearTimeout(timerId);
      }
    }
  }

  public async canAddToFavorites(): Promise<boolean> {
    if (!this.isEmbedded()) return true;
    if (typeof this.bridge.supportsAsync !== 'function') return true;
    const [favSupported, menuSupported] = await Promise.all([
      this.supportsMethod('VKWebAppAddToFavorites'),
      this.supportsMethod('VKWebAppAddToMenu'),
    ]);
    if (favSupported === true || menuSupported === true) return true;
    if (favSupported === false && menuSupported === false) return false;
    return true;
  }

  private async sendFavoriteMethod(
    method: 'VKWebAppAddToFavorites' | 'VKWebAppAddToMenu',
    resultEventName: 'VKWebAppAddToFavoritesResult' | 'VKWebAppAddToMenuResult'
  ): Promise<ShortcutPromptResult> {
    const bridge = this.bridge;
    let listener: ((event: VkBridgeEvent) => void) | null = null;
    let timerId: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
      if (listener && bridge.unsubscribe) {
        bridge.unsubscribe(listener);
      }
      listener = null;
    };

    try {
      type FavoriteRaceOutcome =
        | { kind: 'send'; res: Record<string, unknown> }
        | { kind: 'event'; ok: boolean }
        | { kind: 'timeout' };

      const racers: Array<Promise<FavoriteRaceOutcome>> = [];
      if (bridge.subscribe) {
        racers.push(
          new Promise<FavoriteRaceOutcome>((resolve) => {
            listener = (event: VkBridgeEvent) => {
              if (event?.detail?.type !== resultEventName) return;
              const data = event.detail.data;
              resolve({
                kind: 'event',
                ok: data?.result !== false && data?.success !== false,
              });
            };
            bridge.subscribe!(listener);
          })
        );
      }

      racers.push(
        bridge
          .send(method)
          .then((res): FavoriteRaceOutcome => ({ kind: 'send', res })),
        new Promise<FavoriteRaceOutcome>((resolve) => {
          timerId = setTimeout(() => resolve({ kind: 'timeout' }), 30_000);
        })
      );

      const outcome = await Promise.race(racers);
      if (outcome.kind === 'event') {
        return outcome.ok
          ? { ok: true }
          : { ok: false, cancelled: true, error: `${method}_false` };
      }
      if (outcome.kind === 'send') {
        const ok = outcome.res?.result !== false && outcome.res?.success !== false;
        return ok
          ? { ok: true }
          : { ok: false, cancelled: true, error: `${method}_false` };
      }
      return { ok: false, cancelled: false, error: `${method}_timeout` };
    } catch (err) {
      const errMsg = formatVkBridgeError(err, method);
      if (isVkUserCancelError(errMsg)) {
        return { ok: false, cancelled: true, error: errMsg };
      }
      const isUnsupported =
        /unsupport|unknown method|not supported|method.*not found|disabled|access/i.test(errMsg);
      if (!isUnsupported && /already|exist|in_favorites|in favorites/i.test(errMsg)) {
        return { ok: true };
      }
      return {
        ok: false,
        cancelled: false,
        unsupported: isUnsupported,
        error: errMsg,
      };
    } finally {
      cleanup();
    }
  }

  public async addToFavoritesDetailed(): Promise<ShortcutPromptResult> {
    if (!this.isEmbedded()) return { ok: true };
    let favSupported: boolean | null = null;
    let menuSupported: boolean | null = null;
    if (typeof this.bridge.supportsAsync === 'function') {
      [favSupported, menuSupported] = await Promise.all([
        this.supportsMethod('VKWebAppAddToFavorites'),
        this.supportsMethod('VKWebAppAddToMenu'),
      ]);
    }

    const candidates: Array<
      [
        'VKWebAppAddToFavorites' | 'VKWebAppAddToMenu',
        'VKWebAppAddToFavoritesResult' | 'VKWebAppAddToMenuResult',
      ]
    > = [];
    if (favSupported !== false) {
      candidates.push(['VKWebAppAddToFavorites', 'VKWebAppAddToFavoritesResult']);
    }
    if (menuSupported === true) {
      candidates.push(['VKWebAppAddToMenu', 'VKWebAppAddToMenuResult']);
    }

    if (candidates.length === 0) {
      return { ok: false, unsupported: true, error: 'vk_favorites_unsupported' };
    }

    let lastResult: ShortcutPromptResult = { ok: false, error: 'vk_favorites_failed' };
    for (const [method, resultEvent] of candidates) {
      const attempt = await this.sendFavoriteMethod(method, resultEvent);
      if (attempt.ok) {
        return { ok: true };
      }
      if (attempt.cancelled) {
        return attempt;
      }
      lastResult = attempt;
    }

    let lpTimer: ReturnType<typeof setTimeout> | null = null;
    try {
      const lp = await Promise.race([
        this.bridge.send('VKWebAppGetLaunchParams'),
        new Promise<Record<string, unknown> | null>((resolve) => {
          lpTimer = setTimeout(() => resolve(null), 2000);
        }),
      ]);
      if (
        lp &&
        (lp.vk_is_favorite === 1 || lp.vk_is_favorite === '1' || lp.vk_is_favorite === true)
      ) {
        return { ok: true };
      }
    } catch {
      // Safe fallback
    } finally {
      if (lpTimer !== null) {
        clearTimeout(lpTimer);
      }
    }

    return lastResult;
  }

  public async addToFavorites(): Promise<boolean> {
    return (await this.addToFavoritesDetailed()).ok;
  }

  public async inviteFriends(): Promise<boolean> {
    if (!this.isEmbedded()) return true;
    try {
      const res = await this.bridge.send('VKWebAppShowInviteBox');
      return Boolean(res?.success ?? res?.result ?? true);
    } catch {
      return false;
    }
  }

  public async shareWallPost(message: string): Promise<boolean> {
    if (!this.isEmbedded()) return true;
    try {
      const res = await this.bridge.send('VKWebAppShowWallPostBox', { message });
      return Boolean(res?.post_id ?? res?.result ?? true);
    } catch {
      return false;
    }
  }

  public async openLeaderboard(score: number): Promise<boolean> {
    if (!this.isEmbedded()) return true;
    try {
      await this.bridge.send('VKWebAppShowLeaderBoardBox', {
        user_result: Math.max(0, Math.floor(score)),
      });
      return true;
    } catch {
      return false;
    }
  }

  public async recommend(): Promise<boolean> {
    if (!this.isEmbedded()) return false;
    try {
      const res = await this.bridge.send('VKWebAppRecommend');
      return Boolean(res?.result);
    } catch {
      return false;
    }
  }

  public destroy(): void {
    if (this.listener && this.bridge.unsubscribe) {
      this.bridge.unsubscribe(this.listener);
    }
    this.listener = null;
  }
}
