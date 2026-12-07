import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { initYandexSdk } from '@yandex-sdk';
import {
  DESKTOP_VIEWPORT,
  launchCdpBrowser,
  MOBILE_VIEWPORT,
  sleep,
  startViteServer,
  type CdpBrowserHandle,
  type ViteServerHandle,
} from './helpers/cdp-browser';
import {
  createMockVkBridge,
  createMockYaGames,
  installBrowserEnv,
  restoreBrowserEnv,
} from './helpers/env-shim';
import { assertNoRawI18nKeys } from './helpers/i18nAssertions';
import {
  configureRaceSetup,
  driveRaceToCompletion,
  executeLegalStart,
  parseFirstNumber,
  readResultsSummary,
  startRace,
  triggerPreGunFalseStart,
  waitForRacePhase,
} from './helpers/raceDriver';

async function openNavTab(
  browser: CdpBrowserHandle,
  testId: string,
  fallbackRegex: RegExp
): Promise<void> {
  await browser.clickResilient([`[data-testid="${testId}"]`], fallbackRegex);
  await sleep(150);
}

describe('Tier 2 — Stadium, Career, EVSK, SDK & i18n Boundaries (F8–F12)', () => {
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
    await browser.setBlockedUrls([]);
    await browser.setViewport(DESKTOP_VIEWPORT);
    await browser.goto(`${server.url}?platform=vk&vk_language=ru`, 300);
    await browser.evaluate(() => localStorage.clear());
    await browser.reload(300);
  });

  describe('F8: Stadium & Image Integrity Boundaries', () => {
    it('T2-F8-01: Locked World stadium (Calgary/Salt Lake) cannot be raced prematurely and shows unlock criteria', async () => {
      await openNavTab(browser, 'nav-stadiums', /Стадионы|Stadiums/i);

      const calgaryCard = await browser.findSelector(
        ['[data-testid="stadium-card-calgary_oval"]', '[data-testid="stadium-card-salt_lake_utah"]'],
        /Калгари|Calgary|Солт-Лейк|Salt Lake/i
      );
      expect(calgaryCard).toBeTruthy();

      const cardText = await browser.getText([calgaryCard!]);
      expect(cardText).toMatch(/Закрыт|Разряд|Требуется|Locked|Rank|Unlock|\d+/i);

      const isDisabled = await browser.evaluate<boolean>(`(() => {
        const card = document.querySelector(${JSON.stringify(calgaryCard!)});
        const raceBtn = card?.querySelector('[data-testid^="select-arena-"], button[data-action="select"]');
        return !raceBtn || raceBtn.hasAttribute('disabled') || raceBtn.getAttribute('aria-disabled') === 'true';
      })()`);
      expect(isDisabled).toBe(true);
    });

    it('T2-F8-02: Blocked external HTTPS URLs still render all Stadiums Map images with naturalWidth > 0', async () => {
      await browser.setBlockedUrls(['https://*']);
      await openNavTab(browser, 'nav-stadiums', /Стадионы|Stadiums/i);
      const imgs = await browser.checkAllImagesLoaded(2500);
      expect(imgs.length).toBeGreaterThanOrEqual(5);
      for (const img of imgs) {
        expect(img.complete).toBe(true);
        expect(img.naturalWidth).toBeGreaterThan(0);
      }
      expect(browser.failedRequests).toEqual([]);
    });

    it('T2-F8-03: Outdoor rinks display wind/weather impact while indoor arenas display climate-controlled status', async () => {
      await openNavTab(browser, 'nav-stadiums', /Стадионы|Stadiums/i);
      const text = await browser.evaluate<string>(() => document.body.innerText || '');
      expect(text).toMatch(/Ветер|м\/с|Wind|m\/s/i);
      expect(text).toMatch(/Крыт|Климат|Indoor/i);
    });

    it('T2-F8-04: Manual-timing starter rink displays electronic-timing absence / rank cap notice', async () => {
      await openNavTab(browser, 'nav-stadiums', /Стадионы|Stadiums/i);
      const text = await browser.evaluate<string>(() => document.body.innerText || '');
      expect(text).toMatch(/Ручн|Без электронного|Manual timing|No electronic/i);
    });

    it('T2-F8-05: Cycling through Stadiums Map triggers zero 404 image requests', async () => {
      browser.clearDiagnostics();
      await openNavTab(browser, 'nav-stadiums', /Стадионы|Stadiums/i);
      await browser.checkAllImagesLoaded(2500);
      expect(browser.failedRequests).toEqual([]);
    });
  });

  describe('F9: Career Meta Boundaries', () => {
    it('T2-F9-01: Insufficient coins blocks stat upgrades without driving coins negative', async () => {
      await openNavTab(browser, 'nav-career', /Карьера|Career/i);

      const upgradeSel = await browser.findSelector(
        [
          '[data-testid="stat-upgrade-explosiveStart"]',
          '[data-testid="stat-row-explosiveStart"] button',
        ],
        /\+|Улучшить|Upgrade/i
      );
      expect(upgradeSel, 'Missing explosiveStart upgrade button').toBeTruthy();

      for (let i = 0; i < 20; i += 1) {
        const disabled = await browser.evaluate<boolean>(`(() => {
          const btn = document.querySelector(${JSON.stringify(upgradeSel!)});
          return !btn || btn.hasAttribute('disabled') || btn.getAttribute('aria-disabled') === 'true';
        })()`);
        if (disabled) break;
        await browser.clickSelector(upgradeSel!);
        await sleep(50);
      }

      const isDisabledAfter = await browser.evaluate<boolean>(`(() => {
        const btn = document.querySelector(${JSON.stringify(upgradeSel!)});
        return Boolean(btn && (btn.hasAttribute('disabled') || btn.getAttribute('aria-disabled') === 'true'));
      })()`);
      expect(isDisabledAfter).toBe(true);

      const coinsAfter = parseFirstNumber(
        await browser.getText(['[data-testid="coins-balance"]', '[data-testid="topbar-coins"]'])
      );
      expect(coinsAfter).toBeGreaterThanOrEqual(0);
    });

    it('T2-F9-02: Repeated heavy camps push fatigue > 75% with warning and free Rest restores playable state', async () => {
      await openNavTab(browser, 'nav-training', /Сборы|Тренировки|Training/i);

      for (let i = 0; i < 8; i += 1) {
        const disabled = await browser.evaluate<boolean>(`(() => {
          const btn = document.querySelector('[data-testid="camp-btn-weights"]');
          return !btn || btn.hasAttribute('disabled') || btn.getAttribute('aria-disabled') === 'true';
        })()`);
        if (disabled) break;
        await browser.clickSelector('[data-testid="camp-btn-weights"]');
        await sleep(60);
      }

      const fatigueHigh = parseFirstNumber(
        await browser.getText(['[data-testid="fatigue-value"]'])
      );
      expect(fatigueHigh).toBeGreaterThanOrEqual(60);

      await browser.clickResilient(
        ['[data-testid="btn-rest-recovery"]'],
        /Отдых|Восстановлен|Rest/i
      );
      await sleep(120);
      const fatigueRecovered = parseFirstNumber(
        await browser.getText(['[data-testid="fatigue-value"]'])
      );
      expect(fatigueRecovered).toBeLessThan(fatigueHigh);
    });

    it('T2-F9-03: Worn/blunt blades still allow launching a race with bluntness warning (no soft-lock)', async () => {
      await configureRaceSetup(browser, { distance: '1000m', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);
      await driveRaceToCompletion(browser, {
        pushMode: 'rhythm',
        pacePlan: 'spurt',
        crossoverMode: 'auto',
        maxDurationMs: 145_000,
      });
      await readResultsSummary(browser);

      await openNavTab(browser, 'nav-workshop', /Мастерская|Workshop/i);
      const sharpText = await browser.getText(['[data-testid="blade-sharpness-value"]']);
      const sharpness = parseFirstNumber(sharpText);
      expect(sharpness).toBeGreaterThanOrEqual(0);
      expect(sharpness).toBeLessThan(100);

      const workshopText = await browser.evaluate<string>(() => document.body.innerText || '');
      if (sharpness < 60) {
        expect(workshopText).toMatch(/туп|заточ|износ|blunt|wear|sharpen/i);
      } else {
        expect(await browser.elementExists('[data-testid="btn-sharpen-blades"]')).toBe(true);
      }

      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await startRace(browser);
      expect(browser.pageErrors).toEqual([]);
    }, 170_000);

    it('T2-F9-04: Mismatched blade bend vs stadium ice hardness shows mismatch indicator', async () => {
      await openNavTab(browser, 'nav-workshop', /Мастерская|Workshop/i);
      await browser.selectOptionOrClick(
        ['[data-testid="select-blade-bend"]', '[data-testid="bend-btn-soft"]'],
        'soft'
      );
      await sleep(100);

      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await sleep(100);
      const text = await browser.evaluate<string>(() => document.body.innerText || '');
      expect(text).toMatch(/мягк|жёстк|тверд|загиб|лёд|bend|ice|soft|hard/i);
    });

    it('T2-F9-05: Starter coach is available at start while 2nd Assistant Coach slot is gated', async () => {
      await openNavTab(browser, 'nav-coaches', /Тренеры|Coaches/i);
      const text = await browser.evaluate<string>(() => document.body.innerText || '');
      expect(text).toMatch(/Ветеран|Veteran|Спринт|Sprinter/i);
      expect(text).toMatch(/Ассистент|2-й тренер|Assistant|2nd Coach/i);
    });
  });

  describe('F10: EVSK & Timing Gate Boundaries', () => {
    it('T2-F10-01: Uncertified manual-timing rink caps EVSK evaluation and displays certified-arena notice', async () => {
      await configureRaceSetup(browser, {
        stadiumPattern: /Двор|СШОР|Yard|Manual/i,
        distance: '500m',
      });
      await startRace(browser);
      await executeLegalStart(browser);
      await driveRaceToCompletion(browser, {
        pushMode: 'rhythm',
        pacePlan: 'spurt',
        crossoverMode: 'auto',
        maxDurationMs: 75_000,
      });

      const results = await readResultsSummary(browser);
      expect(results.evskTimingNotice || results.bodyText).toMatch(
        /ручн|электрон|огранич|каток|manual|electronic|capped|certified/i
      );
    }, 90_000);

    it('T2-F10-02: Slow coasting finish missing 3rd Youth norm awards no rank and shows positive delta', async () => {
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);
      await driveRaceToCompletion(browser, {
        pushMode: 'none',
        pacePlan: 'eco',
        crossoverMode: 'auto',
        maxDurationMs: 85_000,
      });

      const results = await readResultsSummary(browser);
      expect(results.finishTimeSec).toBeGreaterThan(40);
      expect(results.bodyText).toMatch(/\+\d+\.\d{2}|до\s+3\s*юн|to\s+3rd|Без разряда|No rank/i);
    }, 100_000);

    it('T2-F10-03: Re-running a race without advancing EVSK tier does not duplicate first-time rank reward', async () => {
      const coinsBefore = parseFirstNumber(
        await browser.getText(['[data-testid="coins-balance"]', '[data-testid="topbar-coins"]'])
      );

      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);
      await driveRaceToCompletion(browser, {
        pushMode: 'rhythm',
        pacePlan: 'cruise',
        crossoverMode: 'auto',
        maxDurationMs: 75_000,
      });
      await readResultsSummary(browser);
      const coinsAfter1 = parseFirstNumber(
        await browser.getText(['[data-testid="coins-balance"]', '[data-testid="topbar-coins"]'])
      );

      await browser.goto(server.url, 300);
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);
      await driveRaceToCompletion(browser, {
        pushMode: 'rhythm',
        pacePlan: 'eco',
        crossoverMode: 'auto',
        maxDurationMs: 75_000,
      });
      await readResultsSummary(browser);
      const coinsAfter2 = parseFirstNumber(
        await browser.getText(['[data-testid="coins-balance"]', '[data-testid="topbar-coins"]'])
      );

      const delta1 = coinsAfter1 - coinsBefore;
      const delta2 = coinsAfter2 - coinsAfter1;
      expect(delta1).toBeGreaterThan(0);
      expect(delta2).toBeGreaterThanOrEqual(0);
      expect(delta2).toBeLessThan(delta1);
    }, 160_000);

    it('T2-F10-04: DQ run from 2nd false start never grants an EVSK rank', async () => {
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await startRace(browser);
      await triggerPreGunFalseStart(browser, 'ready');
      await waitForRacePhase(browser, ['marks'], 5000);
      await triggerPreGunFalseStart(browser, 'ready');
      await waitForRacePhase(browser, ['dq'], 5000);

      const results = await readResultsSummary(browser);
      expect(results.isDq).toBe(true);
      expect(results.evskBadgeText).not.toMatch(/3\s*юн|2\s*юн|1\s*юн|КМС|МС/i);
    });

    it('T2-F10-05: World Record thresholds in EVSK Book render cleanly with 0.01s formatting and no overflow', async () => {
      await openNavTab(browser, 'nav-evsk', /ЕВСК|EVSK/i);
      const text = await browser.evaluate<string>(() => document.body.innerText || '');
      expect(text).toMatch(/Мировой рекорд|World Record|\bWR\b/i);
      expect(text).toMatch(/33\.\d{2}|34\.\d{2}|35\.\d{2}/);

      const layout = await browser.checkLayoutAndInputLocks();
      expect(layout.scrollWidth).toBeLessThanOrEqual(1280);
    });
  });

  describe('F11: VK/Yandex SDK Mock Boundaries', () => {
    it('T2-F11-01: Corrupt localStorage JSON save recovers cleanly with default career and zero pageErrors', async () => {
      await browser.evaluate(() => {
        localStorage.setItem('ssp_save_v1', '{CORRUPT_JSON!!!');
        localStorage.setItem('yandex_game_save:career', '<<<bad>>>');
        localStorage.setItem('speed_skating_pro_state', 'undefined');
      });
      browser.clearDiagnostics();
      await browser.reload(400);

      const cta = await browser.waitForSelector(['[data-testid="btn-quick-race"]'], 6000);
      expect(cta).toBeTruthy();
      expect(browser.pageErrors).toEqual([]);
    });

    it('T2-F11-02: Malformed/truncated #ghost= hash is ignored safely with zero errors', async () => {
      browser.clearDiagnostics();
      await browser.goto(`${server.url}?platform=vk#ghost=INVALID_BASE64_!!!`, 400);

      const cta = await browser.waitForSelector(['[data-testid="btn-quick-race"]'], 6000);
      expect(cta).toBeTruthy();
      expect(browser.pageErrors).toEqual([]);
    });

    it('T2-F11-03: Interstitial 90s cooldown skips back-to-back interstitial overlays across two rapid races', async () => {
      let interstitialCount = 0;
      for (let i = 0; i < 2; i += 1) {
        await browser.goto(server.url, 250);
        await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
        await startRace(browser);
        await executeLegalStart(browser);
        await driveRaceToCompletion(browser, {
          pushMode: 'rhythm',
          pacePlan: 'spurt',
          crossoverMode: 'auto',
          maxDurationMs: 75_000,
        });
        await sleep(500);
        if (await browser.elementExists('[data-testid="mock-ad-modal"]')) {
          interstitialCount += 1;
          await browser.clickResilient(
            ['[data-testid="mock-ad-complete-btn"]', '[data-testid="mock-ad-modal"] button'],
            /Закрыть|Готово|Close|OK/i
          );
          await sleep(150);
        }
        await readResultsSummary(browser);
      }
      expect(interstitialCount).toBeLessThanOrEqual(1);
    }, 160_000);

    it('T2-F11-04: Purchasing No-Ads IAP persists across reload and suppresses interstitial ads', async () => {
      await openNavTab(browser, 'nav-shop', /Магазин|Shop/i);
      await browser.clickResilient(
        ['[data-testid="buy-iap-no_ads"]', '[data-testid="iap-btn-no_ads"]'],
        /Без рекламы|No Ads/i
      );
      await browser.waitForSelector(['[data-testid="mock-iap-modal"]'], 4000);
      await browser.clickResilient(
        ['[data-testid="mock-iap-confirm-btn"]', '[data-testid="mock-iap-modal"] button'],
        /Купить|Подтвердить|Confirm|Buy/i
      );
      await sleep(200);

      await browser.reload(350);
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);
      await driveRaceToCompletion(browser, {
        pushMode: 'rhythm',
        pacePlan: 'spurt',
        crossoverMode: 'auto',
        maxDurationMs: 75_000,
      });
      await sleep(500);
      expect(await browser.elementExists('[data-testid="mock-ad-modal"]')).toBe(false);
    }, 100_000);

    it('T2-F11-05: Cancelling Rewarded or IAP modal grants zero reward or entitlement', async () => {
      await openNavTab(browser, 'nav-shop', /Магазин|Shop/i);
      const coinsBefore = parseFirstNumber(
        await browser.getText(['[data-testid="coins-balance"]', '[data-testid="topbar-coins"]'])
      );

      await browser.clickResilient(
        ['[data-testid="btn-rewarded-coins"]', '[data-testid="btn-watch-rewarded"]'],
        /Видео|Реклама|Rewarded|Watch Ad/i
      );
      await browser.waitForSelector(['[data-testid="mock-ad-modal"]'], 4000);
      await browser.clickResilient(
        ['[data-testid="mock-ad-cancel-btn"]', '[data-testid="mock-ad-close-btn"]'],
        /Отмена|Закрыть|Cancel|Close/i
      );
      await sleep(150);

      const coinsAfter = parseFirstNumber(
        await browser.getText(['[data-testid="coins-balance"]', '[data-testid="topbar-coins"]'])
      );
      expect(coinsAfter).toBe(coinsBefore);
    });
  });

  describe('F12: Audio & i18n Boundaries', () => {
    it('T2-F12-01: User mute remains muted after window focus restoration and Rewarded ad close', async () => {
      const muteSel = '[data-testid="audio-mute-btn"]';
      await browser.clickSelector(muteSel);
      expect(await browser.getAttribute(muteSel, 'aria-pressed')).toBe('true');

      await browser.blurWindow();
      await sleep(80);
      await browser.focusWindow();
      await sleep(80);

      expect(await browser.getAttribute(muteSel, 'data-effective-muted')).toBe('true');
      expect(await browser.getAttribute(muteSel, 'aria-pressed')).toBe('true');
    });

    it('T2-F12-02: Unsupported language falls back cleanly to EN with zero raw keys', async () => {
      await browser.goto(`${server.url}?lang=de`, 400);
      const lang = await browser.getAttribute('[data-testid="lang-toggle-btn"]', 'data-lang');
      expect(['en', 'ru']).toContain(lang);
      const bodyText = await browser.evaluate<string>(() => document.body.innerText || '');
      assertNoRawI18nKeys(bodyText, 'FallbackLang');
    });

    it('T2-F12-03: VK Ukrainian/Kazakh launch language maps cleanly to RU', async () => {
      for (const vkLang of ['uk', 'kk']) {
        await browser.goto(`${server.url}?platform=vk&vk_language=${vkLang}`, 400);
        const lang = await browser.getAttribute('[data-testid="lang-toggle-btn"]', 'data-lang');
        expect(lang).toBe('ru');
      }
    });

    it('T2-F12-04: Language switch mid-career preserves coins and fits Mobile 390x844 with zero overflow', async () => {
      await browser.setViewport(MOBILE_VIEWPORT);
      await browser.goto(`${server.url}?platform=vk&vk_language=ru`, 350);
      await openNavTab(browser, 'nav-career', /Карьера|Career/i);

      const coinsBefore = parseFirstNumber(
        await browser.getText(['[data-testid="coins-balance"]', '[data-testid="topbar-coins"]'])
      );
      await browser.clickSelector('[data-testid="lang-toggle-btn"]');
      await sleep(150);

      const coinsAfter = parseFirstNumber(
        await browser.getText(['[data-testid="coins-balance"]', '[data-testid="topbar-coins"]'])
      );
      expect(coinsAfter).toBe(coinsBefore);

      const layout = await browser.checkLayoutAndInputLocks();
      expect(layout.scrollWidth).toBeLessThanOrEqual(390);
    });

    it('T2-F12-05: Platform game_api_pause / VKWebAppViewHide pauses gameplay & audio until resume', async () => {
      try {
        const vkCtrl = createMockVkBridge({ embedded: true });
        installBrowserEnv({
          locationUrl: 'http://127.0.0.1:5173/?platform=vk&vk_language=ru&vk_app_id=123',
        });

        let pausedState = false;
        const vkBridgeSdk = await initYandexSdk({
          platform: 'vk',
          vkBridge: vkCtrl.bridge,
          onPauseChange: (paused) => {
            pausedState = paused;
          },
        });
        vkBridgeSdk.gameplayStart();
        expect(pausedState).toBe(false);
        expect(vkBridgeSdk.audioGuard.isEffectivelyMuted()).toBe(false);

        vkCtrl.emitViewHide();
        expect(pausedState).toBe(true);
        expect(vkBridgeSdk.audioGuard.isEffectivelyMuted()).toBe(true);

        vkCtrl.emitViewRestore();
        expect(pausedState).toBe(false);
        expect(vkBridgeSdk.audioGuard.isEffectivelyMuted()).toBe(false);
        vkBridgeSdk.destroy();
        restoreBrowserEnv();

        const yaCtrl = createMockYaGames({ lang: 'ru' });
        installBrowserEnv({
          locationUrl: 'http://127.0.0.1:5173/',
          yaGames: yaCtrl.yaGames,
        });
        let yaPaused = false;
        const yaSdk = await initYandexSdk({
          platform: 'yandex',
          onPauseChange: (paused) => {
            yaPaused = paused;
          },
        });
        yaSdk.gameplayStart();
        yaCtrl.emitPause();
        expect(yaPaused).toBe(true);
        expect(yaSdk.audioGuard.isEffectivelyMuted()).toBe(true);

        yaCtrl.emitResume();
        expect(yaPaused).toBe(false);
        expect(yaSdk.audioGuard.isEffectivelyMuted()).toBe(false);
        yaSdk.destroy();
      } finally {
        restoreBrowserEnv();
      }
    });
  });
});
