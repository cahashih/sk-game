import { expect, it } from 'vitest';
import {
  DESKTOP_VIEWPORT,
  MIN_MOBILE_VIEWPORT,
  launchCdpBrowser,
  sleep,
  startViteServer,
} from './helpers/cdp-browser';
import {
  configureRaceSetup,
  driveRaceToCompletion,
  executeLegalStart,
  readResultsSummary,
} from './helpers/raceDriver';

it('plays the recorded finish on three cameras and seeks to the official time without rescoring', async () => {
  const server = await startViteServer('auto');
  try {
    const browser = await launchCdpBrowser({ viewport: DESKTOP_VIEWPORT });
    try {
      await browser.goto(server.url, 300);
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
      await browser.clickSelector('[data-testid="btn-open-setup"]');
      await browser.waitForSelector('[data-testid="camera-btn-ice_level"]');
      await browser.clickSelector('[data-testid="camera-btn-ice_level"]');
      await browser.clickSelector('[data-testid="btn-go-to-ice"]');
      await browser.waitForSelector('[data-testid="race-canvas"]');
      await executeLegalStart(browser);
      await driveRaceToCompletion(browser, {
        pushMode: 'rhythm',
        pacePlan: 'spurt',
        crossoverMode: 'auto',
        maxDurationMs: 75000,
      });
      const result = await readResultsSummary(browser);
      const clocks = await browser.evaluate(() =>
        ['[data-testid="race-timer"]', '.race-finish-banner__time'].map((selector) =>
          document.querySelector(selector)?.textContent?.trim().padStart(8, '0')
        )
      );
      expect(clocks).toEqual([result.finishTimeText, result.finishTimeText]);
      const time = () =>
        browser.evaluate(() => document.querySelector('.replay time')?.textContent);
      const click = (id: string) => browser.clickSelector('[data-testid="' + id + '"]');
      await click('btn-finish-replay');
      await browser.waitForSelector('.replay[open]');
      await click('btn-replay-play');
      const stopped = await time();
      expect(stopped).toMatch(/\d+\.\d{2}/);
      const tv = await browser.captureCanvasPngBase64('.replay canvas');
      await click('replay-ice_level');
      await sleep(120);
      const ice = await browser.captureCanvasPngBase64('.replay canvas');
      expect(ice === tv).toBe(false);
      await click('replay-chase_cam');
      await sleep(120);
      const chase = await browser.captureCanvasPngBase64('.replay canvas');
      expect(chase === ice).toBe(false);
      expect(await time()).toBe(stopped);
      await browser.setViewport(MIN_MOBILE_VIEWPORT);
      await browser.evaluate(() => {
        const input = document.querySelector<HTMLInputElement>('.replay input')!;
        // Use the native setter to emulate dragging the timeline to its end.
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        set.call(input, input.max);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await sleep(150);
      expect(await time()).toBe(result.finishTimeText);
      const overflow = await browser.evaluate(() => {
        const dialog = document.querySelector('.replay')!;
        return dialog.scrollWidth - window.innerWidth;
      });
      expect(overflow).toBeLessThanOrEqual(0);
      await click('btn-replay-play');
      await sleep(250);
      expect(await time()).not.toBe(result.finishTimeText);
      await click('btn-close-replay');
      expect((await readResultsSummary(browser)).finishTimeText).toBe(result.finishTimeText);
      expect(browser.pageErrors).toEqual([]);
      expect(browser.consoleErrors).toEqual([]);
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
}, 100000);
