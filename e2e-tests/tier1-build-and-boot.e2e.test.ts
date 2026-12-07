import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  assertDirectoryMatchesZip,
  assertProductionReactBundle,
  assertVkCompliance,
  assertYandexCompliance,
  DIST_VK_DIR,
  DIST_YANDEX_DIR,
  ensureBuildsExist,
  findReleaseZip,
  inspectBuildDirectory,
  inspectZipArchive,
  MAX_PORTFOLIO_BUNDLE_BYTES,
  runNpmCmd,
} from './helpers/bundle-inspector';
import {
  DESKTOP_VIEWPORT,
  launchCdpBrowser,
  MOBILE_VIEWPORT,
  sleep,
  startViteServer,
  type CdpBrowserHandle,
  type ViteServerHandle,
} from './helpers/cdp-browser';
import { openQuickRaceSetup, startRace } from './helpers/raceDriver';

describe('Tier 1 — Build, Bundle Compliance & Boot Guardrails (F1, F2)', () => {
  describe('F1: Build, Bundle Compliance & Moderation', () => {
    it('T1-F1-01: Typecheck and Yandex production build succeed with compliant dist/index.html', async () => {
      const typecheckRes = await runNpmCmd(['run', 'typecheck']);
      expect(typecheckRes.exitCode, typecheckRes.stderr || typecheckRes.stdout).toBe(0);

      const buildRes = await runNpmCmd(['run', 'build:yandex']);
      expect(buildRes.exitCode, buildRes.stderr || buildRes.stdout).toBe(0);

      expect(fs.existsSync(path.join(DIST_YANDEX_DIR, 'index.html'))).toBe(true);
      const yandexReport = inspectBuildDirectory(DIST_YANDEX_DIR);
      expect(assertYandexCompliance(yandexReport)).toEqual([]);
    }, 120_000);

    it('T1-F1-02: VK production build succeeds with dist-vk/index.html and strips YaGames and /sdk.js', async () => {
      const vkRes = await runNpmCmd(['run', 'build:vk']);
      expect(vkRes.exitCode, vkRes.stderr || vkRes.stdout).toBe(0);

      expect(fs.existsSync(path.join(DIST_VK_DIR, 'index.html'))).toBe(true);
      const inspection = inspectBuildDirectory(DIST_VK_DIR);
      const vkErrors = assertVkCompliance(inspection);
      expect(vkErrors).toEqual([]);
    }, 120_000);

    it('T1-F1-03: All filenames and relative paths in dist/ and dist-vk/ are strictly ASCII-safe', async () => {
      await ensureBuildsExist('both');

      const yandexReport = inspectBuildDirectory(DIST_YANDEX_DIR);
      const vkReport = inspectBuildDirectory(DIST_VK_DIR);

      expect(yandexReport.invalidPaths).toEqual([]);
      expect(vkReport.invalidPaths).toEqual([]);
      expect(yandexReport.entries.length).toBeGreaterThan(1);
      expect(vkReport.entries.length).toBeGreaterThan(1);
    }, 120_000);

    it('T1-F1-04: Unpacked bundles stay <= 20 MB and release/ contains compliant Yandex and VK .zip archives', async () => {
      await ensureBuildsExist('both');

      const yandexReport = inspectBuildDirectory(DIST_YANDEX_DIR);
      const vkReport = inspectBuildDirectory(DIST_VK_DIR);

      expect(yandexReport.totalUncompressedBytes).toBeLessThanOrEqual(
        MAX_PORTFOLIO_BUNDLE_BYTES
      );
      expect(vkReport.totalUncompressedBytes).toBeLessThanOrEqual(
        MAX_PORTFOLIO_BUNDLE_BYTES
      );
      expect(assertYandexCompliance(yandexReport)).toEqual([]);
      expect(assertVkCompliance(vkReport)).toEqual([]);

      const vkZipPath = findReleaseZip('vk');
      const vkZipReport = inspectZipArchive(vkZipPath);
      expect(assertVkCompliance(vkZipReport)).toEqual([]);

      const yandexZipPath = findReleaseZip('yandex');
      const yandexZipReport = inspectZipArchive(yandexZipPath);
      expect(assertYandexCompliance(yandexZipReport)).toEqual([]);
    }, 120_000);

    it('T1-F1-06: All 4 build targets contain production React only and dir/zip parity while Vitest keeps NODE_ENV=test', async () => {
      await ensureBuildsExist('both');

      const yandexDir = inspectBuildDirectory(DIST_YANDEX_DIR);
      const vkDir = inspectBuildDirectory(DIST_VK_DIR);
      const yandexZip = inspectZipArchive(findReleaseZip('yandex'));
      const vkZip = inspectZipArchive(findReleaseZip('vk'));

      expect(assertProductionReactBundle(yandexDir)).toEqual([]);
      expect(assertProductionReactBundle(vkDir)).toEqual([]);
      expect(assertProductionReactBundle(yandexZip)).toEqual([]);
      expect(assertProductionReactBundle(vkZip)).toEqual([]);

      expect(assertDirectoryMatchesZip(yandexDir, yandexZip)).toEqual([]);
      expect(assertDirectoryMatchesZip(vkDir, vkZip)).toEqual([]);

      expect(process.env.NODE_ENV).toBe('test');
    }, 120_000);

    it('T1-F1-05: Localhost /sdk.js stub serves 200 OK JavaScript with zero boot errors', async () => {
      await ensureBuildsExist('yandex');
      const server = await startViteServer('preview');
      const browser = await launchCdpBrowser({ viewport: DESKTOP_VIEWPORT });
      try {
        const resp = await fetch(`${server.url}sdk.js`);
        expect(resp.status).toBe(200);
        expect(resp.headers.get('content-type') ?? '').toMatch(/javascript/i);

        await browser.goto(server.url, 500);
        expect(browser.getSdkJsStatus()).toBe(200);
        expect(browser.consoleErrors).toEqual([]);
        expect(browser.pageErrors).toEqual([]);
        expect(browser.failedRequests).toEqual([]);
      } finally {
        await browser.close();
        await server.close();
      }
    });
  });

  describe('F2: Boot, Viewports, Time-to-Fun & Guardrails', () => {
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

    it('T1-F2-01: Desktop 16:9 (1280x720) boots cleanly with zero errors and no horizontal overflow', async () => {
      browser.clearDiagnostics();
      await browser.setViewport(DESKTOP_VIEWPORT);
      await browser.goto(server.url, 500);

      const cta = await browser.waitForSelector(
        ['[data-testid="btn-quick-race"]', '[data-testid="app-root"]'],
        8000,
        /Быстрый|Quick/i
      );
      expect(cta).toBeTruthy();

      const layout = await browser.checkLayoutAndInputLocks();
      expect(layout.scrollWidth).toBeLessThanOrEqual(1280);
      expect(browser.consoleErrors).toEqual([]);
      expect(browser.pageErrors).toEqual([]);
      expect(browser.failedRequests).toEqual([]);
    });

    it('T1-F2-02: Mobile 9:16 (390x844) portrait boots cleanly with touch enabled and no horizontal overflow', async () => {
      browser.clearDiagnostics();
      await browser.setViewport(MOBILE_VIEWPORT);
      await browser.goto(server.url, 500);

      const cta = await browser.waitForSelector(
        ['[data-testid="btn-quick-race"]', '[data-testid="app-root"]'],
        8000,
        /Быстрый|Quick/i
      );
      expect(cta).toBeTruthy();

      const layout = await browser.checkLayoutAndInputLocks();
      expect(layout.scrollWidth).toBeLessThanOrEqual(390);
      expect(browser.consoleErrors).toEqual([]);
      expect(browser.pageErrors).toEqual([]);
      expect(browser.failedRequests).toEqual([]);
    });

    it('T1-F2-03: Time-to-Fun from cold load to active race oval/start cue is <= 10s', async () => {
      const freshBrowser = await launchCdpBrowser({ viewport: DESKTOP_VIEWPORT });
      try {
        const t0 = performance.now();
        const readyMs = await freshBrowser.measureTimeToFun(
          server.url,
          ['[data-testid="btn-quick-race"]', '[data-testid="btn-start-race"]'],
          10_000
        );
        expect(readyMs).toBeLessThanOrEqual(10_000);

        await openQuickRaceSetup(freshBrowser);
        await startRace(freshBrowser);
        await freshBrowser.waitForSelector(['[data-testid="race-phase"]'], 5000);

        const totalTtf = performance.now() - t0;
        expect(totalTtf).toBeLessThanOrEqual(10_000);
        expect(freshBrowser.pageErrors).toEqual([]);
      } finally {
        await freshBrowser.close();
      }
    });

    it('T1-F2-04: Context menu and text selection are disabled on game surfaces', async () => {
      await browser.setViewport(DESKTOP_VIEWPORT);
      await browser.goto(server.url, 400);

      const menuCtx = await browser.dispatchContextMenu(
        '[data-testid="app-root"]'
      );
      expect(menuCtx.defaultPrevented).toBe(true);

      await openQuickRaceSetup(browser);
      await startRace(browser);

      const canvasCtx = await browser.dispatchContextMenu(
        '[data-testid="race-canvas"]'
      );
      expect(canvasCtx.defaultPrevented).toBe(true);

      const locks = await browser.checkLayoutAndInputLocks(
        '[data-testid="race-canvas"]'
      );
      expect(locks.userSelect).toBe('none');
    });

    it('T1-F2-05: Page scroll stays locked at 0 during Space/Arrow gameplay and touch-action is none', async () => {
      await browser.setViewport(MOBILE_VIEWPORT);
      await browser.goto(server.url, 400);
      await openQuickRaceSetup(browser, true);
      await startRace(browser, true);

      await browser.pressKey('Space');
      await browser.pressKey('ArrowDown');
      await browser.pressKey('ArrowUp');
      await sleep(150);

      const locks = await browser.checkLayoutAndInputLocks(
        '[data-testid="race-canvas"]'
      );
      expect(locks.scrollY).toBe(0);
      expect(locks.touchAction).toBe('none');
    });
  });
});
