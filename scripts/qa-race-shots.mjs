import path from 'node:path';
import {
  DESKTOP_VIEWPORT,
  MOBILE_VIEWPORT,
  launchCdpBrowser,
  sleep,
  startViteServer,
} from '../e2e-tests/helpers/cdp-browser.ts';

const prefix = process.argv[2] || 'after';
const outDir =
  process.argv[3] ||
  'C:\\Users\\shiaa.INVEST\\.gemini\\antigravity\\brain\\dfbe73e5-b055-40b7-9d22-ad7732d064e7\\world3d';
const worldQuery = process.argv[4] === 'adaptive' ? '' : '&world3d=1';

const shots = [];

async function inspectCanvas(browser) {
  return browser.evaluate(() => {
    const el = document.querySelector('[data-testid="race-canvas"]');
    return {
      skaterRenderer: el?.getAttribute('data-skater-renderer') ?? null,
      worldRenderer: el?.getAttribute('data-world-renderer') ?? null,
      width: el?.clientWidth ?? null,
      height: el?.clientHeight ?? null,
      timer: document.querySelector('[data-testid="race-timer"]')?.textContent?.trim() ?? null,
    };
  });
}

const server = await startViteServer('preview-vk');
const browser = await launchCdpBrowser({ viewport: DESKTOP_VIEWPORT });

try {
  // 1. Desktop outdoor (Vologda Lokomotiv — default home rink)
  await browser.goto(`${server.url}?platform=vk&vk_language=ru${worldQuery}`, 500);
  await browser.waitForSelector('[data-testid="btn-start-race"]', 5000);
  await browser.clickSelector('[data-testid="btn-start-race"]');
  await sleep(6800);
  const vologdaDesktopPath = path.join(outDir, `${prefix}_desktop_vologda.png`);
  await browser.captureScreenshot(vologdaDesktopPath);
  shots.push({ name: 'desktop_vologda', file: vologdaDesktopPath, ...(await inspectCanvas(browser)) });

  const turnDeadline = Date.now() + 25000;
  let turnReached = false;
  while (Date.now() < turnDeadline) {
    turnReached = await browser.evaluate(
      () => document.querySelector('[data-testid="track-progress"]')?.dataset.segment === 'curve'
    );
    if (turnReached) break;
    await sleep(250);
  }
  const vologdaTurnPath = path.join(outDir, `${prefix}_desktop_vologda_turn.png`);
  await browser.captureScreenshot(vologdaTurnPath);
  shots.push({
    name: 'desktop_vologda_turn',
    file: vologdaTurnPath,
    turnReached,
    ...(await inspectCanvas(browser)),
  });

  // 2. Desktop indoor (Kolomna Center)
  await browser.goto(`${server.url}?platform=vk&vk_language=ru${worldQuery}`, 500);
  await browser.clickSelector('[data-testid="btn-open-setup"]');
  await sleep(150);
  await browser.clickSelector('[data-testid="distance-btn-500m"]');
  await sleep(250);
  const patched = await browser.evaluate(() => {
    const key = 'yandex_game_save:career';
    const raw = localStorage.getItem(key);
    if (!raw) return false;
    const env = JSON.parse(raw);
    const unlocked = Array.isArray(env.payload?.unlockedStadiumIds)
      ? env.payload.unlockedStadiumIds
      : ['yard_sshor', 'vologda_lokomotiv'];
    if (!unlocked.includes('kolomna_center')) unlocked.push('kolomna_center');
    env.payload.unlockedStadiumIds = unlocked;
    env.payload.selectedStadiumId = 'kolomna_center';
    env.updatedAt = Date.now() + 1000;
    localStorage.setItem(key, JSON.stringify(env));
    return true;
  });
  await browser.reload(500);
  await browser.waitForSelector('[data-testid="btn-start-race"]', 5000);
  await browser.clickSelector('[data-testid="btn-start-race"]');
  await sleep(6800);
  const kolomnaPath = path.join(outDir, `${prefix}_desktop_kolomna.png`);
  await browser.captureScreenshot(kolomnaPath);
  shots.push({
    name: 'desktop_kolomna',
    file: kolomnaPath,
    careerPatched: patched,
    ...(await inspectCanvas(browser)),
  });

  // 3. Mobile portrait outdoor (Vologda Lokomotiv)
  await browser.setViewport(MOBILE_VIEWPORT);
  await browser.evaluate(() => localStorage.clear());
  await browser.goto(`${server.url}?platform=vk&vk_language=ru${worldQuery}`, 500);
  await browser.waitForSelector('[data-testid="btn-start-race"]', 5000);
  await browser.clickSelector('[data-testid="btn-start-race"]');
  await sleep(6800);
  const mobilePath = path.join(outDir, `${prefix}_mobile_vologda.png`);
  await browser.captureScreenshot(mobilePath);
  shots.push({ name: 'mobile_vologda', file: mobilePath, ...(await inspectCanvas(browser)) });

  console.log(
    JSON.stringify(
      {
        prefix,
        shots,
        consoleErrors: browser.consoleErrors,
        pageErrors: browser.pageErrors,
        failedRequests: browser.failedRequests,
      },
      null,
      2
    )
  );
  if (
    browser.consoleErrors.length > 0 ||
    browser.pageErrors.length > 0 ||
    browser.failedRequests.length > 0
  ) {
    process.exitCode = 1;
  }
} finally {
  await browser.close();
  await server.close();
}
