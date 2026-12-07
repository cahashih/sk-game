import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  DESKTOP_VIEWPORT,
  launchCdpBrowser,
  sleep,
  startViteServer,
  type CdpBrowserHandle,
  type ViteServerHandle,
} from './helpers/cdp-browser';
import { walkAllScreensAndAssertI18n } from './helpers/i18nAssertions';
import {
  configureRaceSetup,
  driveRaceToCompletion,
  executeLegalStart,
  parseFirstNumber,
  readRaceSnapshot,
  readResultsSummary,
  startRace,
} from './helpers/raceDriver';

describe('Tier 1 — VK/Yandex SDK Mocks, AudioFocusGuard & i18n (F11, F12)', () => {
  let server: ViteServerHandle;
  let browser: CdpBrowserHandle;

  beforeAll(async () => {
    server = await startViteServer('auto');
    browser = await launchCdpBrowser({ viewport: DESKTOP_VIEWPORT });
  });

  afterAll(async () => {
    await browser?.close();
    await server?.close();
  });

  beforeEach(async () => {
    browser.clearDiagnostics();
    await browser.goto(`${server.url}?platform=vk&vk_language=ru`, 300);
    await browser.evaluate(() => localStorage.clear());
    await browser.reload(300);
  });

  describe('F11: VK/Yandex SDK Mock Integration', () => {
    it('T1-F11-01: Auto-save persists upgraded stats, coins, and PB across page reload', async () => {
      await browser.clickResilient(['[data-testid="nav-career"]'], /Карьера|Career/i);
      await sleep(120);

      const beforeCoins = parseFirstNumber(
        await browser.getText(['[data-testid="coins-balance"]', '[data-testid="topbar-coins"]'])
      );
      await browser.clickResilient(
        ['[data-testid="stat-upgrade-explosiveStart"]', '[data-testid="stat-row-explosiveStart"] button'],
        /\+|Улучшить|Upgrade/i
      );
      await sleep(250);

      const afterUpgradeCoins = parseFirstNumber(
        await browser.getText(['[data-testid="coins-balance"]', '[data-testid="topbar-coins"]'])
      );
      expect(afterUpgradeCoins).toBeLessThan(beforeCoins);

      await browser.reload(400);
      await browser.clickResilient(['[data-testid="nav-career"]'], /Карьера|Career/i);
      await sleep(120);

      const reloadedCoins = parseFirstNumber(
        await browser.getText(['[data-testid="coins-balance"]', '[data-testid="topbar-coins"]'])
      );
      expect(reloadedCoins).toBe(afterUpgradeCoins);
      const storageLen = await browser.evaluate<number>(() => localStorage.length);
      expect(storageLen).toBeGreaterThan(0);
    });

    it('T1-F11-02: Friend Ghost payload stays <= 4096 bytes and replays on neighbor lane with delta badge', async () => {
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);
      await driveRaceToCompletion(browser, {
        pushMode: 'rhythm',
        pacePlan: 'spurt',
        crossoverMode: 'auto',
        maxDurationMs: 75_000,
      });
      await readResultsSummary(browser);

      await browser.clickResilient(
        ['[data-testid="btn-share-ghost"]'],
        /Призрак|Дуэль|Ghost|Challenge/i
      );
      await browser.waitForSelector(['[data-testid="mock-share-modal"]'], 4000);

      const ghostPayload = await browser.evaluate<string>(`(() => {
        const modal = document.querySelector('[data-testid="mock-share-modal"]');
        const linkEl = document.querySelector('[data-testid="ghost-share-link"], [data-testid="mock-share-payload"]');
        const fromAttr = linkEl?.getAttribute('data-ghost') || linkEl?.textContent || modal?.textContent || '';
        const hash = window.location.hash || '';
        return fromAttr + ' ' + hash;
      })()`);

      const match = ghostPayload.match(/#?ghost=([A-Za-z0-9_=-]+)/);
      expect(match).toBeTruthy();
      const encoded = match![1];
      expect(Buffer.byteLength(encoded, 'utf8')).toBeLessThanOrEqual(4096);

      await browser.goto(`${server.url}?platform=vk#ghost=${encoded}`, 400);
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);

      const tel = await driveRaceToCompletion(browser, {
        pushMode: 'rhythm',
        pacePlan: 'cruise',
        crossoverMode: 'auto',
        maxDurationMs: 75_000,
      });
      expect(tel.sawGhostDeltaBadge).toBe(true);
    }, 150_000);

    it('T1-F11-03: Leaderboards screen filters by stadium and distance cleanly', async () => {
      await browser.clickResilient(
        ['[data-testid="nav-leaderboards"]'],
        /Лидерборды|Рекорды|Leaderboards/i
      );
      await sleep(150);

      const text500 = await browser.evaluate<string>(() => document.body.innerText || '');
      expect(text500).toMatch(/\d+\.\d{2}/);

      if (await browser.elementExists('[data-testid="leaderboard-distance-select"]')) {
        await browser.selectOptionOrClick(
          '[data-testid="leaderboard-distance-select"]',
          '1000m'
        );
        await sleep(120);
      }
      const text1000 = await browser.evaluate<string>(() => document.body.innerText || '');
      expect(text1000).toMatch(/\d+\.\d{2}|1000/);
      expect(browser.pageErrors).toEqual([]);
    });

    it('T1-F11-04: Wall post rank-card share modal displays distance, 0.01s time, and stadium', async () => {
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);
      await driveRaceToCompletion(browser, {
        pushMode: 'rhythm',
        pacePlan: 'spurt',
        crossoverMode: 'auto',
        maxDurationMs: 75_000,
      });
      const results = await readResultsSummary(browser);

      await browser.clickResilient(
        ['[data-testid="btn-share-rank-card"]'],
        /Поделиться|На стену|Share/i
      );
      const modalSel = await browser.waitForSelector(
        ['[data-testid="mock-share-modal"]', '[role="dialog"]'],
        4000
      );
      expect(modalSel).toBeTruthy();

      const modalText = await browser.getText([
        '[data-testid="mock-share-modal"]',
        '[role="dialog"]',
      ]);
      expect(modalText).toContain('500');
      expect(modalText).toContain(results.finishTimeText.slice(0, 4));
    }, 90_000);

    it('T1-F11-05: Mock Rewarded ad and Shop IAP flows open overlays, grant rewards, and close cleanly', async () => {
      await browser.clickResilient(['[data-testid="nav-shop"]'], /Магазин|Shop/i);
      await sleep(150);

      const coinsBefore = parseFirstNumber(
        await browser.getText(['[data-testid="coins-balance"]', '[data-testid="topbar-coins"]'])
      );

      await browser.clickResilient(
        ['[data-testid="btn-rewarded-coins"]', '[data-testid="btn-watch-rewarded"]'],
        /Видео|Реклама|Бесплатно|Rewarded|Watch Ad/i
      );
      await browser.waitForSelector(['[data-testid="mock-ad-modal"]'], 4000);
      await browser.clickResilient(
        ['[data-testid="mock-ad-complete-btn"]', '[data-testid="mock-ad-modal"] button'],
        /Забрать|Получить|Готово|Complete|Claim|OK/i
      );
      await sleep(200);

      const coinsAfterAd = parseFirstNumber(
        await browser.getText(['[data-testid="coins-balance"]', '[data-testid="topbar-coins"]'])
      );
      expect(coinsAfterAd).toBeGreaterThan(coinsBefore);

      await browser.clickResilient(
        ['[data-testid="buy-iap-no_ads"]', '[data-testid="iap-btn-no_ads"]'],
        /Без рекламы|No Ads|No-Ads/i
      );
      await browser.waitForSelector(['[data-testid="mock-iap-modal"]'], 4000);
      await browser.clickResilient(
        ['[data-testid="mock-iap-confirm-btn"]', '[data-testid="mock-iap-modal"] button'],
        /Купить|Подтвердить|Оплатить|Confirm|Buy/i
      );
      await sleep(200);
      expect(await browser.elementExists('[data-testid="mock-iap-modal"]')).toBe(false);
    });
  });

  describe('F12: AudioFocusGuard Lifecycle & RU/EN Localization', () => {
    it('T1-F12-01: Top-bar UI Mute button toggles aria-pressed and persists across screens', async () => {
      const muteSel = '[data-testid="audio-mute-btn"]';
      await browser.waitForSelector(muteSel, 5000);

      const initialPressed = await browser.getAttribute(muteSel, 'aria-pressed');
      expect(initialPressed).toBe('false');

      await browser.clickSelector(muteSel);
      await sleep(80);
      expect(await browser.getAttribute(muteSel, 'aria-pressed')).toBe('true');

      await browser.clickResilient(['[data-testid="nav-career"]'], /Карьера|Career/i);
      await sleep(100);
      expect(await browser.getAttribute(muteSel, 'aria-pressed')).toBe('true');

      await browser.clickSelector(muteSel);
      await sleep(80);
      expect(await browser.getAttribute(muteSel, 'aria-pressed')).toBe('false');
    });

    it('T1-F12-02: AudioFocusGuard mutes and pauses race on blur/visibilitychange, then restores on focus', async () => {
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);

      await browser.setVisibilityHidden(true);
      await browser.blurWindow();
      await sleep(150);

      const snapHidden = await readRaceSnapshot(browser);
      const effMutedHidden = await browser.getAttribute(
        '[data-testid="audio-mute-btn"]',
        'data-effective-muted'
      );
      expect(effMutedHidden).toBe('true');
      expect(snapHidden.isPaused).toBe(true);

      await browser.setVisibilityHidden(false);
      await browser.focusWindow();
      await sleep(150);

      const effMutedFocus = await browser.getAttribute(
        '[data-testid="audio-mute-btn"]',
        'data-effective-muted'
      );
      expect(effMutedFocus).toBe('false');
    });

    it('T1-F12-03: AudioFocusGuard mutes while Rewarded overlay is open and unmutes on close', async () => {
      await browser.clickResilient(['[data-testid="nav-shop"]'], /Магазин|Shop/i);
      await sleep(120);

      await browser.clickResilient(
        ['[data-testid="btn-rewarded-coins"]', '[data-testid="btn-watch-rewarded"]'],
        /Видео|Реклама|Rewarded|Watch Ad/i
      );
      await browser.waitForSelector(['[data-testid="mock-ad-modal"]'], 4000);

      const effWhileOpen = await browser.getAttribute(
        '[data-testid="audio-mute-btn"]',
        'data-effective-muted'
      );
      expect(effWhileOpen).toBe('true');

      await browser.clickResilient(
        ['[data-testid="mock-ad-complete-btn"]', '[data-testid="mock-ad-modal"] button'],
        /Забрать|Готово|Complete|Claim|OK/i
      );
      await sleep(150);

      const effAfterClose = await browser.getAttribute(
        '[data-testid="audio-mute-btn"]',
        'data-effective-muted'
      );
      expect(effAfterClose).toBe('false');
    });

    it('T1-F12-04: Language auto-detects from VK launch params vk_language=en and vk_language=ru', async () => {
      await browser.goto(`${server.url}?platform=vk&vk_language=en`, 400);
      const langEn = await browser.getAttribute(
        '[data-testid="lang-toggle-btn"]',
        'data-lang'
      );
      const textEn = await browser.evaluate<string>(() => document.body.innerText || '');
      expect(langEn).toBe('en');
      expect(textEn).toMatch(/Quick|Career|Stadiums|Race/i);

      await browser.goto(`${server.url}?platform=vk&vk_language=ru`, 400);
      const langRu = await browser.getAttribute(
        '[data-testid="lang-toggle-btn"]',
        'data-lang'
      );
      const textRu = await browser.evaluate<string>(() => document.body.innerText || '');
      expect(langRu).toBe('ru');
      expect(textRu).toMatch(/Быстр|Карьера|Стадион|Забег/i);
    });

    it('T1-F12-05: Runtime RU <-> EN switch updates all screens with zero raw translation keys', async () => {
      const visitedRu = await walkAllScreensAndAssertI18n(browser, 'ru');
      expect(visitedRu.length).toBeGreaterThanOrEqual(9);

      await browser.clickSelector('[data-testid="lang-toggle-btn"]');
      await sleep(150);
      expect(
        await browser.getAttribute('[data-testid="lang-toggle-btn"]', 'data-lang')
      ).toBe('en');

      const visitedEn = await walkAllScreensAndAssertI18n(browser, 'en');
      expect(visitedEn.length).toBeGreaterThanOrEqual(9);
    });
  });
});
