import { expect, it } from 'vitest';
import {
  DESKTOP_VIEWPORT,
  FULL_HD_VIEWPORT,
  MOBILE_VIEWPORT,
  MIN_MOBILE_VIEWPORT,
  launchCdpBrowser,
  startViteServer,
} from './helpers/cdp-browser';

it('fits six models per category, compares for free and keeps the selected boot after reload', async () => {
  const server = await startViteServer('auto');
  try {
    const browser = await launchCdpBrowser({ viewport: MOBILE_VIEWPORT });
    try {
      const click = (id: string) => browser.clickSelector('[data-testid="' + id + '"]');
      const wait = (id: string) => browser.waitForSelector('[data-testid="' + id + '"]');
      await browser.goto(server.url + '?lang=ru', 300);
      await click('nav-workshop');
      await wait('gear-compare-next');
      for (const size of [
        MOBILE_VIEWPORT,
        DESKTOP_VIEWPORT,
        FULL_HD_VIEWPORT,
        MIN_MOBILE_VIEWPORT,
      ]) {
        await browser.setViewport(size);
        for (const slot of ['blades', 'suit', 'visor', 'boots']) {
          await click('workshop-tab-' + slot);
          await browser.waitForSelector('[data-testid^="gear-item-' + slot + '_"]');
          const result = await browser.evaluate(async () => {
            await document.fonts.ready;
            const photos = Array.from(
              document.querySelectorAll<HTMLImageElement>('.gear-card__art')
            );
            await Promise.all(photos.map((img) => img.decode()));
            const gallery = document.querySelector('.gear-grid')!.getBoundingClientRect();
            const preview = document.querySelector('.work-feature')!.getBoundingClientRect();
            const overlap = gallery.left < preview.right && gallery.top < preview.bottom;
            return [
              photos.length,
              new Set(photos.map((img) => img.currentSrc)).size,
              overlap,
              document.documentElement.scrollWidth > innerWidth,
            ];
          });
          expect(result, slot + ' @ ' + size.width).toEqual([6, 6, false, false]);
        }
      }
      await click('gear-compare-next');
      await wait('gear-return');
      const current = () =>
        browser.evaluate(() => document.querySelector('.gear-card.is-equipped')?.id);
      expect(await current()).toBe('gear-boots_t1_club');
      expect(
        await browser.evaluate(
          () => document.querySelector('[data-stat=curveGripBonus] b')?.textContent
        )
      ).toContain('3,5%');
      await click('gear-return');
      await click('buy-gear-boots_t2_arc');
      await wait('equip-gear-boots_t1_club');
      expect(await current()).toBe('gear-boots_t2_arc');
      await browser.reload(300);
      await click('nav-workshop');
      await wait('equip-gear-boots_t1_club');
      expect(await current()).toBe('gear-boots_t2_arc');
      expect(browser.pageErrors).toEqual([]);
      expect(browser.consoleErrors).toEqual([]);
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
}, 45000);
