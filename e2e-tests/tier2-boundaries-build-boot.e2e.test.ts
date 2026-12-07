import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  assertProductionReactBundle,
  assertVkCompliance,
  assertYandexCompliance,
  DIST_VK_DIR,
  DIST_YANDEX_DIR,
  ensureBuildsExist,
  findReleaseZip,
  inspectBuildDirectory,
  inspectZipArchive,
} from './helpers/bundle-inspector';
import {
  DESKTOP_VIEWPORT,
  FULL_HD_VIEWPORT,
  launchCdpBrowser,
  MIN_MOBILE_VIEWPORT,
  MOBILE_VIEWPORT,
  NARROW_DESKTOP_VIEWPORT,
  sleep,
  startViteServer,
  type CdpBrowserHandle,
  type ViteServerHandle,
} from './helpers/cdp-browser';
import { configureRaceSetup, startRace } from './helpers/raceDriver';

function boxesOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number }
): boolean {
  return !(
    a.x + a.width <= b.x + 1 ||
    b.x + b.width <= a.x + 1 ||
    a.y + a.height <= b.y + 1 ||
    b.y + b.height <= a.y + 1
  );
}

describe('Tier 2 — Build & Viewport Guardrail Boundaries (F1, F2)', () => {
  describe('F1: Build & Packaging Boundaries', () => {
    it('T2-F1-01: dist-vk/ is strictly free of YaGames globals and /sdk.js references', async () => {
      await ensureBuildsExist('vk');
      const report = inspectBuildDirectory(DIST_VK_DIR);

      const html = report.readTextEntry('index.html');
      expect(html).not.toContain('YaGames');
      expect(html).not.toContain('/sdk.js');

      for (const entry of report.entries) {
        if (!entry.isDirectory && /\.(?:js|mjs)$/i.test(entry.name)) {
          const js = report.readTextEntry(entry.name);
          expect(js, `Found YaGames in ${entry.name}`).not.toContain('YaGames');
          expect(js, `Found /sdk.js in ${entry.name}`).not.toMatch(/["']\/sdk\.js["']/);
        }
      }
      expect(assertVkCompliance(report)).toEqual([]);
    }, 120_000);

    it('T2-F1-02: dist/ does NOT bundle sdk.js while index.html references /sdk.js', async () => {
      await ensureBuildsExist('yandex');
      const report = inspectBuildDirectory(DIST_YANDEX_DIR);

      expect(report.hasSdkJs).toBe(false);
      expect(assertYandexCompliance(report)).toEqual([]);
    }, 120_000);

    it('T2-F1-03: No external HTTPS CDN dependencies block offline runtime boot', async () => {
      await ensureBuildsExist('yandex');
      const server = await startViteServer('preview');
      const browser = await launchCdpBrowser({ viewport: DESKTOP_VIEWPORT });
      try {
        await browser.setBlockedUrls(['https://*']);
        await browser.goto(server.url, 600);

        expect(browser.failedRequests).toEqual([]);
        expect(browser.consoleErrors).toEqual([]);
        expect(browser.pageErrors).toEqual([]);
      } finally {
        await browser.close();
        await server.close();
      }
    });

    it('T2-F1-04: Both VK and Yandex release ZIP archives have index.html strictly at root with no wrapper folder or dev React', async () => {
      await ensureBuildsExist('both');

      for (const platform of ['vk', 'yandex'] as const) {
        const zipPath = findReleaseZip(platform);
        const zipReport = inspectZipArchive(zipPath);

        expect(zipReport.hasRootIndexHtml, `${platform} zip missing root index.html`).toBe(true);
        expect(zipReport.entries.some((e) => e.name.startsWith('dist-vk/'))).toBe(false);
        expect(zipReport.entries.some((e) => e.name.startsWith('dist/'))).toBe(false);
        expect(zipReport.invalidPaths).toEqual([]);
        expect(assertProductionReactBundle(zipReport)).toEqual([]);
      }
    }, 120_000);

    it('T2-F1-05: Missing /sdk.js or absent YaGames global boots cleanly in mock mode', async () => {
      await ensureBuildsExist('yandex');
      const server = await startViteServer('preview');
      const browser = await launchCdpBrowser({ viewport: DESKTOP_VIEWPORT });
      try {
        await browser.setBlockedUrls(['*/sdk.js']);
        await browser.goto(server.url, 500);

        const cta = await browser.waitForSelector(
          ['[data-testid="btn-quick-race"]', '[data-testid="app-root"]'],
          8000
        );
        expect(cta).toBeTruthy();
        expect(browser.pageErrors).toEqual([]);
      } finally {
        await browser.close();
        await server.close();
      }
    }, 120_000);
  });

  describe('F2: Viewport, Input & Guardrail Boundaries', () => {
    let server: ViteServerHandle;
    let browser: CdpBrowserHandle;

    beforeAll(async () => {
      server = await startViteServer('auto');
      browser = await launchCdpBrowser({ viewport: MIN_MOBILE_VIEWPORT });
    });

    afterAll(async () => {
      await browser?.close();
      await server?.close();
    });

    it('T2-F2-01: Minimum mobile portrait 360x640 has zero overflow and non-overlapping race controls', async () => {
      browser.clearDiagnostics();
      await browser.setViewport(MIN_MOBILE_VIEWPORT);
      await browser.goto(server.url, 350);

      const layoutMenu = await browser.checkLayoutAndInputLocks();
      expect(layoutMenu.scrollWidth).toBeLessThanOrEqual(360);

      await configureRaceSetup(browser, {
        distance: '500m',
        trackLengthPreset: 400,
        useTouch: true,
      });
      await startRace(browser, true);

      const layoutRace = await browser.checkLayoutAndInputLocks('[data-testid="race-canvas"]');
      expect(layoutRace.scrollWidth).toBeLessThanOrEqual(360);

      const boxPush = await browser.getBoundingBox(['[data-testid="btn-rhythm-push"]']);
      const boxSwap = await browser.getBoundingBox(['[data-testid="btn-lane-swap"]']);
      const boxEco = await browser.getBoundingBox(['[data-testid="pace-btn-eco"]']);
      expect(boxPush, 'Missing btn-rhythm-push bounding box').not.toBeNull();
      expect(boxSwap, 'Missing btn-lane-swap bounding box').not.toBeNull();
      expect(boxEco, 'Missing pace-btn-eco bounding box').not.toBeNull();
      expect(boxesOverlap(boxPush!, boxSwap!)).toBe(false);
      expect(boxesOverlap(boxPush!, boxEco!)).toBe(false);
      expect(browser.pageErrors).toEqual([]);
    });

    it('T2-F2-02: Full HD 1920x1080 and narrow 1024x600 desktop viewports scale cleanly without clipping', async () => {
      for (const vp of [FULL_HD_VIEWPORT, NARROW_DESKTOP_VIEWPORT]) {
        await browser.setViewport(vp);
        await browser.goto(server.url, 350);
        const layout = await browser.checkLayoutAndInputLocks();
        expect(layout.scrollWidth).toBeLessThanOrEqual(vp.width);

        const ctaBox = await browser.getBoundingBox(['[data-testid="btn-quick-race"]']);
        expect(ctaBox).toBeTruthy();
        expect(ctaBox!.x + ctaBox!.width).toBeLessThanOrEqual(vp.width);
        expect(ctaBox!.y + ctaBox!.height).toBeLessThanOrEqual(vp.height);
      }
    });

    it('T2-F2-03: Rapid double-click on Start Race CTA within 50ms launches a single clean race session', async () => {
      await browser.setViewport(DESKTOP_VIEWPORT);
      await browser.goto(server.url, 350);
      await configureRaceSetup(browser, { distance: '500m', trackLengthPreset: 400 });

      const box = await browser.getBoundingBox(['[data-testid="btn-start-race"]']);
      expect(box).toBeTruthy();
      const cx = box!.x + box!.width / 2;
      const cy = box!.y + box!.height / 2;

      await browser.clickPoint(cx, cy);
      await sleep(30);
      await browser.clickPoint(cx, cy);
      await sleep(300);

      const canvasCount = await browser.evaluate<number>(
        () => document.querySelectorAll('[data-testid="race-canvas"], canvas').length
      );
      expect(canvasCount).toBe(1);
      expect(browser.pageErrors).toEqual([]);
    });

    it('T2-F2-04: Mid-race viewport rotation 390x844 <-> 844x390 adapts HUD and keeps non-zero canvas', async () => {
      await browser.setViewport(MOBILE_VIEWPORT);
      await browser.goto(server.url, 350);
      await configureRaceSetup(browser, {
        distance: '500m',
        trackLengthPreset: 400,
        useTouch: true,
      });
      await startRace(browser, true);

      await browser.setViewport({
        width: 844,
        height: 390,
        mobile: true,
        deviceScaleFactor: 2,
      });
      await sleep(250);

      const landscapeBox = await browser.getBoundingBox(['[data-testid="race-canvas"]']);
      expect(landscapeBox).toBeTruthy();
      expect(landscapeBox!.width).toBeGreaterThan(200);
      expect(landscapeBox!.height).toBeGreaterThan(100);

      await browser.setViewport(MOBILE_VIEWPORT);
      await sleep(250);
      const portraitBox = await browser.getBoundingBox(['[data-testid="race-canvas"]']);
      expect(portraitBox!.width).toBeGreaterThan(200);
      expect(browser.pageErrors).toEqual([]);
    });

    it('T2-F2-05: Drag selection across HUD & stadium images produces empty selection and blocks contextmenu', async () => {
      await browser.setViewport(DESKTOP_VIEWPORT);
      await browser.goto(server.url, 350);

      await browser.clickResilient(['[data-testid="nav-stadiums"]'], /Стадионы|Stadiums/i);
      await sleep(200);

      await browser.dragPoints(
        [
          { x: 100, y: 120 },
          { x: 400, y: 260 },
          { x: 700, y: 420 },
        ],
        20
      );

      const selectedText = await browser.evaluate<string>(
        () => window.getSelection()?.toString() ?? ''
      );
      expect(selectedText).toBe('');

      const nonDraggable = await browser.evaluate<boolean>(() =>
        Array.from(document.querySelectorAll('img')).every((img) => img.draggable === false)
      );
      expect(nonDraggable).toBe(true);

      const ctx = await browser.dispatchContextMenu('[data-testid="app-root"]');
      expect(ctx.defaultPrevented).toBe(true);
    });
  });
});
