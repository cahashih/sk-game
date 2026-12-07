import type { SupportedLang } from '@yandex-sdk';

export interface VkRuntimeConfig {
  env?: 'staging' | 'prod';
  allowDirectAccess?: boolean;
  vkAppId?: string;
}

export interface VkGateParamsResult {
  hasVkSignedParams: boolean;
  vkPlatform: string;
  hasDevUser: boolean;
  rawQuery: string;
}

export interface VkGateEvalContext {
  buildPlatform?: string;
  hostname: string;
  search: string;
  hash: string;
  inIframe: boolean;
  allowDirectAccess?: boolean;
}

const VK_MOBILE_NATIVE_PLATFORMS = new Set([
  'mobile_android',
  'mobile_iphone',
  'mobile_ipad',
  'mobile_android_messenger',
  'mobile_iphone_messenger',
]);

let cachedRuntimeConfig: VkRuntimeConfig | null = null;

/** Returns true for localhost / loopback hosts where local dev/preview is never gated. */
export function isLocalDevHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  return (
    host === '' ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '[::1]'
  );
}

/** Detects UI language from navigator.language for standalone gate visitors (RU/EN/TR). */
export function detectBrowserLang(): SupportedLang {
  if (typeof navigator === 'undefined') return 'ru';
  const raw = (navigator.language || '').trim().toLowerCase();
  if (raw.startsWith('tr')) return 'tr';
  if (/^(ru|uk|be|kk)\b/.test(raw) || raw.startsWith('ru') || raw.startsWith('uk')) {
    return 'ru';
  }
  return 'en';
}

/** Safely checks whether current window runs inside an iframe. */
export function detectInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

/** Extracts VK launch parameters from search or hash query string. */
export function parseVkGateParams(search: string, hash: string): VkGateParamsResult {
  let rawQuery = search || '';
  let params = new URLSearchParams(rawQuery);

  if (!params.has('vk_user_id') && !params.has('dev_user') && hash) {
    const qIdx = hash.indexOf('?');
    if (qIdx !== -1) {
      rawQuery = hash.slice(qIdx);
      params = new URLSearchParams(rawQuery);
    }
  }

  const hasVkSignedParams = Boolean(
    params.get('sign')?.trim() && params.get('vk_user_id')?.trim()
  );
  const vkPlatform = (params.get('vk_platform') ?? '').trim().toLowerCase();
  const hasDevUser = Boolean(params.get('dev_user')?.trim());

  return { hasVkSignedParams, vkPlatform, hasDevUser, rawQuery };
}

/** True when vk_platform indicates an official VK mobile native WebView. */
export function isVkMobileNativePlatform(vkPlatform: string): boolean {
  return VK_MOBILE_NATIVE_PLATFORMS.has(vkPlatform.trim().toLowerCase());
}

/**
 * Synchronous pre-check: determines if we must query `/sk-runtime.json` before booting the game.
 * Localhost, non-VK builds, valid VK iframes, and VK mobile WebViews boot immediately.
 */
export function shouldCheckRuntimeGate(
  ctx: Omit<VkGateEvalContext, 'allowDirectAccess'>
): boolean {
  if (ctx.buildPlatform !== 'vk' || isLocalDevHost(ctx.hostname)) {
    return false;
  }
  const { hasVkSignedParams, vkPlatform } = parseVkGateParams(ctx.search, ctx.hash);
  if (hasVkSignedParams && (ctx.inIframe || isVkMobileNativePlatform(vkPlatform))) {
    return false;
  }
  return true;
}

/**
 * Evaluates whether direct access should be blocked by the VK-only gate.
 * Authelia-protected staging sets `allowDirectAccess: true` in `/sk-runtime.json`.
 * Prod defaults to `false` (fail-closed) when runtime config is missing or disallows direct access.
 */
export function shouldBlockVkAccess(ctx: VkGateEvalContext): boolean {
  if (ctx.buildPlatform !== 'vk' || isLocalDevHost(ctx.hostname) || ctx.allowDirectAccess === true) {
    return false;
  }
  const { hasVkSignedParams, vkPlatform } = parseVkGateParams(ctx.search, ctx.hash);
  if (hasVkSignedParams && (ctx.inIframe || isVkMobileNativePlatform(vkPlatform))) {
    return false;
  }
  return true;
}

export function getCachedVkRuntimeConfig(): VkRuntimeConfig | null {
  return cachedRuntimeConfig;
}

/** Fetches Nginx-served `/sk-runtime.json` with a short timeout; returns null on failure. */
export async function fetchVkRuntimeConfig(timeoutMs = 2500): Promise<VkRuntimeConfig | null> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') {
    return null;
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch('./sk-runtime.json', {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
      signal: controller.signal,
    });
    if (!resp.ok) {
      return null;
    }
    const data = (await resp.json()) as VkRuntimeConfig;
    cachedRuntimeConfig = data;
    return data;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}
