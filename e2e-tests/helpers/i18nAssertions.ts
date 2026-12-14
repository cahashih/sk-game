import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sleep, type CdpBrowserHandle } from './cdp-browser';
import { loadAppModule } from './env-shim';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');
const PUBLIC_DIR = path.join(PROJECT_ROOT, 'public');

const UNRESOLVED_INTERPOLATION_REGEX = /\{\{[^{}]+\}\}|\{[a-zA-Z_][a-zA-Z0-9_]*\}/g;
const RAW_DOT_KEY_REGEX =
  /\b[a-z][a-zA-Z0-9_]*\.[a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)*\b/g;
const URL_REGEX = /https?:\/\/[^\s"'<>]+/gi;

function loadLocaleRegistry(): { keys: Set<string>; namespaces: Set<string> } {
  const keys = new Set<string>();
  const namespaces = new Set<string>([
    'game',
    'common',
    'nav',
    'quicksetup',
    'race',
    'distances',
    'tracks',
    'stadiums',
    'stats',
    'training',
    'workshop',
    'coaches',
    'evsk',
    'leaderboard',
    'shop',
    'mock',
    'menu',
    'hud',
    'career',
    'stadium',
    'coach',
    'sdk',
    'audio',
    'errors',
    'results',
    'setup',
    'meta',
    'ui',
    'i18n',
  ]);

  const localesDir = path.join(PROJECT_ROOT, 'src', 'locales');
  const collectKeys = (obj: unknown, prefix = ''): void => {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return;
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      const next = prefix ? `${prefix}.${k}` : k;
      if (!prefix) namespaces.add(k.toLowerCase());
      if (typeof v === 'string') {
        keys.add(next);
      } else {
        collectKeys(v, next);
      }
    }
  };

  for (const file of ['ru.json', 'en.json', 'tr.json']) {
    const full = path.join(localesDir, file);
    if (fs.existsSync(full)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(full, 'utf8'));
        collectKeys(parsed);
      } catch {
        // Ignore unreadable/malformed locale file
      }
    }
  }

  return { keys, namespaces };
}

const LOCALE_REGISTRY = loadLocaleRegistry();

const ALLOWED_DOT_TOKENS = new Set([
  'vk.com',
  'yandex.ru',
  'yandex.com',
  'commons.wikimedia.org',
  'en.wikipedia.org',
  'ru.wikipedia.org',
  'wikimedia.org',
  'wikipedia.org',
  'creativecommons.org',
  'sdk.js',
  'index.html',
  'dist.zip',
  'e.g',
  'i.e',
  'cc.by',
  'by.sa',
]);

const ALLOWED_EXTENSIONS = /\.(webp|png|jpg|jpeg|svg|gif|json|js|mjs|css|html|zip)$/i;
const ALLOWED_TLDS = /\.(com|ru|org|net|io|dev|app)$/i;
const SEMVER_LIKE = /^v\d+(?:\.\d+)+$/i;

export function findRawI18nKeys(text: string): string[] {
  const hits: string[] = [];

  const interpMatches = text.match(UNRESOLVED_INTERPOLATION_REGEX) ?? [];
  for (const m of interpMatches) {
    hits.push(m);
  }

  const textWithoutUrls = text.replace(URL_REGEX, ' ');
  const dotMatches = textWithoutUrls.match(RAW_DOT_KEY_REGEX) ?? [];
  for (const token of dotMatches) {
    const lower = token.toLowerCase();
    if (ALLOWED_DOT_TOKENS.has(lower)) continue;
    if (ALLOWED_EXTENSIONS.test(lower)) continue;
    if (SEMVER_LIKE.test(token)) continue;
    if (lower.startsWith('http.') || lower.startsWith('www.')) continue;
    if (ALLOWED_TLDS.test(lower) && !LOCALE_REGISTRY.keys.has(token)) continue;

    if (LOCALE_REGISTRY.keys.has(token)) {
      hits.push(token);
      continue;
    }

    const firstSegment = token.split('.')[0].toLowerCase();
    if (LOCALE_REGISTRY.namespaces.has(firstSegment)) {
      hits.push(token);
      continue;
    }

    if (lower.includes('_') || token.split('.').length >= 3) {
      hits.push(token);
    }
  }

  return Array.from(new Set(hits));
}

export function assertNoRawI18nKeys(text: string, screenLabel: string): void {
  const clean = text.trim();
  if (clean.length === 0) {
    throw new Error(`Screen "${screenLabel}" rendered empty body text.`);
  }
  const rawKeys = findRawI18nKeys(clean);
  if (rawKeys.length > 0) {
    throw new Error(
      `Raw i18n keys/placeholders detected on "${screenLabel}": ${rawKeys.join(', ')}`
    );
  }
}

export interface ScreenWalkTarget {
  label: string;
  selectors: string[];
  textPattern: RegExp;
}

export const ALL_NAV_TARGETS: ScreenWalkTarget[] = [
  {
    label: 'QuickRaceSetup',
    selectors: ['[data-testid="btn-quick-race"]', '[data-testid="nav-quick-race"]'],
    textPattern: /Быстрый старт|Быстрый забег|Quick Race|Quick Start/i,
  },
  {
    label: 'CareerHub',
    selectors: ['[data-testid="nav-career"]'],
    textPattern: /Карьера|Атлет|Career|Athlete/i,
  },
  {
    label: 'StadiumsMap',
    selectors: ['[data-testid="nav-stadiums"]'],
    textPattern: /Стадионы|Катки|Карта|Stadiums|Arenas/i,
  },
  {
    label: 'Training',
    selectors: ['[data-testid="nav-training"]'],
    textPattern: /Сборы|Тренировки|Training|Camps/i,
  },
  {
    label: 'Workshop',
    selectors: ['[data-testid="nav-workshop"]'],
    textPattern: /Мастерская|Экипировка|Workshop|Gear/i,
  },
  {
    label: 'Coaches',
    selectors: ['[data-testid="nav-coaches"]'],
    textPattern: /Тренеры|Тренер|Coaches|Coach/i,
  },
  {
    label: 'EvskBook',
    selectors: ['[data-testid="nav-evsk"]'],
    textPattern: /ЕВСК|Разряды|Нормативы|EVSK|Ranks/i,
  },
  {
    label: 'Leaderboards',
    selectors: ['[data-testid="nav-leaderboards"]'],
    textPattern: /Лидерборды|Рекорды|Рейтинг|Leaderboards|Records/i,
  },
  {
    label: 'Shop',
    selectors: ['[data-testid="nav-shop"]'],
    textPattern: /Магазин|Покупки|Shop|Store/i,
  },
];

export async function walkAllScreensAndAssertI18n(
  browser: CdpBrowserHandle,
  langLabel: string,
  useTouch = false
): Promise<string[]> {
  const visited: string[] = [];

  const rootText = await browser.evaluate<string>(
    () => (document.body.innerText || '').trim()
  );
  assertNoRawI18nKeys(rootText, `Home(${langLabel})`);
  visited.push('Home');

  for (const target of ALL_NAV_TARGETS) {
    // Every screen opens from the sport base and closes with the same back button,
    // so the walk returns to the base before opening the next screen (the first
    // pass may also start from wherever the caller left the app).
    if (!(await browser.findSelector(['[data-testid="btn-start-race"]']))) {
      await browser.returnToSportBase();
      await sleep(120);
    }

    const found = await browser.findSelector(target.selectors, target.textPattern);
    if (!found) {
      throw new Error(
        `Navigation target "${target.label}" not found on ${langLabel} UI (tried ${target.selectors.join(', ')})`
      );
    }

    if (target.label === 'QuickRaceSetup') {
      // The base is the quick-race home: its setup is a modal over it, and the big
      // START button launches a race, so only the modal is opened and checked here.
      await browser.clickResilient(['[data-testid="btn-open-setup"]']);
      await sleep(120);
      const modalText = await browser.evaluate<string>(
        () => (document.body.innerText || '').trim()
      );
      assertNoRawI18nKeys(modalText, `${target.label}(${langLabel})`);
      await browser.clickResilient(['[data-testid="btn-close-setup"]']);
      await sleep(80);
      visited.push(target.label);
      continue;
    }

    await browser.clickResilient(target.selectors, target.textPattern, useTouch);
    await sleep(120);
    const screenText = await browser.evaluate<string>(
      () => (document.body.innerText || '').trim()
    );
    assertNoRawI18nKeys(screenText, `${target.label}(${langLabel})`);
    visited.push(target.label);
  }

  return visited;
}

export interface StadiumManifestAuditItem {
  id: string;
  lapLengthM: number;
  hasElectronicTiming: boolean;
  sourceUrl: string;
  author: string;
  license: string;
  localPath: string;
  fallbackSvgPath: string;
  localExists: boolean;
  fallbackExists: boolean;
}

export interface StadiumManifestAuditReport {
  stadiumCount: number;
  items: StadiumManifestAuditItem[];
  errors: string[];
}

export async function auditStadiumManifestConfig(): Promise<StadiumManifestAuditReport> {
  const mod = await loadAppModule<Record<string, unknown>>('config/stadiums');
  const rawList =
    (mod.STADIUMS_CONFIG as unknown[]) ??
    (mod.STADIUMS as unknown[]) ??
    (mod.STADIUM_CONFIGS as unknown[]) ??
    (mod.default as unknown[]) ??
    Object.values(mod).find((v) => Array.isArray(v) && v.length > 0);

  if (!Array.isArray(rawList) || rawList.length === 0) {
    throw new Error(
      'src/config/stadiums.ts did not export a non-empty STADIUMS / STADIUM_CONFIGS array.'
    );
  }

  const items: StadiumManifestAuditItem[] = [];
  const errors: string[] = [];

  for (const raw of rawList) {
    const s = raw as Record<string, unknown>;
    const id = String(s.id ?? 'unknown');
    const lapLengthM = Number(s.lapLengthM ?? 0);
    const hasElectronicTiming = Boolean(s.hasElectronicTiming);
    const media = (s.media as Record<string, unknown> | undefined) ?? {};

    const sourceUrl = String(media.sourceUrl ?? '').trim();
    const author = String(media.author ?? '').trim();
    const license = String(media.license ?? '').trim();
    const localPath = String(media.localPath ?? '').trim();
    const fallbackSvgPath = String(media.fallbackSvgPath ?? '').trim();

    const resolvePublic = (rel: string): boolean => {
      if (!rel) return false;
      const clean = rel.replace(/^\.\//, '').replace(/^\/+/, '');
      const full = path.join(PUBLIC_DIR, clean);
      return fs.existsSync(full) && fs.statSync(full).isFile();
    };

    const localExists = resolvePublic(localPath);
    const fallbackExists = resolvePublic(fallbackSvgPath);

    if (!sourceUrl) {
      errors.push(`Stadium "${id}" missing media.sourceUrl`);
    }
    if (!author) {
      errors.push(`Stadium "${id}" missing media.author`);
    }
    if (!license) {
      errors.push(`Stadium "${id}" missing media.license`);
    }
    if (!localPath && !fallbackSvgPath) {
      errors.push(`Stadium "${id}" missing both media.localPath and media.fallbackSvgPath`);
    } else if (!localExists && !fallbackExists) {
      errors.push(
        `Stadium "${id}" local media files missing under public/ (localPath="${localPath}", fallbackSvgPath="${fallbackSvgPath}")`
      );
    }

    items.push({
      id,
      lapLengthM,
      hasElectronicTiming,
      sourceUrl,
      author,
      license,
      localPath,
      fallbackSvgPath,
      localExists,
      fallbackExists,
    });
  }

  return {
    stadiumCount: items.length,
    items,
    errors,
  };
}
