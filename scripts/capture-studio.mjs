// Optional recording tool. Neither Playwright nor FFmpeg is a game dependency.
// See docs/SKATER_3D.md for prerequisites and the exact shot list.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const folder = resolve(process.argv[2] ?? 'studio-dist');
const require = createRequire(resolve(process.env.STUDIO_TOOLS ?? '.', 'package.json'));
const { chromium } = require('playwright-core');
const fps = 30;
const previous = process.argv[3];
const technique = !!previous && process.argv[4] === '--technique';
// Cut on a shared stride clock. Settle each new camera while motion is
// paused so that both versions show the same phase, including in sprint.
const settleSteps = 40;
const settleMs = 50;
const cuts = [
  { start: 0, view: 'front', mode: 'glide' },
  { start: 150, view: 'back', mode: 'glide' },
  { start: 240, view: 'side', mode: 'glide' },
  { start: 315, view: 'front', mode: 'sprint' },
];
const labels = JSON.parse(
  await readFile(new URL('../src/locales/studio.json', import.meta.url), 'utf8')
).ru;
const shots = previous
  ? {
      0: ['[data-rate="0.5"]'],
      180: ['[data-view=front]'],
      300: ['[data-view=diagonal]', '[data-rate="1"]'],
    }
  : {
      0: ['[data-rate="0.5"]'],
      90: ['[data-view=back]', '[data-mode=bend]'],
      183: ['[data-view=front]'],
      265: ['[data-mode=sprint]', '[data-view=side]'],
      350: ['[data-view=diagonal]', '[data-rate="1"]'],
    };
const browser = await chromium.launch({
  ...(process.env.STUDIO_CHROME
    ? { executablePath: process.env.STUDIO_CHROME }
    : { channel: 'chrome' }),
  headless: true,
  args: ['--disable-background-timer-throttling'],
});

const errors = [];
async function openStudio(file) {
  const page = await browser.newPage({
    viewport: previous ? { width: 720, height: 810 } : { width: 1280, height: 720 },
  });
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.context().setOffline(true);
  // Advance the page's actual render loop once per video frame. The first
  // draw happens on demand, so the first frame always has the same phase.
  await page.addInitScript(() => {
    let next = 0;
    const queue = new Map();
    window.requestAnimationFrame = (fn) => {
      queue.set(++next, fn);
      return next;
    };
    window.cancelAnimationFrame = (id) => queue.delete(id);
    window.stepVideoFrame = (time) => {
      const callbacks = [...queue.values()];
      queue.clear();
      if (!callbacks.length) throw new Error('No animation frame scheduled');
      callbacks.forEach((fn) => fn(time));
    };
  });
  const url = pathToFileURL(file);
  url.searchParams.set('lang', 'ru');
  await page.goto(url.href);
  await page.waitForFunction(() => !!document.querySelector('#pause, [role=alert]'), null, {
    polling: 100,
    timeout: 15000,
  });
  if (!(await page.locator('#pause').count())) throw new Error(errors.join('\n') || 'No WebGL 2 scene');

  if (previous && !technique) {
    // Settle both cameras at the back before starting the shared clock.
    await page.evaluate(() => {
      document.querySelector('#pause').click();
      document.querySelector('[data-view=back]').click();
      for (let i = 0; i <= 48; i++) window.stepVideoFrame(1000 + i * 50);
      document.querySelector('#pause').click();
    });
  }
  return page;
}

async function frame(page, i, panel) {
  const shot = technique ? cuts.findLast((s) => i >= s.start) : null;
  const cut = shot?.start === i;
  const caption = shot
    ? [labels[shot.mode], labels[shot.view], '0,5×']
    : [i < 180 ? labels.back : i < 300 ? labels.front : labels.diagonal, i < 300 ? '0,5×' : '1×'];
  return page.evaluate(
    ({ buttons, time, stamp, settle, steps, dt }) => {
      const click = (selector) => document.querySelector(selector).click();
      if (settle) click('#pause');
      buttons.forEach(click);
      if (settle) {
        for (let n = steps; n >= 0; n--) window.stepVideoFrame(time - settle - n * dt);
        click('#pause');
      }
      window.stepVideoFrame(time);
      // Read inside this task, before WebGL discards its back buffer.
      const scene = document.querySelector('canvas');
      if (!stamp) return scene.toDataURL('image/jpeg', 0.94).split(',')[1];
      const canvas = (window.comparisonCanvas ??= document.createElement('canvas'));
      canvas.width = scene.width;
      canvas.height = scene.height;
      const ctx = canvas.getContext('2d');
      const cx = canvas.width / 2;
      ctx.drawImage(scene, 0, 0);
      ctx.fillStyle = '#0a2947';
      ctx.fillRect(0, 0, 2, canvas.height);
      function badge(label, y, color, font, height) {
        ctx.font = font;
        const w = Math.ceil(ctx.measureText(label).width) + 52;
        ctx.beginPath();
        ctx.roundRect(cx - w / 2, y - height / 2, w, height, height / 2);
        ctx.fillStyle = '#041d39e8';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#a4d5f780';
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'center';
        ctx.fillText(label, cx, y);
      }
      badge(stamp.title, 54, stamp.color, 'italic 900 29px Segoe UI, sans-serif', 52);
      badge(stamp.caption, canvas.height - 57, '#ffffff', 'bold 20px Segoe UI, sans-serif', 46);
      return canvas.toDataURL('image/jpeg', 0.95).split(',')[1];
    },
    {
      buttons: cut
        ? ['[data-rate="0.5"]', '[data-view=' + shot.view + ']', '[data-mode=' + shot.mode + ']']
        : technique
          ? []
          : (shots[i] ?? []),
      settle: cut ? 1000 / fps : 0,
      steps: settleSteps,
      dt: settleMs,
      time:
        (previous ? 3400 : 1000) +
        (1000 * i) / fps +
        (technique ? (settleSteps + 1) * settleMs * cuts.filter((s) => s.start <= i).length : 0),
      stamp: previous
        ? {
            title: panel ? labels.after : labels.before,
            color: panel ? '#58feef' : '#f1f5ff',
            caption: caption.join('   ·   '),
          }
        : null,
    }
  );
}

try {
  const pages = [];
  if (previous) pages.push(await openStudio(resolve(previous)));
  pages.push(await openStudio(resolve(folder, 'skater-3d.html')));
  const target = resolve(
    folder,
    technique ? 'technique-comparison.mp4' : previous ? 'straight-comparison.mp4' : 'skater-3d.mp4'
  );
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
      String(fps * pages.length),
      '-i',
      'pipe:0',
      '-an',
      // Each pair of consecutive input frames is one comparison frame.
      ...(previous ? ['-vf', 'tile=2x1'] : []),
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
      target,
    ],
    { stdio: ['pipe', 'ignore', 'inherit'], windowsHide: true }
  );
  await once(encoder, 'spawn');
  const done = once(encoder, 'close');
  encoder.stdin.on('error', (err) => errors.push(err.message));
  try {
    for (let i = 0; i < 14 * fps; i++) {
      const frames = await Promise.all(pages.map((page, panel) => frame(page, i, panel)));
      for (const jpeg of frames) {
        if (errors.length || encoder.stdin.destroyed)
          throw new Error(errors.join('\n') || 'Encoder exited');
        if (!encoder.stdin.write(Buffer.from(jpeg, 'base64'))) {
          await Promise.race([once(encoder.stdin, 'drain'), done]);
        }
      }
    }
  } finally {
    encoder.stdin.end();
    const [exitCode] = await done;
    if (exitCode !== 0) throw new Error('FFmpeg failed with exit code ' + exitCode);
  }
  console.log(target);
} finally {
  await browser.close();
}
