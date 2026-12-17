import { expect, it } from 'vitest';
import {
  DESKTOP_VIEWPORT,
  MIN_MOBILE_VIEWPORT,
  launchCdpBrowser,
  startViteServer,
} from './helpers/cdp-browser';
import { configureRaceSetup, startRace } from './helpers/raceDriver';

it('keeps the same live pack and canvas through WebGL context loss and restoration', async () => {
  const server = await startViteServer('auto');
  try {
    const browser = await launchCdpBrowser({ viewport: DESKTOP_VIEWPORT });
    try {
      await browser.goto(server.url, 300);
      await configureRaceSetup(browser, { distance: 'mass_start' });
      // Observe the off-screen atlas without a test-only API in production.
      await browser.evaluate(() => {
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (
          this: HTMLCanvasElement,
          ...args: unknown[]
        ) {
          const result = Reflect.apply(original, this, args);
          if (args[0] === 'webgl2' && result) {
            Object.assign(window, { loseAtlas: result.getExtension('WEBGL_lose_context') });
          }
          return result;
        } as typeof original;
      });
      await startRace(browser);
      const canvas = 'canvas[data-testid="race-canvas"]';
      const wait = (path: string) =>
        browser.waitForSelector(canvas + '[data-skater-renderer="' + path + '"]', 10000);
      await wait('webgl');
      await browser.evaluate(() => {
        const page = window as unknown as Window & {
          loseAtlas: WEBGL_lose_context;
          liveCanvas: Element;
        };
        page.liveCanvas = document.querySelector('[data-testid="race-canvas"]')!;
        page.loseAtlas.loseContext();
      });
      await wait('canvas');
      await browser.setViewport(MIN_MOBILE_VIEWPORT);
      await browser.evaluate(() =>
        (window as unknown as Window & { loseAtlas: WEBGL_lose_context }).loseAtlas.restoreContext()
      );
      await wait('webgl');
      expect(
        await browser.evaluate(
          () =>
            (window as unknown as Window & { liveCanvas: Element }).liveCanvas ===
            document.querySelector('[data-testid="race-canvas"]')
        )
      ).toBe(true);
      expect(browser.consoleErrors).toEqual([]);
      expect(browser.pageErrors).toEqual([]);
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
}, 45000);

it('boots the team pursuit with the 2D fallback if WebGL2 is not available', async () => {
  const server = await startViteServer('auto');
  try {
    const browser = await launchCdpBrowser({ viewport: MIN_MOBILE_VIEWPORT });
    try {
      await browser.goto(server.url, 300);
      await configureRaceSetup(browser, { distance: 'team_pursuit' });
      await browser.evaluate(() => {
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (
          this: HTMLCanvasElement,
          ...args: unknown[]
        ) {
          return args[0] === 'webgl2' ? null : Reflect.apply(original, this, args);
        } as typeof original;
      });
      await startRace(browser, true);
      await browser.waitForSelector('canvas[data-skater-renderer="canvas"]', 10000);
      expect(
        (await browser.captureCanvasPngBase64('[data-testid="race-canvas"]')).length
      ).toBeGreaterThan(5000);
      expect(browser.consoleErrors).toEqual([]);
      expect(browser.pageErrors).toEqual([]);
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
}, 45000);
