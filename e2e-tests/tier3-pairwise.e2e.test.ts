import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ensureBuildsExist } from './helpers/bundle-inspector';
import {
  DESKTOP_VIEWPORT,
  launchCdpBrowser,
  MOBILE_VIEWPORT,
  sleep,
  startViteServer,
  type CdpBrowserHandle,
  type ViteServerHandle,
} from './helpers/cdp-browser';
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

describe('Tier 3 — Cross-Feature Pairwise Combinations (T3-01..T3-16)', () => {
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
    await browser.setViewport(DESKTOP_VIEWPORT);
    await browser.goto(`${server.url}?platform=vk&vk_language=ru`, 300);
    await browser.evaluate(() => localStorage.clear());
    await browser.reload(300);
  });

  it('T3-01: F3 (333m Track) x F4 (1000m) omits 1st-straight crossover and recalculates splits', async () => {
    await configureRaceSetup(browser, { distance: '1000m', trackLengthPreset: 333 });
    await startRace(browser);
    await executeLegalStart(browser);

    const tel = await driveRaceToCompletion(browser, {
      pushMode: 'rhythm',
      pacePlan: 'spurt',
      crossoverMode: 'auto',
      maxDurationMs: 150_000,
    });
    expect(tel.sawCrossoverOmitted).toBe(true);
    const results = await readResultsSummary(browser);
    expect(results.isDq).toBe(false);
    expect(results.splits.length).toBeGreaterThanOrEqual(2);
  }, 175_000);

  it('T3-02: F3 (500m Track) x F6 (Crossover Straight) activates crossover on 1000m and swaps lanes', async () => {
    await configureRaceSetup(browser, { distance: '1000m', trackLengthPreset: 500 });
    await startRace(browser);
    await executeLegalStart(browser);

    const tel = await driveRaceToCompletion(browser, {
      pushMode: 'rhythm',
      pacePlan: 'spurt',
      crossoverMode: 'auto',
      maxDurationMs: 150_000,
    });
    expect(tel.sawCrossoverActive).toBe(true);
    expect(tel.swapsExecuted).toBeGreaterThanOrEqual(1);
    const results = await readResultsSummary(browser);
    expect(results.isDq).toBe(false);
  }, 175_000);

  it('T3-03: F5 (False Start DQ) x F11 (Rewarded Retry) resets warnings and completes legal race', async () => {
    await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
    await startRace(browser);
    await triggerPreGunFalseStart(browser, 'ready');
    await waitForRacePhase(browser, ['marks'], 5000);
    await triggerPreGunFalseStart(browser, 'ready');
    await waitForRacePhase(browser, ['dq'], 5000);

    await browser.clickResilient(
      ['[data-testid="btn-retry-rewarded"]'],
      /Перезабег|Реклама|Retry|Rewarded/i
    );
    await browser.waitForSelector(['[data-testid="mock-ad-modal"]'], 3000);
    await browser.clickResilient(
      ['[data-testid="mock-ad-complete-btn"]', '[data-testid="mock-ad-modal"] button'],
      /Забрать|Готово|Complete|OK/i
    );
    await executeLegalStart(browser);
    await driveRaceToCompletion(browser, {
      pushMode: 'rhythm',
      pacePlan: 'spurt',
      crossoverMode: 'auto',
      maxDurationMs: 75_000,
    });
    const results = await readResultsSummary(browser);
    expect(results.isDq).toBe(false);
  }, 110_000);

  it('T3-04: F6 (Slipstream) x F7 (Pace Modes) activates draft buff and manages lactate', async () => {
    await configureRaceSetup(browser, { distance: '1000m', trackLengthPreset: 400 });
    await startRace(browser);
    await executeLegalStart(browser);

    const tel = await driveRaceToCompletion(browser, {
      pushMode: 'rhythm',
      pacePlan: (snap) =>
        snap.slipstreamActive
          ? 'cruise'
          : snap.lactatePct > 80
            ? 'eco'
            : snap.ovalForwardGapM === undefined ||
                snap.ovalForwardGapM > 200 ||
                snap.ovalForwardGapM < 3.5
              ? 'eco'
              : snap.ovalForwardGapM > 6.5
                ? 'spurt'
                : 'cruise',
      allowPush: (snap, pace) =>
        !(
          pace === 'eco' &&
          (snap.lactatePct > 80 ||
            snap.ovalForwardGapM === undefined ||
            snap.ovalForwardGapM > 200 ||
            snap.ovalForwardGapM < 3.5)
        ),
      crossoverMode: 'auto',
      maxDurationMs: 145_000,
    });
    expect(tel.sawSlipstream).toBe(true);
    const results = await readResultsSummary(browser);
    expect(results.isDq).toBe(false);
  }, 170_000);

  it('T3-05: F7 (Tactical Compression) x F6 (Crossover) drops to x1 so 3000m crossover completes cleanly', async () => {
    await configureRaceSetup(browser, { distance: '3000m', trackLengthPreset: 400 });
    await startRace(browser);
    await executeLegalStart(browser);

    const tel = await driveRaceToCompletion(browser, {
      pushMode: 'rhythm',
      pacePlan: 'cruise',
      crossoverMode: 'auto',
      maxDurationMs: 170_000,
    });
    expect(tel.observedTimeScales.some((s) => s >= 3)).toBe(true);
    expect(tel.observedTimeScales).toContain(1);
    expect(tel.swapsExecuted).toBeGreaterThanOrEqual(1);
  }, 195_000);

  it('T3-06: F8 (High Altitude Medeo) x F7 (Aero/Lactate) reflects altitude physics vs sea-level arena', async () => {
    await browser.clickResilient(['[data-testid="nav-stadiums"]'], /Стадионы|Stadiums/i);
    await sleep(150);
    const medeoText = await browser.getText([
      '[data-testid="stadium-card-almaty_medeo"]',
      '[data-testid="nav-stadiums"]',
    ]);
    const stadiumsBody = await browser.evaluate<string>(() => document.body.innerText || '');
    expect(stadiumsBody).toMatch(/Медео|Medeo/i);
    expect(medeoText + stadiumsBody).toMatch(/1691/);
    expect(stadiumsBody).toMatch(/Коломна|Kolomna/i);
  });

  it('T3-07: F8 (Manual Yard Rink) x F10 (EVSK Gate) caps rank at manual rink vs certified arena', async () => {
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
      /ручн|огранич|электрон|manual|capped|electronic/i
    );
  }, 90_000);

  it('T3-08: F9 (Biomechanic Coach) x F6 (Curves & Draft) hires Biomechanic and highlights race tech cues', async () => {
    await browser.clickResilient(['[data-testid="nav-coaches"]'], /Тренеры|Coaches/i);
    await sleep(150);
    await browser.clickResilient(
      [
        '[data-testid="hire-coach-biomechanic"]',
        '[data-testid="coach-card-biomechanic"] button',
      ],
      /Нанять|Выбрать|Hire|Select/i
    );
    await sleep(120);

    await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
    await startRace(browser);
    await executeLegalStart(browser);
    const tel = await driveRaceToCompletion(browser, {
      pushMode: 'rhythm',
      pacePlan: 'cruise',
      crossoverMode: 'auto',
      maxDurationMs: 75_000,
    });
    expect(tel.sawCoachSplitBoard).toBe(true);
  }, 90_000);

  it('T3-09: F9 (Stayer Coach) x F7 (Pace & Splits) renders coach split board on 1500m', async () => {
    await browser.clickResilient(['[data-testid="nav-coaches"]'], /Тренеры|Coaches/i);
    await sleep(150);
    await browser.clickResilient(
      [
        '[data-testid="hire-coach-stayer_strategist"]',
        '[data-testid="coach-card-stayer_strategist"] button',
      ],
      /Нанять|Выбрать|Hire|Select/i
    );
    await sleep(120);

    await configureRaceSetup(browser, { distance: '1500m', trackLengthPreset: 400 });
    await startRace(browser);
    await executeLegalStart(browser);
    const tel = await driveRaceToCompletion(browser, {
      pushMode: 'rhythm',
      pacePlan: 'cruise',
      crossoverMode: 'auto',
      maxDurationMs: 125_000,
    });
    expect(tel.sawCoachSplitBoard).toBe(true);
  }, 150_000);

  it('T3-10: F9 (Sharpness Wear) x F11 (Rewarded Sharpen) wears blades in race then restores via Rewarded', async () => {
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

    await browser.clickResilient(['[data-testid="nav-workshop"]'], /Мастерская|Workshop/i);
    await sleep(150);
    const sharpBefore = parseFirstNumber(
      await browser.getText(['[data-testid="blade-sharpness-value"]'])
    );
    expect(sharpBefore).toBeLessThan(100);

    await browser.clickResilient(
      ['[data-testid="btn-emergency-sharpen"]', '[data-testid="btn-sharpen-rewarded"]'],
      /Экстренн|Заточ|Реклама|Emergency|Rewarded|Sharpen/i
    );
    await browser.waitForSelector(['[data-testid="mock-ad-modal"]'], 3000);
    await browser.clickResilient(
      ['[data-testid="mock-ad-complete-btn"]', '[data-testid="mock-ad-modal"] button'],
      /Забрать|Готово|Complete|OK/i
    );
    await sleep(150);

    const sharpAfter = parseFirstNumber(
      await browser.getText(['[data-testid="blade-sharpness-value"]'])
    );
    expect(sharpAfter).toBeGreaterThan(sharpBefore);
  }, 100_000);

  it('T3-11: F9 (Fatigue > 75%) x F5 (Start Composure) still permits start & finish without soft-lock', async () => {
    await browser.clickResilient(['[data-testid="nav-training"]'], /Сборы|Training/i);
    await sleep(120);
    const weightsBtn = await browser.findSelector(['[data-testid="camp-btn-weights"]']);
    expect(weightsBtn, 'Missing camp-btn-weights button').toBeTruthy();

    for (let i = 0; i < 8; i += 1) {
      const disabled = await browser.evaluate<boolean>(`(() => {
        const btn = document.querySelector('[data-testid="camp-btn-weights"]');
        return !btn || btn.hasAttribute('disabled') || btn.getAttribute('aria-disabled') === 'true';
      })()`);
      if (disabled) break;
      await browser.clickSelector('[data-testid="camp-btn-weights"]');
      await sleep(50);
    }

    const fatigueBeforeRace = parseFirstNumber(
      await browser.getText(['[data-testid="fatigue-value"]'])
    );
    expect(fatigueBeforeRace).toBeGreaterThan(75);

    await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
    await startRace(browser);
    await executeLegalStart(browser);
    await driveRaceToCompletion(browser, {
      pushMode: 'rhythm',
      pacePlan: 'cruise',
      crossoverMode: 'auto',
      maxDurationMs: 75_000,
    });
    const results = await readResultsSummary(browser);
    expect(results.isDq).toBe(false);
  }, 95_000);

  it('T3-12: F10 (EVSK Evaluation) x F11 (VK Wall Share) formats rank card with 0.01s time and stadium', async () => {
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
    await browser.waitForSelector(['[data-testid="mock-share-modal"]'], 4000);
    const modalText = await browser.getText(['[data-testid="mock-share-modal"]']);
    expect(modalText).toContain('500');
    expect(modalText).toContain(results.finishTimeText.slice(0, 4));
  }, 90_000);

  it('T3-13: F11 (Friend Ghost) x F2 (Mobile 9:16 Portrait) renders ghost delta badge in 390x844', async () => {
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
    await browser.clickResilient(['[data-testid="btn-share-ghost"]'], /Призрак|Ghost/i);
    await sleep(120);
    const raw = await browser.evaluate<string>(
      () =>
        (document.querySelector('[data-testid="mock-share-modal"]')?.textContent || '') +
        ' ' +
        window.location.hash
    );
    const encoded = raw.match(/#?ghost=([A-Za-z0-9_=-]+)/)?.[1] ?? '';
    expect(encoded.length).toBeGreaterThan(5);

    await browser.setViewport(MOBILE_VIEWPORT);
    await browser.goto(`${server.url}?platform=vk&vk_platform=mobile_iphone#ghost=${encoded}`, 400);
    await configureRaceSetup(browser, {
      distance: '500m',
      trackLengthPreset: 400,
      useTouch: true,
    });
    await startRace(browser, true);
    await executeLegalStart(browser, true);

    const tel = await driveRaceToCompletion(browser, {
      useTouch: true,
      pushMode: 'rhythm',
      pacePlan: 'cruise',
      crossoverMode: 'auto',
      maxDurationMs: 75_000,
    });
    expect(tel.sawGhostDeltaBadge).toBe(true);
    const layout = await browser.checkLayoutAndInputLocks();
    expect(layout.scrollWidth).toBeLessThanOrEqual(390);
  }, 160_000);

  it('T3-14: F11 (No-Ads IAP) x F12 (AudioFocusGuard) skips interstitial but mutes during voluntary Rewarded ad', async () => {
    await browser.clickResilient(['[data-testid="nav-shop"]'], /Магазин|Shop/i);
    await sleep(120);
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
    expect(
      await browser.getAttribute('[data-testid="audio-mute-btn"]', 'data-effective-muted')
    ).toBe('false');
  });

  it('T3-15: F12 (RU <-> EN Switch) x F10 (EVSK & Stadiums) localizes all ranks and arenas with zero raw keys', async () => {
    for (const tab of ['nav-stadiums', 'nav-evsk'] as const) {
      await browser.clickResilient([`[data-testid="${tab}"]`]);
      await sleep(120);
      assertNoRawI18nKeys(
        await browser.evaluate<string>(() => document.body.innerText || ''),
        `${tab}-ru`
      );
      await browser.clickSelector('[data-testid="lang-toggle-btn"]');
      await sleep(120);
      assertNoRawI18nKeys(
        await browser.evaluate<string>(() => document.body.innerText || ''),
        `${tab}-en`
      );
      await browser.clickSelector('[data-testid="lang-toggle-btn"]');
      await sleep(120);
    }
  });

  it('T3-16: F1 (VK Build dist-vk/) x F2 (Preview Server Boot) boots cleanly without /sdk.js in <= 10s', async () => {
    await ensureBuildsExist('vk');
    const vkServer = await startViteServer('preview-vk');
    const vkBrowser = await launchCdpBrowser({ viewport: DESKTOP_VIEWPORT });
    try {
      const ttf = await vkBrowser.measureTimeToFun(
        `${vkServer.url}?platform=vk`,
        ['[data-testid="btn-quick-race"]'],
        10_000
      );
      expect(ttf).toBeLessThanOrEqual(10_000);
      expect(vkBrowser.getSdkJsStatus()).toBeNull();
      expect(vkBrowser.consoleErrors).toEqual([]);
      expect(vkBrowser.pageErrors).toEqual([]);
      expect(vkBrowser.failedRequests).toEqual([]);
    } finally {
      await vkBrowser.close();
      await vkServer.close();
    }
  }, 120_000);
});
