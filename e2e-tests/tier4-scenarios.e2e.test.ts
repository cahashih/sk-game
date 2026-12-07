import { describe, expect, it } from 'vitest';
import {
  assertDirectoryMatchesZip,
  assertProductionReactBundle,
  assertVkCompliance,
  assertYandexCompliance,
  DIST_VK_DIR,
  DIST_YANDEX_DIR,
  ensureBuildsExist,
  findReleaseZip,
  inspectBuildDirectory,
  inspectZipArchive,
  runNpmCmd,
} from './helpers/bundle-inspector';
import {
  DESKTOP_VIEWPORT,
  launchCdpBrowser,
  MOBILE_VIEWPORT,
  sleep,
  startViteServer,
} from './helpers/cdp-browser';
import {
  auditStadiumManifestConfig,
  walkAllScreensAndAssertI18n,
} from './helpers/i18nAssertions';
import {
  configureRaceSetup,
  driveRaceToCompletion,
  executeLegalStart,
  parseFirstNumber,
  readRaceSnapshot,
  readResultsSummary,
  startRace,
} from './helpers/raceDriver';

describe('Tier 4 — Real-World Application Scenarios (T4-01..T4-08)', () => {
  it('T4-01: Live Desktop Race on non-standard 333 m oval completes 500m with 0.01s splits and EVSK evaluation', async () => {
    await ensureBuildsExist('yandex');
    const server = await startViteServer('preview');
    const browser = await launchCdpBrowser({ viewport: DESKTOP_VIEWPORT });
    try {
      await browser.goto(server.url, 400);
      await configureRaceSetup(browser, {
        distance: '500m',
        trackLengthPreset: 333,
      });
      await startRace(browser);

      const startSnap = await readRaceSnapshot(browser);
      expect(startSnap.trackLengthText).toMatch(/333/);
      expect(startSnap.lapCounterText).toMatch(/1\.50|1,50|1\.5/);

      await executeLegalStart(browser);
      const tel = await driveRaceToCompletion(browser, {
        pushMode: 'rhythm',
        pacePlan: 'spurt',
        crossoverMode: 'auto',
        maxDurationMs: 85_000,
      });

      expect(tel.swapsExecuted).toBeGreaterThanOrEqual(1);
      const results = await readResultsSummary(browser);
      expect(results.isDq).toBe(false);
      expect(results.finishTimeText).toMatch(/\d+\.\d{2}/);
      expect(results.splits.some((s) => /\d+\.\d{2}/.test(s))).toBe(true);
      expect(results.evskBadgeText.length).toBeGreaterThan(0);

      expect(browser.consoleErrors).toEqual([]);
      expect(browser.pageErrors).toEqual([]);
      expect(browser.failedRequests).toEqual([]);
    } finally {
      await browser.close();
      await server.close();
    }
  }, 120_000);

  it('T4-02: Live Desktop Race on non-standard 500 m oval completes 1.00 lap race with rhythm & pace toggles', async () => {
    const server = await startViteServer('auto');
    const browser = await launchCdpBrowser({ viewport: DESKTOP_VIEWPORT });
    try {
      await browser.goto(server.url, 400);
      await configureRaceSetup(browser, {
        distance: '500m',
        trackLengthPreset: 500,
      });
      await startRace(browser);

      const startSnap = await readRaceSnapshot(browser);
      expect(startSnap.trackLengthText).toMatch(/500/);
      expect(startSnap.lapCounterText).toMatch(/1\.00|1,00|1\s*\/\s*1/);

      await executeLegalStart(browser);
      await driveRaceToCompletion(browser, {
        pushMode: 'rhythm',
        pacePlan: (_snap, elapsed) => (elapsed < 10_000 ? 'cruise' : 'spurt'),
        crossoverMode: 'auto',
        maxDurationMs: 85_000,
      });

      const results = await readResultsSummary(browser);
      expect(results.isDq).toBe(false);
      expect(results.finishTimeText).toMatch(/\d+\.\d{2}/);
      expect(browser.consoleErrors).toEqual([]);
      expect(browser.pageErrors).toEqual([]);
    } finally {
      await browser.close();
      await server.close();
    }
  }, 120_000);

  it('T4-03: Live Desktop Race on classic 400 m oval (1000m) exercises 1st-straight omission, slipstream & lactate', async () => {
    const server = await startViteServer('auto');
    const browser = await launchCdpBrowser({ viewport: DESKTOP_VIEWPORT });
    try {
      await browser.goto(server.url, 400);
      await configureRaceSetup(browser, {
        distance: '1000m',
        trackLengthPreset: 400,
      });
      await startRace(browser);
      await executeLegalStart(browser);

      const tel = await driveRaceToCompletion(browser, {
        pushMode: 'rhythm',
        pacePlan: (snap) =>
          snap.lactatePct > 85 ? 'eco' : snap.slipstreamActive ? 'cruise' : 'spurt',
        crossoverMode: 'auto',
        maxDurationMs: 145_000,
      });

      expect(tel.swapsExecuted).toBeGreaterThanOrEqual(1);
      expect(tel.sawCrossoverOmitted).toBe(true);
      expect(tel.sawCrossoverActive).toBe(true);

      const results = await readResultsSummary(browser);
      expect(results.isDq).toBe(false);
      expect(results.finishTimeText).toMatch(/\d+\.\d{2}/);
      expect(results.splits.length).toBeGreaterThanOrEqual(2);
      expect(browser.consoleErrors).toEqual([]);
      expect(browser.pageErrors).toEqual([]);
    } finally {
      await browser.close();
      await server.close();
    }
  }, 170_000);

  it('T4-04: Live Mobile 9:16 (390x844) VK Portrait + Friend Ghost duel completes in <= 10s TTF with zero overflow', async () => {
    await ensureBuildsExist('vk');
    const server = await startViteServer('preview-vk');
    const browser = await launchCdpBrowser({ viewport: MOBILE_VIEWPORT });
    try {
      // First record a genuine ghost run so the #ghost= payload is 100% authentic.
      await browser.goto(`${server.url}?platform=vk&vk_platform=mobile_iphone`, 350);
      await configureRaceSetup(browser, {
        distance: '500m',
        trackLengthPreset: 400,
        useTouch: true,
      });
      await startRace(browser, true);
      await executeLegalStart(browser, true);
      await driveRaceToCompletion(browser, {
        useTouch: true,
        pushMode: 'rhythm',
        pacePlan: 'spurt',
        crossoverMode: 'auto',
        maxDurationMs: 75_000,
      });
      await readResultsSummary(browser);
      await browser.clickResilient(['[data-testid="btn-share-ghost"]'], /Призрак|Ghost/i, true);
      await sleep(120);
      const rawGhost = await browser.evaluate<string>(
        () =>
          (document.querySelector('[data-testid="mock-share-modal"]')?.textContent || '') +
          ' ' +
          window.location.hash
      );
      const encodedGhost = rawGhost.match(/#?ghost=([A-Za-z0-9_=-]+)/)?.[1] ?? '';
      expect(encodedGhost.length).toBeGreaterThan(5);
      await browser.clickResilient(['[data-testid="mock-share-close-btn"]'], /Закрыть|Close/i, true);
      await sleep(80);
      expect(browser.consoleErrors).toEqual([]);
      expect(browser.pageErrors).toEqual([]);
      await browser.close();

      // Now cold-load VK mobile portrait with friend ghost and measure Time-to-Fun <= 10s.
      const ghostBrowser = await launchCdpBrowser({ viewport: MOBILE_VIEWPORT });
      try {
        const ttfMs = await ghostBrowser.measureTimeToFun(
          `${server.url}?platform=vk&vk_platform=mobile_iphone#ghost=${encodedGhost}`,
          ['[data-testid="btn-quick-race"]'],
          10_000
        );
        expect(ttfMs).toBeLessThanOrEqual(10_000);

        await configureRaceSetup(ghostBrowser, {
          distance: '500m',
          trackLengthPreset: 400,
          useTouch: true,
        });
        await startRace(ghostBrowser, true);
        await executeLegalStart(ghostBrowser, true);

        const tel = await driveRaceToCompletion(ghostBrowser, {
          useTouch: true,
          pushMode: 'rhythm',
          pacePlan: 'cruise',
          crossoverMode: 'auto',
          maxDurationMs: 75_000,
        });
        expect(tel.sawGhostDeltaBadge).toBe(true);

        const results = await readResultsSummary(ghostBrowser);
        expect(results.isDq).toBe(false);

        const locks = await ghostBrowser.checkLayoutAndInputLocks();
        expect(locks.scrollWidth).toBeLessThanOrEqual(390);
        expect(locks.scrollY).toBe(0);
        expect(locks.userSelect).toBe('none');

        const ctx = await ghostBrowser.dispatchContextMenu('[data-testid="app-root"]');
        expect(ctx.defaultPrevented).toBe(true);
        expect(ghostBrowser.consoleErrors).toEqual([]);
        expect(ghostBrowser.pageErrors).toEqual([]);
      } finally {
        await ghostBrowser.close();
      }
    } finally {
      await browser.close();
      await server.close();
    }
  }, 150_000);

  it('T4-05: Full multi-day career meta progression loop persists across reload', async () => {
    const server = await startViteServer('auto');
    const browser = await launchCdpBrowser({ viewport: DESKTOP_VIEWPORT });
    try {
      await browser.goto(`${server.url}?platform=vk&vk_language=ru`, 350);
      await browser.evaluate(() => localStorage.clear());
      await browser.reload(350);

      // 1. Training camps + Rest
      await browser.clickResilient(['[data-testid="nav-training"]'], /Сборы|Training/i);
      await sleep(120);
      await browser.clickResilient(['[data-testid="camp-btn-ice"]']);
      await browser.clickResilient(['[data-testid="camp-btn-bike"]']);
      await browser.clickResilient(['[data-testid="btn-rest-recovery"]']);
      await sleep(120);

      // 2. Workshop blade sharpen + bend tuning
      await browser.clickResilient(['[data-testid="nav-workshop"]'], /Мастерская|Workshop/i);
      await sleep(120);
      await browser.selectOptionOrClick(
        ['[data-testid="select-blade-bend"]', '[data-testid="bend-btn-medium"]'],
        'medium'
      );
      await browser.clickResilient(['[data-testid="btn-sharpen-blades"]']);
      await sleep(100);

      // 3. Hire Coach
      await browser.clickResilient(['[data-testid="nav-coaches"]'], /Тренеры|Coaches/i);
      await sleep(120);
      await browser.clickResilient(
        [
          '[data-testid="hire-coach-sprinter_tech"]',
          '[data-testid="coach-card-sprinter_tech"] button',
          '[data-testid="hire-coach-veteran_mentor"]',
          '[data-testid="coach-card-veteran_mentor"] button',
        ],
        /Нанять|Выбрать|Hire|Select/i
      );
      await sleep(100);

      // 4. Upgrade stat in Career Hub
      await browser.clickResilient(['[data-testid="nav-career"]'], /Карьера|Career/i);
      await sleep(120);
      await browser.clickResilient([
        '[data-testid="stat-upgrade-pushPower"]',
        '[data-testid="stat-row-pushPower"] button',
      ]);
      await sleep(150);

      // 5. Win a 500m race and open Share Rank Card modal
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

      await browser.clickResilient(['[data-testid="btn-share-rank-card"]'], /Поделиться|Share/i);
      await browser.waitForSelector(['[data-testid="mock-share-modal"]'], 4000);
      const coinsSaved = parseFirstNumber(
        await browser.getText(['[data-testid="coins-balance"]', '[data-testid="topbar-coins"]'])
      );

      // 6. Reload and confirm entire career state persists
      await browser.reload(400);
      const coinsReloaded = parseFirstNumber(
        await browser.getText(['[data-testid="coins-balance"]', '[data-testid="topbar-coins"]'])
      );
      expect(coinsReloaded).toBe(coinsSaved);
      expect(browser.consoleErrors).toEqual([]);
      expect(browser.pageErrors).toEqual([]);
    } finally {
      await browser.close();
      await server.close();
    }
  }, 120_000);

  it('T4-06: All real Russian & World stadiums visual & license-manifest audit passes online and offline', async () => {
    const manifestReport = await auditStadiumManifestConfig();
    expect(manifestReport.stadiumCount).toBeGreaterThanOrEqual(8);
    expect(manifestReport.errors).toEqual([]);

    const server = await startViteServer('auto');
    const browser = await launchCdpBrowser({ viewport: DESKTOP_VIEWPORT });
    try {
      await browser.goto(server.url, 350);
      await browser.clickResilient(['[data-testid="nav-stadiums"]'], /Стадионы|Stadiums/i);
      const onlineImgs = await browser.checkAllImagesLoaded(3000);
      expect(onlineImgs.length).toBeGreaterThanOrEqual(5);
      for (const img of onlineImgs) {
        expect(img.complete).toBe(true);
        expect(img.naturalWidth).toBeGreaterThan(0);
      }

      await browser.setBlockedUrls(['https://*']);
      await browser.reload(400);
      await browser.clickResilient(['[data-testid="nav-stadiums"]'], /Стадионы|Stadiums/i);
      const offlineImgs = await browser.checkAllImagesLoaded(2500);
      expect(offlineImgs.length).toBeGreaterThanOrEqual(5);
      for (const img of offlineImgs) {
        expect(img.complete).toBe(true);
        expect(img.naturalWidth).toBeGreaterThan(0);
      }
      expect(browser.failedRequests).toEqual([]);
      expect(browser.pageErrors).toEqual([]);
    } finally {
      await browser.close();
      await server.close();
    }
  }, 120_000);

  it('T4-07: VK monetization, leaderboards, No-Ads IAP and AudioFocusGuard lifecycle work end-to-end', async () => {
    const server = await startViteServer('auto');
    const browser = await launchCdpBrowser({ viewport: DESKTOP_VIEWPORT });
    try {
      await browser.goto(`${server.url}?platform=vk&vk_language=ru`, 350);
      await browser.evaluate(() => localStorage.clear());
      await browser.reload(350);

      // 1. Check Leaderboards
      await browser.clickResilient(['[data-testid="nav-leaderboards"]'], /Лидерборды|Leaderboards/i);
      await sleep(120);
      const lbText = await browser.evaluate<string>(() => document.body.innerText || '');
      expect(lbText).toMatch(/\d+\.\d{2}/);

      // 2. Shop: Rewarded ad mutes audio + grants coins; No-Ads IAP succeeds
      await browser.clickResilient(['[data-testid="nav-shop"]'], /Магазин|Shop/i);
      await sleep(120);
      await browser.clickResilient(
        ['[data-testid="btn-rewarded-coins"]', '[data-testid="btn-watch-rewarded"]'],
        /Видео|Реклама|Rewarded|Watch Ad/i
      );
      await browser.waitForSelector(['[data-testid="mock-ad-modal"]'], 4000);
      expect(
        await browser.getAttribute('[data-testid="audio-mute-btn"]', 'data-effective-muted')
      ).toBe('true');
      await browser.clickResilient(
        ['[data-testid="mock-ad-complete-btn"]', '[data-testid="mock-ad-modal"] button'],
        /Забрать|Готово|Complete|OK/i
      );
      await sleep(150);

      await browser.clickResilient(
        ['[data-testid="buy-iap-no_ads"]', '[data-testid="iap-btn-no_ads"]'],
        /Без рекламы|No Ads/i
      );
      await browser.waitForSelector(['[data-testid="mock-iap-modal"]'], 4000);
      await browser.clickResilient(
        ['[data-testid="mock-iap-confirm-btn"]', '[data-testid="mock-iap-modal"] button'],
        /Купить|Подтвердить|Confirm|Buy/i
      );
      await sleep(150);

      // 3. AudioFocusGuard blur/visibility + UI Mute button
      await browser.setVisibilityHidden(true);
      await browser.blurWindow();
      await sleep(100);
      expect(
        await browser.getAttribute('[data-testid="audio-mute-btn"]', 'data-effective-muted')
      ).toBe('true');
      await browser.setVisibilityHidden(false);
      await browser.focusWindow();
      await sleep(100);
      expect(
        await browser.getAttribute('[data-testid="audio-mute-btn"]', 'data-effective-muted')
      ).toBe('false');

      await browser.clickSelector('[data-testid="audio-mute-btn"]');
      expect(
        await browser.getAttribute('[data-testid="audio-mute-btn"]', 'aria-pressed')
      ).toBe('true');

      expect(browser.consoleErrors).toEqual([]);
      expect(browser.pageErrors).toEqual([]);
    } finally {
      await browser.close();
      await server.close();
    }
  }, 120_000);

  it('T4-08: Bilingual RU <-> EN full-app audit & dual-target moderation build gate (dist/ & dist-vk/)', async () => {
    const tc = await runNpmCmd(['run', 'typecheck']);
    expect(tc.exitCode, tc.stderr || tc.stdout).toBe(0);

    const buildYandex = await runNpmCmd(['run', 'build:yandex']);
    expect(buildYandex.exitCode, buildYandex.stderr || buildYandex.stdout).toBe(0);

    const buildVk = await runNpmCmd(['run', 'build:vk']);
    expect(buildVk.exitCode, buildVk.stderr || buildVk.stdout).toBe(0);

    const yandexReport = inspectBuildDirectory(DIST_YANDEX_DIR);
    const vkReport = inspectBuildDirectory(DIST_VK_DIR);
    const yandexZip = inspectZipArchive(findReleaseZip('yandex'));
    const vkZip = inspectZipArchive(findReleaseZip('vk'));

    expect(assertYandexCompliance(yandexReport)).toEqual([]);
    expect(assertYandexCompliance(yandexZip)).toEqual([]);
    expect(assertVkCompliance(vkReport)).toEqual([]);
    expect(assertVkCompliance(vkZip)).toEqual([]);

    expect(assertProductionReactBundle(yandexReport)).toEqual([]);
    expect(assertProductionReactBundle(vkReport)).toEqual([]);
    expect(assertProductionReactBundle(yandexZip)).toEqual([]);
    expect(assertProductionReactBundle(vkZip)).toEqual([]);

    expect(assertDirectoryMatchesZip(yandexReport, yandexZip)).toEqual([]);
    expect(assertDirectoryMatchesZip(vkReport, vkZip)).toEqual([]);

    const server = await startViteServer('preview-vk');
    const browser = await launchCdpBrowser({ viewport: DESKTOP_VIEWPORT });
    try {
      await browser.goto(`${server.url}?platform=vk&vk_language=ru`, 400);
      const ruVisited = await walkAllScreensAndAssertI18n(browser, 'ru');
      expect(ruVisited.length).toBeGreaterThanOrEqual(9);

      await browser.clickSelector('[data-testid="lang-toggle-btn"]');
      await sleep(150);
      expect(
        await browser.getAttribute('[data-testid="lang-toggle-btn"]', 'data-lang')
      ).toBe('en');

      const enVisited = await walkAllScreensAndAssertI18n(browser, 'en');
      expect(enVisited.length).toBeGreaterThanOrEqual(9);
      expect(browser.consoleErrors).toEqual([]);
      expect(browser.pageErrors).toEqual([]);
      expect(browser.failedRequests).toEqual([]);
    } finally {
      await browser.close();
      await server.close();
    }
  }, 180_000);
});
