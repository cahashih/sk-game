import { detectLanguage, type SupportedLang } from '@yandex-sdk';
import en from '../locales/en.json';
import ru from '../locales/ru.json';
import tr from '../locales/tr.json';

type LocaleNode = string | { [key: string]: LocaleNode };

const DICTIONARIES: Record<SupportedLang, Record<string, LocaleNode>> = {
  ru,
  en,
  tr,
};

export function resolveInitialLanguage(sdkLang?: string | null): SupportedLang {
  return detectLanguage(sdkLang, ['ru', 'en', 'tr'], 'en');
}

function lookupKey(dict: Record<string, LocaleNode>, key: string): string | null {
  const parts = key.split('.');
  let current: LocaleNode | undefined = dict;
  for (const part of parts) {
    if (!current || typeof current === 'string') {
      return null;
    }
    current = current[part];
  }
  return typeof current === 'string' ? current : null;
}

export function t(
  lang: SupportedLang,
  key: string,
  vars?: Record<string, string | number>
): string {
  const template =
    lookupKey(DICTIONARIES[lang] ?? DICTIONARIES.en, key) ??
    lookupKey(DICTIONARIES.en, key) ??
    key;

  if (!vars) return template;

  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_match, name: string) => {
    const val = vars[name];
    return val !== undefined ? String(val) : `{${name}}`;
  });
}

function collectKeys(node: Record<string, LocaleNode>, prefix = ''): string[] {
  const out: string[] = [];
  for (const [key, value] of Object.entries(node)) {
    const nextPrefix = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') {
      out.push(nextPrefix);
    } else if (value && typeof value === 'object') {
      out.push(...collectKeys(value, nextPrefix));
    }
  }
  return out;
}

export function getAllLocaleKeys(lang: SupportedLang): string[] {
  return collectKeys(DICTIONARIES[lang] ?? DICTIONARIES.en).sort();
}

export type { SupportedLang };
