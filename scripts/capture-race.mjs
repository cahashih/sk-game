// Capture the built game, including HUD, using real controls and a fixed animation clock.
// Prerequisites are shared with capture-studio.mjs. No change to platform saves or SDK.
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { preview } from 'vite';
const require = createRequire(resolve(process.env.STUDIO_TOOLS ?? '.', 'package.json'));
const { chromium } = require('playwright-core');
const fps = 30;
const dest = resolve('studio-dist');
await mkdir(dest, { recursive: true });
const browser = await chromium.launch({
  ...(process.env.STUDIO_CHROME
    ? { executablePath: process.env.STUDIO_CHROME }
    : { channel: 'chrome' }),
  headless: true,
  args: ['--disable-background-timer-throttling'],
});
const errors = [];
async function segment(url, distance, seconds, pipe) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'ru-RU' });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text());
  });
  try {
    await page.goto(url + '?lang=ru');
    await page.locator('[data-testid=btn-quick-race], [data-testid=btn-start-race]').first().waitFor();
    if (!(await page.locator('[data-testid=btn-start-race]').count()))
      await page.locator('[data-testid=btn-quick-race]').click();
    for (const [id, value] of [
      ['select-distance', distance],
      ['select-camera-mode', distance === '500m' ? 'auto' : 'ice_level'],
    ]) {
      await page
        .locator('[data-testid=' + id + ']')
        .first()
        .evaluate((el, val) => {
          Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, val);
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }, value);
    }
    await page.evaluate((fps) => {
      const queue = new Map();
      let next = 0,
        now = performance.now(),
        last = 0,
        crossed = false,
        start;
      window.requestAnimationFrame = (fn) => {
        queue.set(++next, fn);
        return next;
      };
      window.cancelAnimationFrame = (id) => queue.delete(id);
      const get = (id) => document.querySelector('[data-testid=' + id + ']');
      const key = (code) => window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
      window.frame = (i) => {
        const phase = get('race-phase')?.dataset.phase;
        if (phase === 'running') {
          start ??= now;
          const bar = get('rhythm-bar')?.dataset;
          const crossing = get('crossover-corridor')?.dataset.active === 'true';
          if (crossing && !crossed) key('KeyX');
          crossed = crossing;
          if (
            now - start >= 200 &&
            now - last > 310 &&
            (!last || (bar && Math.abs(bar.cursor - bar.windowCenter) < bar.windowHalf * 0.55))
          ) {
            key('Space');
            last = now;
          }
        }
        if (i === 90 || i === 225) get('btn-race-camera').click();
        if (i === 275) key('Digit3');
        const batch = [...queue.values()];
        queue.clear();
        now += 1000 / fps;
        for (const fn of batch) fn(now);
        return { phase, renderer: get('race-canvas')?.dataset.skaterRenderer };
      };
      get('btn-start-race').click();
    }, fps);
    let status;
    for (let n = 0; n < 550; n++) {
      status = await page.evaluate(() => window.frame(-1));
      if (status.phase === 'ready' && status.renderer) break;
      await page.waitForTimeout(9);
    }
    if (status.renderer !== 'webgl' || status.phase !== 'ready')
      throw new Error('Race initialization: ' + JSON.stringify(status) + ' ' + errors.join(' '));
    for (let i = 0; i < seconds * fps; i++) {
      const state = await page.evaluate((i) => window.frame(i), i);
      if (state.renderer !== 'webgl' || errors.length)
        throw new Error(errors.join(' ') || 'Renderer lost');
      const jpeg = await page.screenshot({ type: 'jpeg', quality: 94 });
      if (!pipe.write(jpeg)) await once(pipe, 'drain');
    }
    console.log(distance, seconds + 's');
  } finally {
    await page.close();
  }
}
let server;
try {
  server = await preview({
    configFile: false,
    root: process.cwd(),
    build: { outDir: 'dist-vk' },
    preview: { host: '127.0.0.1', port: 5271 },
  });
  const file = resolve(dest, 'gameplay-3d.mp4');
  const encoder = spawn(
    process.env.STUDIO_FFMPEG ?? 'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-f',
      'image2pipe',
      '-c:v',
      'mjpeg',
      '-framerate',
      String(fps),
      '-i',
      'pipe:0',
      '-an',
      '-vcodec',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '16',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      file,
    ],
    { stdio: ['pipe', 'ignore', 'inherit'], windowsHide: true }
  );
  await once(encoder, 'spawn');
  const done = once(encoder, 'close');
  try {
    await segment(server.resolvedUrls.local[0], '500m', 14, encoder.stdin);
    await segment(server.resolvedUrls.local[0], 'mass_start', 5, encoder.stdin);
  } finally {
    encoder.stdin.end();
    if ((await done)[0] !== 0) throw new Error('Video encoding failed');
  }
  console.log(file);
} finally {
  server?.httpServer.closeAllConnections();
  server?.httpServer.close();
  await browser.close();
}
