import { sleep, type CdpBrowserHandle } from './cdp-browser';

export type RacePhase =
  | 'countdown'
  | 'marks'
  | 'ready'
  | 'hold'
  | 'running'
  | 'photofinish'
  | 'finished'
  | 'dq';

export type PaceMode = 'eco' | 'cruise' | 'spurt';

export interface RaceSetupOptions {
  stadiumId?: string;
  stadiumPattern?: RegExp;
  distance?:
    | '500m'
    | '1000m'
    | '1500m'
    | '3000m'
    | '5000m'
    | '10000m'
    | 'mass_start'
    | 'team_pursuit';
  category?: 'men' | 'women';
  trackLengthPreset?: 333 | 400 | 450 | 500 | 'custom';
  customTrackLength?: number;
  cameraMode?: 'tv_oval' | 'chase_cam';
  useTouch?: boolean;
}

export interface RaceSnapshot {
  phase: string;
  timerText: string;
  lapCounterText: string;
  trackLengthText: string;
  timeScale: number;
  playerLane: string;
  opponentLane: string;
  crossoverActive: boolean;
  crossoverOmitted: boolean;
  crossoverGapM?: number;
  ovalForwardGapM?: number;
  playerAheadOfOpp?: boolean;
  slipstreamActive: boolean;
  rhythmFeedback: string;
  rhythmCursor?: number;
  rhythmWindowCenter?: number;
  rhythmWindowHalf?: number;
  lactatePct: number;
  heartRateBpm: number;
  hasFalseStartWarning: boolean;
  hasCoachSplitBoard: boolean;
  hasGhostDeltaBadge: boolean;
  isPaused: boolean;
}

export interface RaceDriveOptions {
  useTouch?: boolean;
  pushMode?: 'rhythm' | 'spam' | 'none';
  pacePlan?: PaceMode | ((snap: RaceSnapshot, elapsedMs: number) => PaceMode);
  allowPush?: (snap: RaceSnapshot, desiredPace: PaceMode) => boolean;
  crossoverMode?: 'auto' | 'skip' | 'force_outside';
  holdCurveDirection?: 'left' | 'right' | null;
  maxDurationMs?: number;
  stopWhenPhase?: RacePhase[];
}

export interface RaceDriveTelemetry {
  finalSnapshot: RaceSnapshot;
  observedPhases: string[];
  observedTimeScales: number[];
  observedLactateValues: number[];
  observedHeartRates: number[];
  observedLanes: string[];
  rhythmFeedbacks: string[];
  sawSlipstream: boolean;
  sawCrossoverActive: boolean;
  sawCrossoverOmitted: boolean;
  sawCoachSplitBoard: boolean;
  sawGhostDeltaBadge: boolean;
  swapsExecuted: number;
}

export interface RaceResultsSummary {
  finishTimeText: string;
  finishTimeSec: number | null;
  splits: string[];
  evskBadgeText: string;
  evskTimingNotice: string;
  isDq: boolean;
  bodyText: string;
}

export async function openQuickRaceSetup(
  browser: CdpBrowserHandle,
  useTouch = false
): Promise<void> {
  const alreadyOnSetup = await browser.elementExists([
    '[data-testid="btn-start-race"]',
    '[data-testid="select-distance"]',
  ]);
  if (alreadyOnSetup) return;

  // Race setup lives on the sport base: from a sub-screen or the race results the
  // base is reached through its back button.
  await browser.returnToSportBase();
  if (
    await browser.elementExists(['[data-testid="btn-start-race"]', '[data-testid="select-distance"]'])
  ) {
    return;
  }

  await browser.clickResilient(
    ['[data-testid="btn-quick-race"]', '[data-testid="nav-quick-race"]'],
    /Быстрый старт|Быстрый забег|Quick Race|Quick Start|Start Race/i,
    useTouch
  );
  await browser.waitForSelector(
    ['[data-testid="btn-start-race"]', '[data-testid="select-distance"]'],
    8000
  );
}

export async function configureRaceSetup(
  browser: CdpBrowserHandle,
  opts: RaceSetupOptions
): Promise<void> {
  await openQuickRaceSetup(browser, Boolean(opts.useTouch));

  if (opts.stadiumId) {
    const cardSel = `[data-testid="stadium-card-${opts.stadiumId}"]`;
    if (await browser.elementExists(cardSel)) {
      await browser.clickResilient([cardSel], undefined, Boolean(opts.useTouch));
    } else {
      await browser.selectOptionOrClick(
        ['[data-testid="select-stadium"]', 'select[name="stadium"]'],
        opts.stadiumId
      );
    }
  } else if (opts.stadiumPattern) {
    await browser.selectOptionOrClick(
      ['[data-testid="select-stadium"]', 'select[name="stadium"]'],
      opts.stadiumPattern
    );
  }

  if (opts.distance) {
    const btnSel = `[data-testid="distance-btn-${opts.distance}"]`;
    if (await browser.elementExists(btnSel)) {
      await browser.clickResilient([btnSel], undefined, Boolean(opts.useTouch));
    } else {
      await browser.selectOptionOrClick(
        ['[data-testid="select-distance"]', 'select[name="distance"]'],
        opts.distance
      );
    }
  }

  if (opts.category) {
    const catBtn = `[data-testid="category-btn-${opts.category}"]`;
    if (await browser.elementExists(catBtn)) {
      await browser.clickResilient([catBtn], undefined, Boolean(opts.useTouch));
    } else if (await browser.elementExists('[data-testid="select-category"]')) {
      await browser.selectOptionOrClick('[data-testid="select-category"]', opts.category);
    }
  }

  if (opts.trackLengthPreset !== undefined) {
    const presetVal = String(opts.trackLengthPreset);
    const presetBtn = `[data-testid="track-preset-${presetVal}"]`;
    if (await browser.elementExists(presetBtn)) {
      await browser.clickResilient([presetBtn], undefined, Boolean(opts.useTouch));
    } else if (await browser.elementExists('[data-testid="select-track-length"]')) {
      await browser.selectOptionOrClick(
        '[data-testid="select-track-length"]',
        presetVal
      );
    }
  }

  if (opts.customTrackLength !== undefined) {
    if (await browser.elementExists('[data-testid="track-preset-custom"]')) {
      await browser.clickResilient(
        ['[data-testid="track-preset-custom"]'],
        undefined,
        Boolean(opts.useTouch)
      );
    }
    await browser.setInputValue(
      [
        '[data-testid="input-custom-track-length"]',
        'input[name="customTrackLength"]',
      ],
      String(opts.customTrackLength)
    );
  }

  if (opts.cameraMode) {
    const camBtn = `[data-testid="camera-btn-${opts.cameraMode}"]`;
    if (await browser.elementExists(camBtn)) {
      await browser.clickResilient([camBtn], undefined, Boolean(opts.useTouch));
    } else if (await browser.elementExists('[data-testid="select-camera-mode"]')) {
      await browser.selectOptionOrClick(
        '[data-testid="select-camera-mode"]',
        opts.cameraMode
      );
    }
  }
}

export async function startRace(
  browser: CdpBrowserHandle,
  useTouch = false
): Promise<void> {
  await browser.clickResilient(
    ['[data-testid="btn-start-race"]'],
    /Начать забег|Старт|Start Race|Go to Ice/i,
    useTouch
  );
  await browser.waitForSelector(
    ['[data-testid="race-canvas"]', 'canvas'],
    10_000
  );
}

export async function readRaceSnapshot(
  browser: CdpBrowserHandle
): Promise<RaceSnapshot> {
  return browser.evaluate<RaceSnapshot>(`(() => {
    const byId = (id) => document.querySelector('[data-testid="' + id + '"]');
    const text = (id) => (byId(id)?.textContent || '').trim();
    const attr = (id, a) => byId(id)?.getAttribute(a) || '';

    const phaseEl = byId('race-phase');
    const rawPhase = (phaseEl?.getAttribute('data-phase') || phaseEl?.textContent || '').trim().toLowerCase();

    const scaleRaw =
      attr('race-timescale', 'data-scale') ||
      (text('race-timescale').match(/\\d+(?:\\.\\d+)?/) || [''])[0];
    const timeScale = Number(scaleRaw) || 1;

    const lactateRaw =
      attr('lactate-gauge', 'aria-valuenow') ||
      (text('lactate-gauge').match(/\\d+(?:\\.\\d+)?/) || [''])[0];
    const lactatePct = Number(lactateRaw) || 0;

    const hrRaw = (text('heart-rate-value').match(/\\d+(?:\\.\\d+)?/) || [''])[0];
    const heartRateBpm = Number(hrRaw) || 0;

    const crossoverEl = byId('crossover-corridor');
    const crossoverActive = crossoverEl?.getAttribute('data-active') === 'true';
    const crossoverOmitted = crossoverEl?.getAttribute('data-omitted') === 'true';
    const gapAttr = crossoverEl?.getAttribute('data-crossover-gap') ?? '';
    const crossoverGapM = gapAttr !== '' && Number.isFinite(Number(gapAttr)) ? Number(gapAttr) : undefined;
    const playerAheadOfOpp = crossoverEl?.getAttribute('data-player-ahead') === 'true';

    const slipEl = byId('slipstream-indicator');
    const slipstreamActive = Boolean(
      slipEl &&
        (slipEl.hasAttribute('data-active')
          ? slipEl.getAttribute('data-active') === 'true'
          : !slipEl.hasAttribute('hidden'))
    );
    const ovalGapAttr = slipEl?.getAttribute('data-oval-forward-gap') ?? '';
    const ovalForwardGapM =
      ovalGapAttr !== '' && Number.isFinite(Number(ovalGapAttr))
        ? Number(ovalGapAttr)
        : undefined;

    const resultsVisible = Boolean(byId('results-screen'));
    let normalizedPhase = rawPhase;
    if (!normalizedPhase && resultsVisible) normalizedPhase = 'finished';

    const rBar = byId('rhythm-bar');
    const rCursor = rBar ? Number(rBar.getAttribute('data-cursor')) : 0.5;
    const rCenter = rBar ? Number(rBar.getAttribute('data-window-center')) : 0.5;
    const rHalf = rBar ? Number(rBar.getAttribute('data-window-half')) : 0.2;

    return {
      phase: normalizedPhase,
      timerText: text('race-timer'),
      lapCounterText: text('race-lap-counter'),
      trackLengthText: text('race-track-length'),
      timeScale,
      playerLane: attr('skater-armband-player', 'data-lane') || text('skater-armband-player'),
      opponentLane: attr('skater-armband-opponent', 'data-lane') || text('skater-armband-opponent'),
      crossoverActive,
      crossoverOmitted,
      crossoverGapM,
      ovalForwardGapM,
      playerAheadOfOpp,
      slipstreamActive,
      rhythmFeedback: text('rhythm-feedback'),
      rhythmCursor: Number.isFinite(rCursor) ? rCursor : 0.5,
      rhythmWindowCenter: Number.isFinite(rCenter) ? rCenter : 0.5,
      rhythmWindowHalf: Number.isFinite(rHalf) ? rHalf : 0.2,
      lactatePct,
      heartRateBpm,
      hasFalseStartWarning: Boolean(byId('false-start-warning')),
      hasCoachSplitBoard: Boolean(byId('coach-split-board')),
      hasGhostDeltaBadge: Boolean(byId('ghost-delta-badge')),
      isPaused: Boolean(byId('race-pause-overlay')),
    };
  })()`);
}

export async function waitForRacePhase(
  browser: CdpBrowserHandle,
  targets: RacePhase | RacePhase[],
  timeoutMs = 15_000
): Promise<RaceSnapshot> {
  const targetList = (Array.isArray(targets) ? targets : [targets]).map((p) =>
    p.toLowerCase()
  );
  const deadline = Date.now() + timeoutMs;
  let lastSnap: RaceSnapshot | null = null;
  while (Date.now() < deadline) {
    lastSnap = await readRaceSnapshot(browser);
    if (
      targetList.some(
        (t) => lastSnap!.phase === t || lastSnap!.phase.includes(t)
      )
    ) {
      return lastSnap;
    }
    await sleep(50);
  }
  throw new Error(
    `Timed out waiting for race phase [${targetList.join(', ')}]. Last snapshot: ${JSON.stringify(lastSnap)}`
  );
}

export async function triggerPushAction(
  browser: CdpBrowserHandle,
  useTouch = false
): Promise<void> {
  if (useTouch && (await browser.elementExists('[data-testid="btn-rhythm-push"]'))) {
    await browser.clickResilient(['[data-testid="btn-rhythm-push"]'], undefined, true);
    return;
  }
  await browser.pressKey('Space');
}

export async function setPaceMode(
  browser: CdpBrowserHandle,
  mode: PaceMode,
  useTouch = false
): Promise<void> {
  const btn = `[data-testid="pace-btn-${mode}"]`;
  if (useTouch || (await browser.elementExists(btn))) {
    await browser.clickResilient([btn], undefined, useTouch);
    return;
  }
  const key = mode === 'eco' ? '1' : mode === 'cruise' ? '2' : '3';
  await browser.pressKey(key);
}

export async function executeLegalStart(
  browser: CdpBrowserHandle,
  useTouch = false
): Promise<RaceSnapshot> {
  const snap = await waitForRacePhase(browser, ['running'], 15_000);
  await sleep(140);
  await triggerPushAction(browser, useTouch);
  return snap;
}

export async function triggerPreGunFalseStart(
  browser: CdpBrowserHandle,
  targetPhase: 'marks' | 'ready' | 'hold' = 'ready',
  useTouch = false
): Promise<void> {
  await waitForRacePhase(browser, [targetPhase], 12_000);
  await sleep(40);
  await triggerPushAction(browser, useTouch);
}

export async function driveRaceToCompletion(
  browser: CdpBrowserHandle,
  opts: RaceDriveOptions = {}
): Promise<RaceDriveTelemetry> {
  const maxDurationMs = opts.maxDurationMs ?? 90_000;
  const pushMode = opts.pushMode ?? 'rhythm';
  const crossoverMode = opts.crossoverMode ?? 'auto';
  const stopPhases = (opts.stopWhenPhase ?? ['finished', 'dq']).map((p) =>
    p.toLowerCase()
  );

  const observedPhases: string[] = [];
  const observedTimeScales: number[] = [];
  const observedLactateValues: number[] = [];
  const observedHeartRates: number[] = [];
  const observedLanes: string[] = [];
  const rhythmFeedbacks: string[] = [];

  let sawSlipstream = false;
  let sawCrossoverActive = false;
  let sawCrossoverOmitted = false;
  let sawCoachSplitBoard = false;
  let sawGhostDeltaBadge = false;
  let swapsExecuted = 0;
  let swappedInCurrentCorridor = false;
  let lastSwapAttemptAtMs = 0;
  let lastPace: PaceMode | null = null;
  let lastPushAtMs = 0;

  const startMs = Date.now();
  let lastSnap = await readRaceSnapshot(browser);

  while (Date.now() - startMs < maxDurationMs) {
    lastSnap = await readRaceSnapshot(browser);

    if (lastSnap.phase && !observedPhases.includes(lastSnap.phase)) {
      observedPhases.push(lastSnap.phase);
    }
    if (!observedTimeScales.includes(lastSnap.timeScale)) {
      observedTimeScales.push(lastSnap.timeScale);
    }
    observedLactateValues.push(lastSnap.lactatePct);
    observedHeartRates.push(lastSnap.heartRateBpm);
    if (lastSnap.playerLane && !observedLanes.includes(lastSnap.playerLane)) {
      observedLanes.push(lastSnap.playerLane);
    }
    if (lastSnap.rhythmFeedback && !rhythmFeedbacks.includes(lastSnap.rhythmFeedback)) {
      rhythmFeedbacks.push(lastSnap.rhythmFeedback);
    }
    if (lastSnap.slipstreamActive) sawSlipstream = true;
    if (lastSnap.crossoverActive) sawCrossoverActive = true;
    if (lastSnap.crossoverOmitted) sawCrossoverOmitted = true;
    if (lastSnap.hasCoachSplitBoard) sawCoachSplitBoard = true;
    if (lastSnap.hasGhostDeltaBadge) sawGhostDeltaBadge = true;

    if (
      stopPhases.includes(lastSnap.phase) ||
      (await browser.elementExists('[data-testid="results-screen"]'))
    ) {
      break;
    }

    if (lastSnap.phase === 'running') {
      const isInnerLane = !lastSnap.playerLane.toLowerCase().includes('outer');
      const regulatingForceOutside =
        crossoverMode === 'force_outside' && swapsExecuted === 0 && isInnerLane;

      let currentDesiredPace: PaceMode = lastPace ?? 'cruise';
      if (regulatingForceOutside) {
        const desiredForcePace: PaceMode = lastSnap.playerAheadOfOpp ? 'eco' : 'spurt';
        currentDesiredPace = desiredForcePace;
        if (desiredForcePace !== lastPace) {
          await setPaceMode(browser, desiredForcePace, Boolean(opts.useTouch));
          lastPace = desiredForcePace;
        }
      } else if (opts.pacePlan) {
        const desired =
          typeof opts.pacePlan === 'function'
            ? opts.pacePlan(lastSnap, Date.now() - startMs)
            : opts.pacePlan;
        currentDesiredPace = desired;
        if (desired !== lastPace) {
          await setPaceMode(browser, desired, Boolean(opts.useTouch));
          lastPace = desired;
        }
      }

      if (lastSnap.crossoverActive && !lastSnap.crossoverOmitted) {
        if (crossoverMode === 'auto' && !swappedInCurrentCorridor) {
          const mustYieldToOuter =
            isInnerLane &&
            lastSnap.opponentLane.toLowerCase().includes('outer') &&
            lastSnap.crossoverGapM !== undefined &&
            lastSnap.crossoverGapM <= 1.8;
          if (!mustYieldToOuter) {
            if (await browser.elementExists('[data-testid="btn-lane-swap"]')) {
              await browser.clickResilient(
                ['[data-testid="btn-lane-swap"]'],
                undefined,
                Boolean(opts.useTouch)
              );
            } else {
              await browser.pressKey('KeyX');
            }
            swapsExecuted += 1;
            swappedInCurrentCorridor = true;
          }
        } else if (
          crossoverMode === 'force_outside' &&
          isInnerLane
        ) {
          const gap = lastSnap.crossoverGapM;
          const overlapReady = gap === undefined || gap <= 1.5;
          const canAttemptSwap = !swappedInCurrentCorridor
            ? overlapReady
            : Date.now() - lastSwapAttemptAtMs >= 300;
          if (canAttemptSwap) {
            if (await browser.elementExists('[data-testid="btn-lane-swap"]')) {
              await browser.clickResilient(
                ['[data-testid="btn-lane-swap"]'],
                undefined,
                Boolean(opts.useTouch)
              );
            } else {
              await browser.pressKey('KeyX');
            }
            swapsExecuted += 1;
            swappedInCurrentCorridor = true;
            lastSwapAttemptAtMs = Date.now();
          }
        }
      } else {
        swappedInCurrentCorridor = false;
      }

      if (opts.holdCurveDirection) {
        const key = opts.holdCurveDirection === 'left' ? 'ArrowLeft' : 'ArrowRight';
        await browser.holdKey(key, 120);
      }

      if (pushMode === 'rhythm') {
        const skipPushForYield =
          regulatingForceOutside && Boolean(lastSnap.playerAheadOfOpp);
        const pushAllowed = opts.allowPush
          ? opts.allowPush(lastSnap, currentDesiredPace)
          : true;
        const nowMs = Date.now();
        const cursor = lastSnap.rhythmCursor ?? 0.5;
        const center = lastSnap.rhythmWindowCenter ?? 0.5;
        const half = lastSnap.rhythmWindowHalf ?? 0.2;
        if (
          !skipPushForYield &&
          pushAllowed &&
          lastSnap.timeScale <= 1.5 &&
          Math.abs(cursor - center) <= half * 0.78 &&
          nowMs - lastPushAtMs >= 300
        ) {
          await triggerPushAction(browser, Boolean(opts.useTouch));
          lastPushAtMs = nowMs;
        }
        await sleep(35);
      } else if (pushMode === 'spam') {
        for (let k = 0; k < 4; k += 1) {
          await triggerPushAction(browser, Boolean(opts.useTouch));
          await sleep(60);
        }
      } else {
        await sleep(220);
      }
    } else {
      await sleep(100);
    }
  }

  return {
    finalSnapshot: lastSnap,
    observedPhases,
    observedTimeScales,
    observedLactateValues,
    observedHeartRates,
    observedLanes,
    rhythmFeedbacks,
    sawSlipstream,
    sawCrossoverActive,
    sawCrossoverOmitted,
    sawCoachSplitBoard,
    sawGhostDeltaBadge,
    swapsExecuted,
  };
}

export function parseFirstNumber(raw: string): number {
  const match = raw.match(/\d+(?:\.\d+)?/);
  return match ? Number(match[0]) : Number.NaN;
}

export function parseTimeToSeconds(raw: string): number | null {
  const mmSs = raw.match(/(\d{1,2}):(\d{2}\.\d{2})/);
  if (mmSs) {
    return Number(mmSs[1]) * 60 + Number(mmSs[2]);
  }
  const ss = raw.match(/(\d{1,4}\.\d{2})/);
  if (ss) {
    return Number(ss[1]);
  }
  return null;
}

export async function readResultsSummary(
  browser: CdpBrowserHandle
): Promise<RaceResultsSummary> {
  await browser.waitForSelector(
    ['[data-testid="results-screen"]', '[data-testid="finish-time-value"]'],
    10_000
  );
  return browser.evaluate<RaceResultsSummary>(`(() => {
    const byId = (id) => document.querySelector('[data-testid="' + id + '"]');
    const finishTimeText = (byId('finish-time-value')?.textContent || '').trim();
    const splitsRows = Array.from(
      document.querySelectorAll('[data-testid="splits-table"] tbody tr, [data-testid="splits-table"] li, [data-testid="splits-table"] [data-testid^="split-"]')
    );
    const splits = splitsRows
      .map((el) => (el.textContent || '').trim())
      .filter(Boolean);
    const evskBadgeText = (byId('evsk-result-badge')?.textContent || '').trim();
    const evskTimingNotice = (byId('evsk-timing-notice')?.textContent || '').trim();
    const bodyText = (byId('results-screen')?.textContent || document.body.innerText || '').trim();
    const isDq = /\\bDQ\\b|Дисквалиф|Disqualif/i.test(bodyText) || byId('race-phase')?.getAttribute('data-phase') === 'dq';

    const mmSs = finishTimeText.match(/(\\d{1,2}):(\\d{2}\\.\\d{2})/);
    const ss = finishTimeText.match(/(\\d{1,4}\\.\\d{2})/);
    const finishTimeSec = mmSs
      ? Number(mmSs[1]) * 60 + Number(mmSs[2])
      : ss
        ? Number(ss[1])
        : null;

    return {
      finishTimeText,
      finishTimeSec,
      splits,
      evskBadgeText,
      evskTimingNotice,
      isDq,
      bodyText,
    };
  })()`);
}
