import type { SupportedLang } from './types';

const DEFAULT_SUPPORTED: readonly SupportedLang[] = ['ru', 'en', 'tr'];

export function normalizeLangCode(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw.trim().toLowerCase().split(/[-_]/)[0] ?? '';
}

export function detectLanguage(
  sdkLang?: string | null,
  supported: readonly SupportedLang[] = DEFAULT_SUPPORTED,
  fallback: SupportedLang = 'en',
  navigatorLangOverride?: string | null
): SupportedLang {
  const fromSdk = normalizeLangCode(sdkLang);
  if (fromSdk) {
    if ((supported as readonly string[]).includes(fromSdk)) {
      return fromSdk as SupportedLang;
    }
    // Explicit unsupported SDK language must fall back to default ('en'), never leak local OS language.
    return fallback;
  }

  const rawNav =
    navigatorLangOverride !== undefined
      ? navigatorLangOverride
      : typeof navigator !== 'undefined'
        ? navigator.language || navigator.languages?.[0]
        : '';
  const navLang = normalizeLangCode(rawNav);
  if (navLang && (supported as readonly string[]).includes(navLang)) {
    return navLang as SupportedLang;
  }

  return fallback;
}
