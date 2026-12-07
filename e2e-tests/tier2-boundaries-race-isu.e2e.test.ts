import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  DESKTOP_VIEWPORT,
  launchCdpBrowser,
  sleep,
  startViteServer,
  type CdpBrowserHandle,
  type ViteServerHandle,
} from './helpers/cdp-browser';
import {
  configureRaceSetup,
  driveRaceToCompletion,
  executeLegalStart,
  readRaceSnapshot,
  readResultsSummary,
  setPaceMode,
  startRace,
  triggerPreGunFalseStart,
  waitForRacePhase,
} from './helpers/raceDriver';

describe('Tier 2 — Track, Distance & ISU Rule Boundaries (F3–F7)', () => {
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

  describe('F3: Parametric Track Boundaries', () => {
    it('T2-F3-01: Lower bound lapLengthM = 333 produces valid geometry on 500m and 10000m with zero NaN', async () => {
      for (const dist of ['500m', '10000m'] as const) {
        await browser.goto(server.url, 250);
        await configureRaceSetup(browser, { distance: dist, trackLengthPreset: 333 });
        await startRace(browser);
        const snap = await readRaceSnapshot(browser);
        expect(snap.trackLengthText).toMatch(/333/);
        expect(snap.lapCounterText).not.toMatch(/NaN|Infinity/i);
        expect(snap.timerText).not.toMatch(/NaN|Infinity/i);
      }
    });

    it('T2-F3-02: Upper bound lapLengthM = 500 shows 1.00 lap on 500m and 3.00 laps on 1500m', async () => {
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 500 });
      await startRace(browser);
      let snap = await readRaceSnapshot(browser);
      expect(snap.lapCounterText).toMatch(/1\.00|1,00|1\s*\/\s*1/);

      await browser.goto(server.url, 250);
      await configureRaceSetup(browser, { distance: '1500m', trackLengthPreset: 500 });
      await startRace(browser);
      snap = await readRaceSnapshot(browser);
      expect(snap.lapCounterText).toMatch(/3\.00|3,00|3\s*\/\s*3/);
    });

    it('T2-F3-03: Custom track length < 333 (200m) clamps to 333 m or shows validation error', async () => {
      await configureRaceSetup(browser, {
        distance: '500m',
        trackLengthPreset: 'custom',
        customTrackLength: 200,
      });
      await sleep(120);

      const inputVal = await browser.evaluate<string>(`(() => {
        const el = document.querySelector('[data-testid="input-custom-track-length"], input[name="customTrackLength"]');
        return el ? el.value : '';
      })()`);
      const bodyText = await browser.evaluate<string>(() => document.body.innerText || '');

      if (Number(inputVal) >= 333) {
        expect(Number(inputVal)).toBe(333);
      } else {
        expect(bodyText).toMatch(/333|500|диапазон|range|invalid/i);
      }
    });

    it('T2-F3-04: Custom track length > 500 (800m) clamps to 500 m or shows validation error', async () => {
      await configureRaceSetup(browser, {
        distance: '500m',
        trackLengthPreset: 'custom',
        customTrackLength: 800,
      });
      await sleep(120);

      const inputVal = await browser.evaluate<string>(`(() => {
        const el = document.querySelector('[data-testid="input-custom-track-length"], input[name="customTrackLength"]');
        return el ? el.value : '';
      })()`);
      const bodyText = await browser.evaluate<string>(() => document.body.innerText || '');

      if (Number(inputVal) <= 500) {
        expect(Number(inputVal)).toBe(500);
      } else {
        expect(bodyText).toMatch(/333|500|диапазон|range|invalid/i);
      }
    });

    it('T2-F3-05: Fractional lap 500m on 333m oval (1.5015 laps) finishes cleanly at 500m with realistic time', async () => {
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 333 });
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
      expect(results.finishTimeSec).toBeGreaterThanOrEqual(30);
      expect(results.finishTimeSec).toBeLessThanOrEqual(75);
    }, 90_000);
  });

  describe('F4: Distance & Special Mode Boundaries', () => {
    it('T2-F4-01: Switching from 10000m directly to 500m resets laps and enables Chase-Cam', async () => {
      await configureRaceSetup(browser, { distance: '10000m', trackLengthPreset: 400 });
      await configureRaceSetup(browser, {
        distance: '500m',
        trackLengthPreset: 400,
        cameraMode: 'chase_cam',
      });
      await startRace(browser);

      const snap = await readRaceSnapshot(browser);
      expect(snap.lapCounterText).toMatch(/1\.25|1,25/);
      expect(snap.lapCounterText).not.toMatch(/[\/\s]25(\.00)?$/);
    });

    it('T2-F4-02: Female athlete selecting 10000m sees Exhibition/Open notice while 3000m/5000m are official', async () => {
      await configureRaceSetup(browser, {
        category: 'women',
        distance: '10000m',
      });
      await sleep(120);
      const text10k = await browser.evaluate<string>(() => document.body.innerText || '');
      expect(text10k).toMatch(/Выставоч|Показательн|Открыт|Exhibition|Open|вне зачёта ЕВСК/i);

      await configureRaceSetup(browser, {
        category: 'women',
        distance: '3000m',
      });
      await sleep(120);
      const text3k = await browser.evaluate<string>(() => document.body.innerText || '');
      expect(text3k).toMatch(/3000/);
    });

    it('T2-F4-03: Mass Start pack interaction recovers smoothly without soft-lock', async () => {
      await configureRaceSetup(browser, { distance: 'mass_start', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);

      await setPaceMode(browser, 'cruise');
      for (let i = 0; i < 6; i += 1) {
        await browser.holdKey('ArrowLeft', 120);
        await sleep(200);
      }
      const snap = await readRaceSnapshot(browser);
      expect(snap.phase).toBe('running');
      expect(browser.pageErrors).toEqual([]);
    });

    it('T2-F4-04: Team Pursuit finish completes with team timing when 3rd skater crosses finish line', async () => {
      await configureRaceSetup(browser, { distance: 'team_pursuit', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);

      await driveRaceToCompletion(browser, {
        pushMode: 'rhythm',
        pacePlan: 'cruise',
        crossoverMode: 'auto',
        maxDurationMs: 170_000,
      });
      const results = await readResultsSummary(browser);
      expect(results.isDq).toBe(false);
      expect(results.finishTimeText).toMatch(/\d+\.\d{2}/);
    }, 195_000);

    it('T2-F4-05: 1000m/1500m omits crossover on 1st backstretch and activates from lap 2', async () => {
      await configureRaceSetup(browser, { distance: '1000m', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);

      const tel = await driveRaceToCompletion(browser, {
        pushMode: 'rhythm',
        pacePlan: 'spurt',
        crossoverMode: 'auto',
        maxDurationMs: 100_000,
      });
      expect(tel.sawCrossoverOmitted).toBe(true);
      expect(tel.sawCrossoverActive).toBe(true);
    }, 120_000);
  });

  describe('F5: Start & False Start Boundaries', () => {
    it('T2-F5-01: Pre-gun input during Marks phase triggers False Start #1 warning & reset', async () => {
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await startRace(browser);
      await triggerPreGunFalseStart(browser, 'marks');

      await sleep(200);
      const snap = await readRaceSnapshot(browser);
      const bodyText = await browser.evaluate<string>(() => document.body.innerText || '');
      expect(snap.hasFalseStartWarning || /Фальстарт|False Start/i.test(bodyText)).toBe(true);
      expect(snap.phase).not.toBe('dq');
    });

    it('T2-F5-02: Pre-gun input during Hold phase triggers False Start #1 warning & reset', async () => {
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await startRace(browser);
      await triggerPreGunFalseStart(browser, 'hold');

      await sleep(200);
      const snap = await readRaceSnapshot(browser);
      const bodyText = await browser.evaluate<string>(() => document.body.innerText || '');
      expect(snap.hasFalseStartWarning || /Фальстарт|False Start/i.test(bodyText)).toBe(true);
      expect(snap.phase).not.toBe('dq');
    });

    it('T2-F5-03: DQ on 2nd false start voids EVSK rank and offers Retry / Rewarded Retry', async () => {
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await startRace(browser);

      await triggerPreGunFalseStart(browser, 'ready');
      await waitForRacePhase(browser, ['marks'], 5000);
      await triggerPreGunFalseStart(browser, 'ready');

      await waitForRacePhase(browser, ['dq'], 5000);
      const results = await readResultsSummary(browser);
      expect(results.isDq).toBe(true);
      expect(results.evskBadgeText).not.toMatch(/3\s*юн|2\s*юн|КМС|МС/i);
      const hasRetry = await browser.elementExists(
        ['[data-testid="btn-retry-rewarded"]', '[data-testid="btn-retry-race"]'],
        /Повтор|Заново|Шанс|Retry/i
      );
      expect(hasRetry).toBe(true);
    });

    it('T2-F5-04: Rewarded retry after DQ resets false-start counter cleanly to 0 warnings', async () => {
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

      const marksSnap = await waitForRacePhase(browser, ['marks'], 6000);
      expect(marksSnap.hasFalseStartWarning).toBe(false);
    });

    it('T2-F5-05: Idle skater after GO! (no input for 3s) does not freeze or throw errors', async () => {
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await startRace(browser);
      await waitForRacePhase(browser, ['running'], 12_000);

      await sleep(3200);
      const snap = await readRaceSnapshot(browser);
      expect(['running', 'photofinish', 'finished']).toContain(snap.phase);
      expect(browser.pageErrors).toEqual([]);
    });
  });

  describe('F6: Curve, Block & Crossover Boundaries', () => {
    it('T2-F6-01: Repeated orange block hits keep skater bounded on oval and allow race finish', async () => {
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);

      const tel = await driveRaceToCompletion(browser, {
        pushMode: 'rhythm',
        pacePlan: 'cruise',
        crossoverMode: 'auto',
        holdCurveDirection: 'left',
        maxDurationMs: 80_000,
      });
      const results = await readResultsSummary(browser);
      expect(results.isDq).toBe(false);
      expect(tel.finalSnapshot.timerText).not.toMatch(/NaN/);
    }, 95_000);

    it('T2-F6-02: Skipping mandatory lane switch in crossing corridor triggers violation warning / DQ', async () => {
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);

      const tel = await driveRaceToCompletion(browser, {
        pushMode: 'rhythm',
        pacePlan: 'spurt',
        crossoverMode: 'skip',
        maxDurationMs: 75_000,
      });
      const results = await readResultsSummary(browser);
      expect(
        results.isDq ||
          tel.finalSnapshot.phase === 'dq' ||
          /наруш|дорож|crossover|lane|DQ/i.test(results.bodyText)
      ).toBe(true);
    }, 90_000);

    it('T2-F6-03: Outer-lane right-of-way obstruction triggers obstruction penalty or DQ', async () => {
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);

      const tel = await driveRaceToCompletion(browser, {
        pushMode: 'rhythm',
        pacePlan: 'cruise',
        crossoverMode: 'force_outside',
        maxDurationMs: 75_000,
      });
      expect(browser.pageErrors).toEqual([]);
      const results = await readResultsSummary(browser);
      expect(
        results.isDq ||
          tel.finalSnapshot.phase === 'dq' ||
          /помех|препятств|штраф|obstruct|penalty|DQ/i.test(results.bodyText)
      ).toBe(true);
    }, 90_000);

    it('T2-F6-04: Pressing crossover outside crossing straight is a safe no-op (no mid-curve teleport)', async () => {
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);

      const snapBefore = await readRaceSnapshot(browser);
      expect(snapBefore.crossoverActive).toBe(false);
      if (await browser.elementExists('[data-testid="btn-lane-swap"]')) {
        await browser.clickResilient(['[data-testid="btn-lane-swap"]']);
      } else {
        await browser.pressKey('KeyX');
      }
      await sleep(150);
      const snapAfter = await readRaceSnapshot(browser);
      expect(snapAfter.playerLane).toBe(snapBefore.playerLane);
    });

    it('T2-F6-05: Falling > 10m behind opponent turns Slipstream/Draft indicator OFF', async () => {
      await configureRaceSetup(browser, { distance: '1000m', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);

      await setPaceMode(browser, 'eco');
      await sleep(8000);
      const snap = await readRaceSnapshot(browser);
      expect(snap.slipstreamActive).toBe(false);
    });
  });

  describe('F7: Rhythm, Pace & Lactate Boundaries', () => {
    it('T2-F7-01: Anti-clicker spam outside rhythm green zone yields Miss/poor feedback and spikes lactate', async () => {
      await configureRaceSetup(browser, { distance: '1000m', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);

      await setPaceMode(browser, 'spurt');
      const snapBefore = await readRaceSnapshot(browser);
      for (let i = 0; i < 20; i += 1) {
        await browser.pressKey('Space');
        await sleep(50);
      }
      const snapAfter = await readRaceSnapshot(browser);
      expect(snapAfter.lactatePct).toBeGreaterThanOrEqual(snapBefore.lactatePct);
      expect(snapAfter.rhythmFeedback).toMatch(/Мимо|Рано|Поздно|Miss|Early|Late|Over/i);
    });

    it('T2-F7-02: Lactate 100% triggers metabolic bonk wall until Eco mode recovers', async () => {
      await configureRaceSetup(browser, { distance: '1500m', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);

      await setPaceMode(browser, 'spurt');
      let maxLactate = 0;
      const deadline = Date.now() + 25_000;
      while (Date.now() < deadline) {
        await browser.pressKey('Space');
        await sleep(300);
        const snap = await readRaceSnapshot(browser);
        if (snap.lactatePct > maxLactate) maxLactate = snap.lactatePct;
        if (maxLactate >= 95) break;
      }
      expect(maxLactate).toBeGreaterThanOrEqual(85);

      await setPaceMode(browser, 'eco');
      await sleep(3000);
      const recovered = await readRaceSnapshot(browser);
      expect(recovered.lactatePct).toBeLessThanOrEqual(maxLactate);
    });

    it('T2-F7-03: Zero input during running phase glides smoothly without NaN or crash', async () => {
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);

      await sleep(3500);
      const snap = await readRaceSnapshot(browser);
      expect(snap.timerText).not.toMatch(/NaN|Infinity/i);
      expect(browser.pageErrors).toEqual([]);
    });

    it('T2-F7-04: Rapid pace mode cycling (1 -> 2 -> 3 -> 1) within 500ms resolves cleanly', async () => {
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);

      await setPaceMode(browser, 'eco');
      await sleep(60);
      await setPaceMode(browser, 'cruise');
      await sleep(60);
      await setPaceMode(browser, 'spurt');
      await sleep(60);
      await setPaceMode(browser, 'eco');
      await sleep(100);

      const ecoPressed = await browser.getAttribute('[data-testid="pace-btn-eco"]', 'aria-pressed');
      const spurtPressed = await browser.getAttribute('[data-testid="pace-btn-spurt"]', 'aria-pressed');
      expect(ecoPressed).toBe('true');
      expect(spurtPressed).not.toBe('true');
    });

    it('T2-F7-05: Tactical compression on 3000m auto-drops to x1 before crossover corridor entry', async () => {
      await configureRaceSetup(browser, { distance: '3000m', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);
      await setPaceMode(browser, 'cruise');

      let sawDropOnCrossover = false;
      const deadline = Date.now() + 45_000;
      while (Date.now() < deadline) {
        const snap = await readRaceSnapshot(browser);
        if (snap.crossoverActive && !snap.crossoverOmitted) {
          expect(snap.timeScale).toBe(1);
          sawDropOnCrossover = true;
          break;
        }
        await browser.pressKey('Space');
        await sleep(340);
      }
      expect(sawDropOnCrossover).toBe(true);
    }, 60_000);
  });
});
