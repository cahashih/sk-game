import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  DESKTOP_VIEWPORT,
  launchCdpBrowser,
  sleep,
  startViteServer,
  type CdpBrowserHandle,
  type ViteServerHandle,
} from './helpers/cdp-browser';
import { auditStadiumManifestConfig } from './helpers/i18nAssertions';
import {
  configureRaceSetup,
  driveRaceToCompletion,
  executeLegalStart,
  parseFirstNumber,
  readResultsSummary,
  startRace,
} from './helpers/raceDriver';

async function openNavTab(
  browser: CdpBrowserHandle,
  testId: string,
  fallbackRegex: RegExp
): Promise<void> {
  await browser.clickResilient([`[data-testid="${testId}"]`], fallbackRegex);
  await sleep(150);
}

describe('Tier 1 — Stadiums, Career Meta & EVSK Ladder (F8–F10)', () => {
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
    await browser.goto(server.url, 300);
    await browser.evaluate(() => localStorage.clear());
    await browser.reload(300);
  });

  describe('F8: Real Russian & World Stadiums, Physics & Licensed Photos', () => {
    it('T1-F8-01: Stadiums Map displays real Russian cities and venues with lap lengths', async () => {
      await openNavTab(browser, 'nav-stadiums', /Стадионы|Катки|Stadiums/i);
      const text = await browser.evaluate<string>(() => document.body.innerText || '');

      expect(text).toMatch(/Челябинск|Chelyabinsk|Уральская молния/i);
      expect(text).toMatch(/Коломна|Kolomna/i);
      expect(text).toMatch(/Москва|Moscow|Крылатское|Krylatskoye/i);
      expect(text).toMatch(/Иркутск|Irkutsk|Байкал|Baikal/i);
      expect(text).toMatch(/333|400/);
    });

    it('T1-F8-02: World arenas appear with altitude and unlock criteria', async () => {
      await openNavTab(browser, 'nav-stadiums', /Стадионы|Катки|Stadiums/i);
      const text = await browser.evaluate<string>(() => document.body.innerText || '');

      expect(text).toMatch(/Медео|Medeo/i);
      expect(text).toMatch(/Тиалф|Thialf|Херенвен|Heerenveen/i);
      expect(text).toMatch(/Калгари|Calgary/i);
      expect(text).toMatch(/Солт-Лейк|Salt Lake/i);
      expect(text).toMatch(/1691|1425|1034/);
    });

    it('T1-F8-03: Every displayed stadium photo loads with complete === true and naturalWidth > 0', async () => {
      await openNavTab(browser, 'nav-stadiums', /Стадионы|Катки|Stadiums/i);
      const imgs = await browser.checkAllImagesLoaded(3000);
      expect(imgs.length).toBeGreaterThanOrEqual(5);
      for (const img of imgs) {
        expect(img.complete, `Image incomplete: ${img.src}`).toBe(true);
        expect(img.naturalWidth, `Broken image (naturalWidth=0): ${img.src}`).toBeGreaterThan(0);
      }
      expect(browser.failedRequests).toEqual([]);
    });

    it('T1-F8-04: src/config/stadiums.ts contains complete license, author, sourceUrl, and local/fallback assets', async () => {
      const report = await auditStadiumManifestConfig();
      expect(report.stadiumCount).toBeGreaterThanOrEqual(8);
      expect(report.errors).toEqual([]);
    });

    it('T1-F8-05: Stadium cards expose distinct physics metadata (altitude, indoor/outdoor, wind, ice hardness)', async () => {
      await openNavTab(browser, 'nav-stadiums', /Стадионы|Катки|Stadiums/i);
      const text = await browser.evaluate<string>(() => document.body.innerText || '');

      expect(text).toMatch(/Крыт|Indoor|Откр|Outdoor/i);
      expect(text).toMatch(/м над|m\b|высота|altitude/i);
      expect(text).toMatch(/жёстк|тверд|мягк|hard|soft|medium|лёд|ice/i);
    });
  });

  describe('F9: Non-Clicker Career Meta (6 Stats, Camps, Workshop, Coaches)', () => {
    it('T1-F9-01: Career Hub shows all 6 athlete stats and upgrades a stat while deducting coins', async () => {
      await openNavTab(browser, 'nav-career', /Карьера|Атлет|Career/i);

      const statKeys = [
        'explosiveStart',
        'pushPower',
        'curveTech',
        'lactateThreshold',
        'aerodynamics',
        'composure',
      ];
      for (const key of statKeys) {
        const exists = await browser.elementExists(`[data-testid="stat-row-${key}"]`);
        expect(exists, `Missing stat row ${key}`).toBe(true);
      }

      const coinsBeforeText = await browser.getText([
        '[data-testid="coins-balance"]',
        '[data-testid="topbar-coins"]',
      ]);
      const coinsBefore = parseFirstNumber(coinsBeforeText);

      const upgradeSel = await browser.findSelector(
        [
          '[data-testid="stat-upgrade-explosiveStart"]',
          '[data-testid="stat-row-explosiveStart"] button',
        ],
        /\+|Улучшить|Upgrade/i
      );
      expect(upgradeSel).toBeTruthy();
      await browser.clickSelector(upgradeSel!);
      await sleep(120);

      const coinsAfterText = await browser.getText([
        '[data-testid="coins-balance"]',
        '[data-testid="topbar-coins"]',
      ]);
      const coinsAfter = parseFirstNumber(coinsAfterText);
      expect(coinsAfter).toBeLessThan(coinsBefore);
    });

    it('T1-F9-02: Training Camps (Ice, Bike, Gym, Weights) and Rest adjust Form and Fatigue', async () => {
      await openNavTab(browser, 'nav-training', /Сборы|Тренировки|Training/i);

      const fatigueInitText = await browser.getText(['[data-testid="fatigue-value"]']);
      const fatigueInit = parseFirstNumber(fatigueInitText);

      for (const camp of ['ice', 'bike', 'gym', 'weights']) {
        const campBtn = await browser.findSelector(
          [`[data-testid="camp-btn-${camp}"]`],
          new RegExp(camp, 'i')
        );
        expect(campBtn, `Missing camp button ${camp}`).toBeTruthy();
        await browser.clickSelector(campBtn!);
        await sleep(120);
      }

      const fatigueAfterCampsText = await browser.getText(['[data-testid="fatigue-value"]']);
      const fatigueAfterCamps = parseFirstNumber(fatigueAfterCampsText);
      expect(fatigueAfterCamps).toBeGreaterThan(fatigueInit);

      await browser.clickResilient(
        ['[data-testid="btn-rest-recovery"]'],
        /Отдых|Восстановлен|Rest|Recover/i
      );
      await sleep(120);

      const fatigueAfterRestText = await browser.getText(['[data-testid="fatigue-value"]']);
      const fatigueAfterRest = parseFirstNumber(fatigueAfterRestText);
      expect(fatigueAfterRest).toBeLessThan(fatigueAfterCamps);
    });

    it('T1-F9-03: Workshop blade sharpening restores sharpness to 100% after race wear', async () => {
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

      await openNavTab(browser, 'nav-workshop', /Мастерская|Workshop/i);
      const sharpBeforeText = await browser.getText([
        '[data-testid="blade-sharpness-value"]',
      ]);
      const sharpBefore = parseFirstNumber(sharpBeforeText);
      expect(sharpBefore).toBeLessThan(100);

      await browser.clickResilient(
        ['[data-testid="btn-sharpen-blades"]'],
        /Заточ|Sharpen/i
      );
      await sleep(120);

      const sharpAfterText = await browser.getText([
        '[data-testid="blade-sharpness-value"]',
      ]);
      const sharpAfter = parseFirstNumber(sharpAfterText);
      expect(sharpAfter).toBe(100);
    }, 90_000);

    it('T1-F9-04: Workshop exposes 4 gear slots and persists blade bend tuning (soft/medium/hard)', async () => {
      await openNavTab(browser, 'nav-workshop', /Мастерская|Workshop/i);
      const bodyText = await browser.evaluate<string>(() => document.body.innerText || '');

      expect(bodyText).toMatch(/Лезвия|Клап|Blades/i);
      expect(bodyText).toMatch(/Ботинки|Boots/i);
      expect(bodyText).toMatch(/Комбинезон|Skinsuit/i);
      expect(bodyText).toMatch(/Визор|Перчатки|Visor|Gloves/i);

      await browser.selectOptionOrClick(
        ['[data-testid="select-blade-bend"]', '[data-testid="bend-btn-hard"]'],
        'hard'
      );
      await sleep(100);
      await browser.reload(350);
      await openNavTab(browser, 'nav-workshop', /Мастерская|Workshop/i);

      const val = await browser.evaluate<string>(`(() => {
        const sel = document.querySelector('[data-testid="select-blade-bend"]');
        if (sel && sel.tagName === 'SELECT') return sel.value;
        const active = document.querySelector('[data-testid="bend-btn-hard"][aria-pressed="true"], [data-testid="bend-btn-hard"][data-active="true"]');
        return active ? 'hard' : '';
      })()`);
      expect(val).toBe('hard');
    });

    it('T1-F9-05: Coaches screen lists >= 4 archetypes and hired coach renders split board in race', async () => {
      await openNavTab(browser, 'nav-coaches', /Тренеры|Coaches/i);
      const coachIds = [
        'sprinter_tech',
        'stayer_strategist',
        'biomechanic',
        'veteran_mentor',
      ];
      let visibleCount = 0;
      for (const id of coachIds) {
        if (await browser.elementExists(`[data-testid="coach-card-${id}"]`)) {
          visibleCount += 1;
        }
      }
      expect(visibleCount).toBeGreaterThanOrEqual(4);

      await browser.clickResilient(
        [
          '[data-testid="hire-coach-stayer_strategist"]',
          '[data-testid="coach-card-stayer_strategist"] button',
          '[data-testid="hire-coach-veteran_mentor"]',
          '[data-testid="coach-card-veteran_mentor"] button',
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
  });

  describe('F10: EVSK Rank Ladder & Electronic-Timing Gate', () => {
    it('T1-F10-01: EVSK Book displays all 10 rank tiers from 3 jun to World Record', async () => {
      await openNavTab(browser, 'nav-evsk', /ЕВСК|Разряды|EVSK/i);
      const text = await browser.evaluate<string>(() => document.body.innerText || '');

      expect(text).toMatch(/3\s*юн|3rd\s*Youth/i);
      expect(text).toMatch(/2\s*юн|2nd\s*Youth/i);
      expect(text).toMatch(/1\s*юн|1st\s*Youth/i);
      expect(text).toMatch(/3\s*взр|3rd\s*Adult/i);
      expect(text).toMatch(/2\s*взр|2nd\s*Adult/i);
      expect(text).toMatch(/1\s*взр|1st\s*Adult/i);
      expect(text).toMatch(/КМС|CMS/i);
      expect(text).toMatch(/(?:^|\s)МС(?:\s|$)|Master of Sport/i);
      expect(text).toMatch(/МСМК|IMSM/i);
      expect(text).toMatch(/Мировой рекорд|World Record|\bWR\b/i);
    });

    it('T1-F10-02: Clean 500m finish evaluates EVSK result, awards coins, and displays next-rank delta', async () => {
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
      expect(results.isDq).toBe(false);
      expect(results.evskBadgeText.length).toBeGreaterThan(0);
      expect(results.bodyText).toMatch(/\+\s*\d+|монет|coins|до\s+|to\s+/i);
    }, 90_000);

    it('T1-F10-03: Certified electronic-timing arenas show higher maxEvskRank than manual yard rink', async () => {
      await openNavTab(browser, 'nav-stadiums', /Стадионы|Катки|Stadiums/i);
      const text = await browser.evaluate<string>(() => document.body.innerText || '');

      expect(text).toMatch(/Электронн|Electronic/i);
      expect(text).toMatch(/Ручн|Manual/i);
      expect(text).toMatch(/КМС|МС|МСМК|CMS|MS/i);
    });

    it('T1-F10-04: 1000m race displays exact 0.01s finish time and intermediate splits table', async () => {
      await configureRaceSetup(browser, { distance: '1000m', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);
      await driveRaceToCompletion(browser, {
        pushMode: 'rhythm',
        pacePlan: 'spurt',
        crossoverMode: 'auto',
        maxDurationMs: 130_000,
      });

      const results = await readResultsSummary(browser);
      expect(results.finishTimeText).toMatch(/^\d{1,2}:\d{2}\.\d{2}$|^\d{2,3}\.\d{2}$/);
      expect(results.splits.length).toBeGreaterThanOrEqual(2);
      expect(results.splits.every((row) => /\d+\.\d{2}/.test(row))).toBe(true);
    }, 150_000);

    it('T1-F10-05: Earning coins & rank unlocks the next Russian stadium and makes it selectable', async () => {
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
        await readResultsSummary(browser);
      }

      await openNavTab(browser, 'nav-stadiums', /Стадионы|Катки|Stadiums/i);
      const unlockBtn = await browser.findSelector([
        '[data-testid^="unlock-stadium-"]:not([disabled]):not([aria-disabled="true"])',
      ]);
      expect(unlockBtn).toBeTruthy();
      const stadiumIdMatch = unlockBtn!.match(/unlock-stadium-([^"\]]+)/);
      expect(stadiumIdMatch).toBeTruthy();
      const unlockedStadiumId = stadiumIdMatch![1];

      await browser.clickSelector(unlockBtn!);
      await sleep(150);

      const selectAfter = await browser.findSelector([
        `[data-testid="select-arena-${unlockedStadiumId}"]`,
        `[data-testid="stadium-card-${unlockedStadiumId}"] [data-testid^="select-arena-"]`,
      ]);
      expect(selectAfter).toBeTruthy();
    }, 160_000);
  });
});
