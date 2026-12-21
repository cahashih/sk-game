import { expect, it } from 'vitest';
import {
  DESKTOP_VIEWPORT,
  FULL_HD_VIEWPORT,
  MIN_MOBILE_VIEWPORT,
  MOBILE_VIEWPORT,
  launchCdpBrowser,
  startViteServer,
} from './helpers/cdp-browser';

it('keeps the hub usable when changing category, event, screen size and orientation', async () => {
  const server = await startViteServer('auto');
  try {
    const browser = await launchCdpBrowser({ viewport: MOBILE_VIEWPORT });
    try {
      await browser.goto(server.url + '?lang=ru', 300);
      const click = (id: string) => browser.clickSelector('[data-testid="' + id + '"]');
      const inspect = () =>
        browser.evaluate(async () => {
          await document.fonts.ready;
          const hero = document.querySelector<HTMLImageElement>('[data-testid=hub-hero-img]')!;
          const bg = document.querySelector<HTMLImageElement>('.hub__bg')!;
          const icon = document.querySelector<HTMLImageElement>('[data-testid=nav-career] img')!;
          await Promise.all([hero.decode(), icon.decode()]);
          const issues: string[] = [];
          const portrait = matchMedia('(orientation:portrait)').matches;
          if (document.documentElement.scrollWidth > innerWidth) issues.push('horizontal overflow');
          if (!portrait) await bg.decode();
          const heroBox = hero.getBoundingClientRect();
          const entryBox = document.querySelector('.hub-entry')!.getBoundingClientRect();
          const top = document.querySelector('.hub-top')!.getBoundingClientRect();
          if (
            heroBox.top + heroBox.height * 0.08 < top.bottom ||
            (!portrait && heroBox.bottom > innerHeight) ||
            (portrait && heroBox.bottom > entryBox.top + 8)
          )
            issues.push('obscured athlete');
          const controls = Array.from(
            document.querySelectorAll<HTMLButtonElement>('.hub button[data-testid]')
          ).filter((b) => b.offsetWidth && b.offsetHeight);
          for (const id of [
            'nav-events',
            'nav-stadiums',
            'nav-coaches',
            'nav-workshop',
            'nav-evsk',
            'nav-career',
            'hub-rank-shield',
            'nav-shop',
            'nav-leaderboards',
            'hub-settings-btn',
            'audio-mute-btn',
            'hub-gear-slot-blades',
            'hub-gear-slot-boots',
            'hub-gear-slot-suit',
            'hub-gear-slot-visor',
            'hub-tab-regular',
            'hub-tab-event',
            'btn-open-setup',
            'btn-start-race',
          ]) {
            if (!controls.some((b) => b.dataset.testid === id)) issues.push('missing ' + id);
          }
          for (const [index, b] of controls.entries()) {
            const box = b.getBoundingClientRect();
            const hit = document.elementFromPoint(
              box.left + box.width / 2,
              box.top + box.height / 2
            );
            if (
              !b.contains(hit) ||
              box.left < 0 ||
              box.right > innerWidth ||
              box.bottom > innerHeight ||
              box.top < 0 ||
              b.scrollWidth > b.clientWidth + 1
            )
              issues.push(`${b.dataset.testid} is clipped or covered at ${innerWidth}×${innerHeight}`);
            for (const other of controls.slice(index + 1)) {
              const r = other.getBoundingClientRect();
              if (
                Math.min(box.right, r.right) > Math.max(box.left, r.left) + 1 &&
                Math.min(box.bottom, r.bottom) > Math.max(box.top, r.top) + 1
              )
                issues.push(b.dataset.testid + ' / ' + other.dataset.testid);
            }
          }
          return { issues, heroSrc: hero.currentSrc, bgSrc: bg.currentSrc };
        });
      await browser.waitForSelector('[data-testid=quick-hub]');
      const initial = await inspect();
      expect(initial.issues).toEqual([]);
      expect(initial.heroSrc).toContain('hero/men_0.webp');
      await click('btn-open-setup');
      await browser.waitForSelector('.modal-layer:not([hidden])');
      await click('category-btn-women');
      await click('distance-btn-team_pursuit');
      await click('btn-close-setup');
      await browser.waitForSelector('[data-testid=hub-exhibition-flag]');
      for (const size of [
        MOBILE_VIEWPORT,
        MIN_MOBILE_VIEWPORT,
        DESKTOP_VIEWPORT,
        FULL_HD_VIEWPORT,
        MIN_MOBILE_VIEWPORT,
      ]) {
        await browser.setViewport(size);
        const { issues, heroSrc, bgSrc } = await inspect();
        expect(issues).toEqual([]);
        expect(heroSrc).toContain('hero/women_0.webp');
        if (!size.mobile) expect(bgSrc).toContain('finish_ice.webp');
      }
      expect(browser.pageErrors).toEqual([]);
      expect(browser.consoleErrors).toEqual([]);
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
});
