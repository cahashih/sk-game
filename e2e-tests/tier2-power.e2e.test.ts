import { expect, it } from 'vitest';
import {
  MIN_MOBILE_VIEWPORT,
  launchCdpBrowser,
  sleep,
  startViteServer,
} from './helpers/cdp-browser';
import {
  configureRaceSetup,
  executeLegalStart,
  startRace,
  triggerPushAction,
} from './helpers/raceDriver';

it('launches on touch, glides at slider power and takes the green bend after a pause', async () => {
  const server = await startViteServer('auto');
  try {
    const browser = await launchCdpBrowser({ viewport: MIN_MOBILE_VIEWPORT });
    try {
      await browser.goto(server.url, 300);
      await configureRaceSetup(browser, {
        distance: '500m',
        trackLengthPreset: 400,
        useTouch: true,
      });
      await startRace(browser, true);
      await executeLegalStart(browser, true);
      for (let i = 0; i < 3; i++) {
        await sleep(235);
        await triggerPushAction(browser, true);
      }
      const main = '[data-testid="btn-rhythm-push"]';
      await browser.waitForSelector(main + '[data-starting=false]');
      await browser.pressKey('ArrowUp');
      expect(
        await browser.evaluate(
          () => document.querySelector<HTMLInputElement>('.power-slider')?.value
        )
      ).toBe('75');
      await browser.waitForSelector(main + '[data-turn=approach]', 20000);
      await browser.pressKey('KeyP');
      await browser.waitForSelector('[data-testid="race-pause-overlay"]');
      const clock = () =>
        browser.evaluate(() => document.querySelector('[data-testid="race-timer"]')?.textContent);
      const frozen = await clock();
      await sleep(500);
      expect(await clock()).toBe(frozen);
      await browser.clickSelector('[data-testid="btn-race-resume"]');
      await browser.waitForSelector(main + '[data-turn=open]');
      await triggerPushAction(browser, true);
      await browser.waitForSelector(main + '[data-turn=locked]');
      await browser.waitForSelector(main + '[data-turn=idle]');
      expect(browser.consoleErrors).toEqual([]);
      expect(browser.pageErrors).toEqual([]);
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
}, 45000);
