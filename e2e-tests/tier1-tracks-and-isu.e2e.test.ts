import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  DESKTOP_VIEWPORT,
  diffPngBase64,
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
  triggerPushAction,
  waitForRacePhase,
} from './helpers/raceDriver';

describe('Tier 1 — Parametric Tracks & ISU Race Mechanics (F3–F7)', () => {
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

  describe('F3: Parametric Tracks (333–500 m)', () => {
    it('T1-F3-01: Standard 400 m oval preset displays 400 m lap length and 1.25 laps for 500m', async () => {
      await configureRaceSetup(browser, {
        distance: '500m',
        trackLengthPreset: 400,
      });
      await startRace(browser);
      const snap = await readRaceSnapshot(browser);
      expect(snap.trackLengthText).toMatch(/400/);
      expect(snap.lapCounterText).toMatch(/1\.25|1,25/);
      expect(browser.pageErrors).toEqual([]);
    });

    it('T1-F3-02: Non-standard 333 m oval preset displays 333 m and 1.50 laps for 500m', async () => {
      await configureRaceSetup(browser, {
        distance: '500m',
        trackLengthPreset: 333,
      });
      await startRace(browser);
      const snap = await readRaceSnapshot(browser);
      expect(snap.trackLengthText).toMatch(/333/);
      expect(snap.lapCounterText).toMatch(/1\.50|1,50|1\.5/);
      expect(browser.pageErrors).toEqual([]);
    });

    it('T1-F3-03: Non-standard 450 m oval preset displays 450 m and ~2.22 laps for 1000m', async () => {
      await configureRaceSetup(browser, {
        distance: '1000m',
        trackLengthPreset: 450,
      });
      await startRace(browser);
      const snap = await readRaceSnapshot(browser);
      expect(snap.trackLengthText).toMatch(/450/);
      expect(snap.lapCounterText).toMatch(/2\.22|2,22/);
    });

    it('T1-F3-04: Non-standard 500 m oval preset displays 500 m, 1.00 lap, and renders oval canvas', async () => {
      await configureRaceSetup(browser, {
        distance: '500m',
        trackLengthPreset: 500,
      });
      await startRace(browser);
      const snap = await readRaceSnapshot(browser);
      expect(snap.trackLengthText).toMatch(/500/);
      expect(snap.lapCounterText).toMatch(/1\.00|1,00|1\s*\/\s*1/);

      const png = await browser.captureCanvasPngBase64();
      expect(png.startsWith('data:image/png;base64,')).toBe(true);
      expect(png.length).toBeGreaterThan(1500);
    });

    it('T1-F3-05: Custom 420 m track length runs 1000m and finishes with 0.01s precision', async () => {
      await configureRaceSetup(browser, {
        distance: '1000m',
        trackLengthPreset: 'custom',
        customTrackLength: 420,
      });
      await startRace(browser);
      const initialSnap = await readRaceSnapshot(browser);
      expect(initialSnap.trackLengthText).toMatch(/420/);

      await executeLegalStart(browser);
      await driveRaceToCompletion(browser, {
        pushMode: 'rhythm',
        pacePlan: 'spurt',
        crossoverMode: 'auto',
        maxDurationMs: 130_000,
      });
      const results = await readResultsSummary(browser);
      expect(results.isDq).toBe(false);
      expect(results.finishTimeText).toMatch(/\d+\.\d{2}/);
      expect(results.finishTimeSec).toBeGreaterThan(20);
    }, 150_000);
  });

  describe('F4: All ISU Distances & Race Modes', () => {
    it('T1-F4-01: Sprint 500m (1.25 laps) and 1000m (2.50 laps) on 400m oval', async () => {
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await startRace(browser);
      let snap = await readRaceSnapshot(browser);
      expect(snap.lapCounterText).toMatch(/1\.25|1,25/);

      await browser.goto(server.url, 300);
      await configureRaceSetup(browser, { distance: '1000m', trackLengthPreset: 400 });
      await startRace(browser);
      snap = await readRaceSnapshot(browser);
      expect(snap.lapCounterText).toMatch(/2\.50|2,50|2\.5/);
    });

    it('T1-F4-02: Middle distance 1500m on 400m oval shows 3.75 laps and records 0.01s splits', async () => {
      await configureRaceSetup(browser, { distance: '1500m', trackLengthPreset: 400 });
      await startRace(browser);
      const snap = await readRaceSnapshot(browser);
      expect(snap.lapCounterText).toMatch(/3\.75|3,75/);

      await executeLegalStart(browser);
      await driveRaceToCompletion(browser, {
        pushMode: 'rhythm',
        pacePlan: 'cruise',
        crossoverMode: 'auto',
        maxDurationMs: 110_000,
      });
      const results = await readResultsSummary(browser);
      expect(results.splits.length).toBeGreaterThanOrEqual(2);
      expect(results.splits.some((s) => /\d+\.\d{2}/.test(s))).toBe(true);
    }, 120_000);

    it('T1-F4-03: Stayer distances 3000m, 5000m, and 10000m launch cleanly with 7.5, 12.5, and 25 laps', async () => {
      const expected: Array<{ d: '3000m' | '5000m' | '10000m'; rx: RegExp }> = [
        { d: '3000m', rx: /7\.5|7,5/ },
        { d: '5000m', rx: /12\.5|12,5/ },
        { d: '10000m', rx: /25(\.00|,00)?/ },
      ];
      for (const item of expected) {
        await browser.goto(server.url, 250);
        await configureRaceSetup(browser, {
          distance: item.d,
          trackLengthPreset: 400,
        });
        await startRace(browser);
        const snap = await readRaceSnapshot(browser);
        expect(snap.lapCounterText).toMatch(item.rx);
        expect(browser.pageErrors).toEqual([]);
      }
    });

    it('T1-F4-04: Mass Start launches pack mode with sprint lap markers and no crossover corridors', async () => {
      await configureRaceSetup(browser, {
        distance: 'mass_start',
        trackLengthPreset: 400,
      });
      await startRace(browser);
      await executeLegalStart(browser);
      await sleep(500);

      const snap = await readRaceSnapshot(browser);
      expect(snap.crossoverActive).toBe(false);
      expect(snap.lapCounterText).toMatch(/16/);
      const bodyText = await browser.evaluate<string>(
        () => document.body.innerText || ''
      );
      expect(bodyText).toMatch(/Масс-старт|Mass Start|спринт|sprint|4,\s*8|4\/8\/12/i);
      const png = await browser.captureCanvasPngBase64();
      expect(png.length).toBeGreaterThan(1500);
    });

    it('T1-F4-05: Team Pursuit launches 3-skater paceline with active lead rotation control', async () => {
      await configureRaceSetup(browser, {
        distance: 'team_pursuit',
        trackLengthPreset: 400,
      });
      await startRace(browser);
      await executeLegalStart(browser);

      const rotateBtn = await browser.findSelector(
        ['[data-testid="btn-lane-swap"]', '[data-testid="btn-team-rotate"]'],
        /Смена лидера|Ротация|Rotate|Lead/i
      );
      expect(rotateBtn).toBeTruthy();
      await browser.clickResilient(
        ['[data-testid="btn-lane-swap"]', '[data-testid="btn-team-rotate"]'],
        /Смена лидера|Ротация|Rotate|Lead/i
      );
      expect(browser.pageErrors).toEqual([]);
    });
  });

  describe('F5: ISU Start Procedure, False Start & Armbands', () => {
    it('T1-F5-01: Full ISU start command progression Marks -> Ready -> GO! starts timer at 00:00.00', async () => {
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await startRace(browser);

      const marksSnap = await waitForRacePhase(browser, ['marks'], 6000);
      expect(marksSnap.phase).toMatch(/marks/);

      const readySnap = await waitForRacePhase(browser, ['ready'], 6000);
      expect(readySnap.phase).toMatch(/ready/);

      const runningSnap = await waitForRacePhase(browser, ['running'], 8000);
      expect(runningSnap.phase).toBe('running');
      expect(runningSnap.timerText).toMatch(/00?:?00\.\d{2}|0\.\d{2}/);
    });

    it('T1-F5-02: Legal reaction start (>= 0.100s) after gun accelerates skater cleanly', async () => {
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);

      await sleep(1200);
      const snap = await readRaceSnapshot(browser);
      expect(snap.phase).toBe('running');
      expect(snap.hasFalseStartWarning).toBe(false);
    });

    it('T1-F5-03: First false start before gunshot triggers warning banner and resets to Marks', async () => {
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await startRace(browser);
      await triggerPreGunFalseStart(browser, 'ready');

      await sleep(200);
      const afterFs = await readRaceSnapshot(browser);
      const bodyText = await browser.evaluate<string>(() => document.body.innerText || '');
      expect(
        afterFs.hasFalseStartWarning || /Фальстарт|False Start|Предупреждение/i.test(bodyText)
      ).toBe(true);

      const resetSnap = await waitForRacePhase(browser, ['marks'], 5000);
      expect(resetSnap.phase).not.toBe('dq');
    });

    it('T1-F5-04: Second consecutive false start triggers immediate DQ', async () => {
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await startRace(browser);

      await triggerPreGunFalseStart(browser, 'ready');
      await waitForRacePhase(browser, ['marks'], 5000);
      await triggerPreGunFalseStart(browser, 'ready');

      const dqSnap = await waitForRacePhase(browser, ['dq'], 5000);
      expect(dqSnap.phase).toBe('dq');
    });

    it('T1-F5-05: White inner and red outer armbands appear in HUD and skater lane telemetry', async () => {
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await startRace(browser);

      const snap = await readRaceSnapshot(browser);
      const lanes = [snap.playerLane.toLowerCase(), snap.opponentLane.toLowerCase()];
      expect(lanes.some((l) => l.includes('inner') || l.includes('white') || l.includes('бел'))).toBe(true);
      expect(lanes.some((l) => l.includes('outer') || l.includes('red') || l.includes('крас'))).toBe(true);
    });
  });

  describe('F6: 2.5D Oval/Cameras, Curves, Orange Blocks, Crossover & Slipstream', () => {
    it('T1-F6-01: 2.5D TV Oval canvas renders actively with visible frame progression', async () => {
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);

      const frameA = await browser.captureCanvasPngBase64();
      await triggerPushAction(browser);
      await sleep(900);
      const frameB = await browser.captureCanvasPngBase64();

      expect(frameA.length).toBeGreaterThan(1500);
      expect(diffPngBase64(frameA, frameB)).toBeGreaterThan(0);
    });

    it('T1-F6-02: Optional Chase-Cam on 500m updates camera view and finishes at Photofinish', async () => {
      await configureRaceSetup(browser, {
        distance: '500m',
        trackLengthPreset: 400,
        cameraMode: 'chase_cam',
      });
      await startRace(browser);
      await executeLegalStart(browser);

      const tel = await driveRaceToCompletion(browser, {
        pushMode: 'rhythm',
        pacePlan: 'spurt',
        crossoverMode: 'auto',
        maxDurationMs: 75_000,
      });
      expect(
        tel.observedPhases.includes('photofinish') ||
          tel.observedPhases.includes('finished')
      ).toBe(true);
      const results = await readResultsSummary(browser);
      expect(results.finishTimeText).toMatch(/\d+\.\d{2}/);
    }, 90_000);

    it('T1-F6-03: Curve drift & orange marker block interaction triggers bounded stumble without freezing', async () => {
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);

      const tel = await driveRaceToCompletion(browser, {
        pushMode: 'rhythm',
        pacePlan: 'spurt',
        crossoverMode: 'auto',
        holdCurveDirection: 'left',
        maxDurationMs: 75_000,
      });
      expect(tel.finalSnapshot.phase).not.toBe('dq');
      const results = await readResultsSummary(browser);
      expect(results.finishTimeSec).toBeGreaterThan(0);
    }, 90_000);

    it('T1-F6-04: Mandatory crossing straight lane swap transitions player inner <-> outer', async () => {
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);

      const tel = await driveRaceToCompletion(browser, {
        pushMode: 'rhythm',
        pacePlan: 'cruise',
        crossoverMode: 'auto',
        maxDurationMs: 75_000,
      });
      expect(tel.sawCrossoverActive).toBe(true);
      expect(tel.swapsExecuted).toBeGreaterThanOrEqual(1);
      expect(tel.observedLanes.length).toBeGreaterThanOrEqual(2);
    }, 90_000);

    it('T1-F6-05: Aerodynamic slipstream/draft indicator activates when trailing on straight/crossover', async () => {
      await configureRaceSetup(browser, { distance: 'mass_start', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);

      const tel = await driveRaceToCompletion(browser, {
        pushMode: 'rhythm',
        pacePlan: 'cruise',
        crossoverMode: 'auto',
        maxDurationMs: 25_000,
      });
      expect(tel.sawSlipstream).toBe(true);
    }, 60_000);
  });

  describe('F7: Push Rhythm Zone, 3 Pace Modes, Lactate & Tactical Compression', () => {
    it('T1-F7-01: Push rhythm zone hit produces rhythm feedback and accelerates cadence', async () => {
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);

      const feedbacks: string[] = [];
      for (let i = 0; i < 8; i += 1) {
        await triggerPushAction(browser);
        await sleep(340);
        const snap = await readRaceSnapshot(browser);
        if (snap.rhythmFeedback) feedbacks.push(snap.rhythmFeedback);
      }
      expect(feedbacks.length).toBeGreaterThan(0);
    });

    it('T1-F7-02: Switching among Eco, Cruise, and Spurt updates active pace button state immediately', async () => {
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);

      for (const mode of ['eco', 'cruise', 'spurt'] as const) {
        await setPaceMode(browser, mode);
        await sleep(80);
        const pressed = await browser.getAttribute(
          `[data-testid="pace-btn-${mode}"]`,
          'aria-pressed'
        );
        const dataActive = await browser.getAttribute(
          `[data-testid="pace-btn-${mode}"]`,
          'data-active'
        );
        expect(pressed === 'true' || dataActive === 'true').toBe(true);
      }
    });

    it('T1-F7-03: Heart rate (BPM) and lactate % climb in Spurt and stabilize/recover in Eco', async () => {
      await configureRaceSetup(browser, { distance: '1500m', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);

      await setPaceMode(browser, 'spurt');
      const spurtSnapStart = await readRaceSnapshot(browser);
      for (let i = 0; i < 10; i += 1) {
        await triggerPushAction(browser);
        await sleep(320);
      }
      const spurtSnapEnd = await readRaceSnapshot(browser);
      expect(spurtSnapEnd.lactatePct).toBeGreaterThan(spurtSnapStart.lactatePct);
      expect(spurtSnapEnd.heartRateBpm).toBeGreaterThan(spurtSnapStart.heartRateBpm);

      await setPaceMode(browser, 'eco');
      await sleep(3000);
      const ecoSnap = await readRaceSnapshot(browser);
      expect(ecoSnap.lactatePct).toBeLessThanOrEqual(spurtSnapEnd.lactatePct + 2);
    });

    it('T1-F7-04: Tactical compression accelerates timescale to x3 or x4 on 3000m+ stayer laps', async () => {
      await configureRaceSetup(browser, { distance: '3000m', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);

      await setPaceMode(browser, 'cruise');
      const scales: number[] = [];
      const deadline = Date.now() + 25_000;
      while (Date.now() < deadline) {
        const snap = await readRaceSnapshot(browser);
        scales.push(snap.timeScale);
        if (snap.timeScale >= 3) break;
        await sleep(250);
      }
      expect(Math.max(...scales)).toBeGreaterThanOrEqual(3);
    });

    it('T1-F7-05: Tactical compression returns cleanly to x1 at key race events', async () => {
      await configureRaceSetup(browser, { distance: '3000m', trackLengthPreset: 400 });
      await startRace(browser);
      await executeLegalStart(browser);

      const tel = await driveRaceToCompletion(browser, {
        pushMode: 'rhythm',
        pacePlan: 'cruise',
        crossoverMode: 'auto',
        maxDurationMs: 110_000,
      });
      expect(tel.observedTimeScales.some((s) => s >= 3)).toBe(true);
      expect(tel.observedTimeScales).toContain(1);
    }, 120_000);
  });
});
