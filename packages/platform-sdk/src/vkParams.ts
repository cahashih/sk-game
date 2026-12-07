import { normalizeLangCode } from './i18n';
import type { DeviceType, SupportedLang, VkBridgeLike, VkLaunchParams } from './types';

function getUtf8ByteLength(str: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).length;
  }
  let bytes = 0;
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}

/**
 * Splits a string into UTF-8 byte-bounded chunks without breaking surrogate pairs (emojis/Cyrillic).
 */
export function splitUtf8Chunks(str: string, maxBytes = 3600): string[] {
  if (str.length === 0) return [''];
  const bound = Math.max(64, maxBytes);
  const chunks: string[] = [];
  let current = '';
  let currentBytes = 0;

  for (const ch of str) {
    const chBytes = getUtf8ByteLength(ch);
    if (currentBytes + chBytes > bound && current.length > 0) {
      chunks.push(current);
      current = ch;
      currentBytes = chBytes;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }
  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
}

function collectSearchParams(search?: string, hash?: string): URLSearchParams {
  const merged = new URLSearchParams();
  const sources: string[] = [];
  if (search) sources.push(search);
  if (hash) {
    const qIdx = hash.indexOf('?');
    sources.push(qIdx >= 0 ? hash.slice(qIdx) : hash.replace(/^#/, ''));
  }
  for (const src of sources) {
    if (!src) continue;
    const cleaned = src.startsWith('?') ? src.slice(1) : src;
    if (!cleaned.includes('=')) continue;
    const sp = new URLSearchParams(cleaned);
    sp.forEach((value, key) => {
      merged.set(key, value);
    });
  }
  return merged;
}

export function parseVkLaunchParams(search?: string, hash?: string): VkLaunchParams {
  const s = search ?? (typeof window !== 'undefined' ? window.location?.search : '');
  const h = hash ?? (typeof window !== 'undefined' ? window.location?.hash : '');
  const params = collectSearchParams(s, h);

  const appId = params.get('vk_app_id') ?? undefined;
  const userId = params.get('vk_user_id') ?? undefined;
  const language = params.get('vk_language') ?? undefined;
  const platform = params.get('vk_platform') ?? undefined;
  const isFavRaw = params.get('vk_is_favorite');
  const explicitPlatform = params.get('platform')?.toLowerCase();

  return {
    appId,
    userId,
    language,
    platform,
    isFavorite: isFavRaw === '1' || isFavRaw === 'true',
    explicitVk: explicitPlatform === 'vk' || Boolean(appId || userId || platform),
  };
}

export function isVkLaunchEnvironment(
  search?: string,
  hash?: string,
  bridge?: VkBridgeLike | null
): boolean {
  const lp = parseVkLaunchParams(search, hash);
  if (lp.explicitVk) return true;
  if (bridge && (bridge.isEmbedded?.() || bridge.isWebView?.())) return true;
  return false;
}

export function mapVkLanguage(vkLang?: string | null): SupportedLang {
  const code = normalizeLangCode(vkLang);
  if (!code) return 'ru';
  if (code === 'ru' || code === 'uk' || code === 'be' || code === 'kk') return 'ru';
  if (code === 'tr') return 'tr';
  if (code === 'en') return 'en';
  return 'ru';
}

export function mapVkPlatformToDevice(vkPlatform?: string | null): DeviceType | null {
  if (!vkPlatform) return null;
  const p = vkPlatform.toLowerCase();
  if (p.includes('ipad')) return 'tablet';
  if (p.startsWith('mobile_')) return 'mobile';
  if (p.startsWith('desktop_')) return 'desktop';
  return null;
}
