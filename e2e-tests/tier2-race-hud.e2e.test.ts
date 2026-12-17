import { expect, it } from 'vitest';
import {
  DESKTOP_VIEWPORT,
  MIN_MOBILE_VIEWPORT,
  launchCdpBrowser,
  startViteServer,
} from './helpers/cdp-browser';
import { configureRaceSetup, startRace } from './helpers/raceDriver';

it('switches the HUD during a pause, keeps controls separate and remembers the selection', async () => {
  const server = await startViteServer('auto');
  try {
    const browser = await launchCdpBrowser({ viewport: MIN_MOBILE_VIEWPORT });
    try {
      const open = async () => {
        await browser.goto(server.url, 300);
        await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });
        await startRace(browser);
      };
      const click = (id: string) => browser.clickSelector('[data-testid="' + id + '"]');
      await open();
      await browser.waitForSelector('.race-hud[data-layout="tv"]');
      for (const id of ['tv', 'deck', 'focus']) {
        await click('btn-race-pause');
        await browser.waitForSelector('[data-testid="race-pause-overlay"]');
        await click('hud-layout-' + id);
        await browser.waitForSelector('[data-testid="hud-layout-' + id + '"][aria-pressed=true]');
        await click('btn-race-resume');
        await browser.waitForSelector('.race-hud[data-layout="' + id + '"]');
        for (const viewport of [DESKTOP_VIEWPORT, MIN_MOBILE_VIEWPORT]) {
          await browser.setViewport(viewport);
          const issues = await browser.evaluate(() => {
            const out: string[] = [];
            const targets = Array.from(document.querySelectorAll('.race-hud button,.race-panel'));
            if (targets.length !== 10) out.push('Missing control');
            for (const [i, target] of targets.entries()) {
              const box = target.getBoundingClientRect();
              if (
                !box.width ||
                !box.height ||
                box.left < 0 ||
                box.top < 0 ||
                box.bottom > innerHeight ||
                box.right > innerWidth
              )
                out.push(target.className);
              for (const other of targets.slice(i + 1)) {
                const b = other.getBoundingClientRect();
                if (
                  Math.min(box.right, b.right) > Math.max(box.left, b.left) + 1 &&
                  Math.min(box.bottom, b.bottom) > Math.max(box.top, b.top) + 1
                )
                  out.push(target.className + ' / ' + other.className);
              }
            }
            return out;
          });
          expect(issues).toEqual([]);
        }
      }
      await open();
      await browser.waitForSelector('.race-hud[data-layout="focus"]');
      expect(browser.consoleErrors).toEqual([]);
      expect(browser.pageErrors).toEqual([]);
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
}, 45000);
