import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');
const VITE_BIN = path.join(PROJECT_ROOT, 'node_modules', 'vite', 'bin', 'vite.js');

const ANSI_REGEX = /\x1B\[[0-9;]*[a-zA-Z]/g;

export type ViteServerMode = 'auto' | 'preview' | 'preview-vk' | 'dev';

export interface ViteServerHandle {
  requestedMode: ViteServerMode;
  mode: 'preview' | 'preview-vk' | 'dev';
  url: string;
  port: number;
  close: () => Promise<void>;
}

export interface ViewportOptions {
  width: number;
  height: number;
  mobile?: boolean;
  deviceScaleFactor?: number;
}

export const DESKTOP_VIEWPORT: ViewportOptions = {
  width: 1280,
  height: 720,
  mobile: false,
  deviceScaleFactor: 1,
};

export const MOBILE_VIEWPORT: ViewportOptions = {
  width: 390,
  height: 844,
  mobile: true,
  deviceScaleFactor: 2,
};

export const MIN_MOBILE_VIEWPORT: ViewportOptions = {
  width: 360,
  height: 640,
  mobile: true,
  deviceScaleFactor: 2,
};

export const FULL_HD_VIEWPORT: ViewportOptions = {
  width: 1920,
  height: 1080,
  mobile: false,
  deviceScaleFactor: 1,
};

export const NARROW_DESKTOP_VIEWPORT: ViewportOptions = {
  width: 1024,
  height: 600,
  mobile: false,
  deviceScaleFactor: 1,
};

export interface ConsoleErrorEntry {
  source: 'console' | 'log';
  text: string;
}

export interface PageErrorEntry {
  text: string;
  url?: string;
  lineNumber?: number;
  columnNumber?: number;
}

export interface FailedRequestEntry {
  url: string;
  status: number;
  statusText: string;
  resourceType?: string;
}

export interface LoadedImageInfo {
  src: string;
  alt: string;
  complete: boolean;
  naturalWidth: number;
  naturalHeight: number;
}

export interface LayoutLockInfo {
  scrollWidth: number;
  innerWidth: number;
  scrollY: number;
  userSelect: string;
  touchAction: string;
}

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CdpBrowserHandle {
  executablePath: string;
  consoleErrors: ConsoleErrorEntry[];
  pageErrors: PageErrorEntry[];
  failedRequests: FailedRequestEntry[];
  getSdkJsStatus: () => number | null;
  clearDiagnostics: () => void;
  setViewport: (opts: ViewportOptions) => Promise<void>;
  goto: (url: string, waitMs?: number) => Promise<void>;
  reload: (waitMs?: number) => Promise<void>;
  evaluate: <T = unknown>(expr: string | (() => T)) => Promise<T>;
  clickSelector: (selector: string) => Promise<void>;
  clickPoint: (x: number, y: number) => Promise<void>;
  tapPoint: (x: number, y: number) => Promise<void>;
  touchHold: (x: number, y: number, holdMs?: number) => Promise<void>;
  dragPoints: (
    points: Array<{ x: number; y: number }>,
    stepDelayMs?: number
  ) => Promise<void>;
  pressKey: (key: string) => Promise<void>;
  holdKey: (key: string, holdMs?: number) => Promise<void>;
  dispatchContextMenu: (selector: string) => Promise<{ defaultPrevented: boolean }>;
  checkLayoutAndInputLocks: (surfaceSelector?: string) => Promise<LayoutLockInfo>;
  checkAllImagesLoaded: (waitMs?: number) => Promise<LoadedImageInfo[]>;
  measureTimeToFun: (
    url: string,
    readySelectors: string | string[],
    timeoutMs?: number
  ) => Promise<number>;
  captureCanvasPngBase64: (selector?: string) => Promise<string>;
  captureScreenshot: (filePath: string) => Promise<void>;
  setVisibilityHidden: (hidden: boolean) => Promise<void>;
  blurWindow: () => Promise<void>;
  focusWindow: () => Promise<void>;
  setFocusEmulated: (enabled: boolean) => Promise<void>;
  setBlockedUrls: (patterns: string[]) => Promise<void>;
  findSelector: (
    candidates: string | string[],
    textPattern?: RegExp
  ) => Promise<string | null>;
  waitForSelector: (
    candidates: string | string[],
    timeoutMs?: number,
    textPattern?: RegExp
  ) => Promise<string>;
  clickResilient: (
    candidates: string | string[],
    textPattern?: RegExp,
    useTouch?: boolean
  ) => Promise<string>;
  /** Returns from any sub-screen or the race results to the sport base. */
  returnToSportBase: () => Promise<void>;
  getBoundingBox: (
    candidates: string | string[],
    textPattern?: RegExp
  ) => Promise<BoundingBox | null>;
  getText: (candidates: string | string[], textPattern?: RegExp) => Promise<string>;
  getAttribute: (
    candidates: string | string[],
    attr: string,
    textPattern?: RegExp
  ) => Promise<string | null>;
  elementExists: (
    candidates: string | string[],
    textPattern?: RegExp
  ) => Promise<boolean>;
  setInputValue: (candidates: string | string[], value: string) => Promise<void>;
  selectOptionOrClick: (
    candidates: string | string[],
    valueOrPattern: string | RegExp
  ) => Promise<void>;
  close: () => Promise<void>;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function stripAnsi(input: string): string {
  return input.replace(ANSI_REGEX, '');
}

async function terminateProcess(proc: ChildProcess): Promise<void> {
  if (proc.exitCode !== null || proc.killed) return;
  const exited = new Promise<void>((resolve) => {
    proc.once('exit', () => resolve());
  });
  try {
    proc.kill();
  } catch {
    return;
  }
  const timer = setTimeout(() => {
    if (proc.exitCode === null) {
      try {
        proc.kill('SIGKILL');
      } catch {
        // Ignore
      }
    }
  }, 2000);
  await Promise.race([exited, sleep(2500)]);
  clearTimeout(timer);
}

export function resolveBrowserExecutable(): string {
  const candidates: string[] = [];
  if (process.env.E2E_CHROME_PATH) {
    candidates.push(process.env.E2E_CHROME_PATH);
  }
  candidates.push(
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
  );

  const localAppData = process.env.LOCALAPPDATA ?? '';
  if (localAppData) {
    const msPlaywrightDir = path.join(localAppData, 'ms-playwright');
    if (fs.existsSync(msPlaywrightDir)) {
      for (const entry of fs.readdirSync(msPlaywrightDir)) {
        if (entry.startsWith('chromium-')) {
          candidates.push(
            path.join(msPlaywrightDir, entry, 'chrome-win64', 'chrome.exe')
          );
        } else if (entry.startsWith('chromium_headless_shell-')) {
          candidates.push(
            path.join(
              msPlaywrightDir,
              entry,
              'chrome-headless-shell-win64',
              'chrome-headless-shell.exe'
            )
          );
        }
      }
    }
  }

  candidates.push(
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
  );

  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error(
    `No Chromium/Chrome/Edge executable found. Checked: ${candidates.join(', ')}`
  );
}

export async function startViteServer(
  mode: ViteServerMode = 'auto',
  timeoutMs = 20_000
): Promise<ViteServerHandle> {
  if (!fs.existsSync(VITE_BIN)) {
    throw new Error(`Vite CLI not found at "${VITE_BIN}".`);
  }

  const hasDistVk = fs.existsSync(path.join(PROJECT_ROOT, 'dist-vk', 'index.html'));
  const hasDist = fs.existsSync(path.join(PROJECT_ROOT, 'dist', 'index.html'));

  let resolvedMode: 'preview' | 'preview-vk' | 'dev';
  if (mode === 'auto') {
    resolvedMode = hasDistVk ? 'preview-vk' : hasDist ? 'preview' : 'dev';
  } else {
    resolvedMode = mode;
  }

  if (resolvedMode === 'preview-vk' && !hasDistVk) {
    throw new Error('Cannot start preview-vk: dist-vk/index.html does not exist.');
  }
  if (resolvedMode === 'preview' && !hasDist) {
    throw new Error('Cannot start preview: dist/index.html does not exist.');
  }

  const env: Record<string, string | undefined> = { ...process.env };
  if (resolvedMode === 'preview-vk') {
    env.VITE_PLATFORM = 'vk';
  } else if (resolvedMode === 'preview') {
    env.VITE_PLATFORM = 'yandex';
  }

  const args =
    resolvedMode === 'dev'
      ? [VITE_BIN, '--host', '127.0.0.1', '--port', '0', '--strictPort', 'false']
      : [
          VITE_BIN,
          'preview',
          '--host',
          '127.0.0.1',
          '--port',
          '0',
          '--strictPort',
          'false',
        ];

  const proc = spawn(process.execPath, args, {
    cwd: PROJECT_ROOT,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  let stdoutBuf = '';
  let stderrBuf = '';

  const url = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      void terminateProcess(proc);
      reject(
        new Error(
          `Timed out waiting for Vite (${resolvedMode}) URL.\nstdout: ${stdoutBuf}\nstderr: ${stderrBuf}`
        )
      );
    }, timeoutMs);

    const onStdout = (chunk: Buffer) => {
      stdoutBuf += stripAnsi(chunk.toString('utf8'));
      const match = stdoutBuf.match(/https?:\/\/127\.0\.0\.1:(\d+)\/?/);
      if (match) {
        cleanup();
        resolve(`http://127.0.0.1:${match[1]}/`);
      }
    };

    const onStderr = (chunk: Buffer) => {
      stderrBuf += stripAnsi(chunk.toString('utf8'));
    };

    const onExit = (code: number | null) => {
      cleanup();
      reject(
        new Error(
          `Vite (${resolvedMode}) exited prematurely with code ${code}.\nstdout: ${stdoutBuf}\nstderr: ${stderrBuf}`
        )
      );
    };

    const cleanup = () => {
      clearTimeout(timer);
      proc.stdout?.off('data', onStdout);
      proc.stderr?.off('data', onStderr);
      proc.off('exit', onExit);
    };

    proc.stdout?.on('data', onStdout);
    proc.stderr?.on('data', onStderr);
    proc.once('exit', onExit);
  });

  const port = Number(new URL(url).port);

  return {
    requestedMode: mode,
    mode: resolvedMode,
    url,
    port,
    async close() {
      await terminateProcess(proc);
    },
  };
}

interface CdpPending {
  resolve: (value: Record<string, unknown>) => void;
  reject: (err: Error) => void;
}

class CdpConnection {
  private ws: WebSocket;
  private nextId = 1;
  private pending = new Map<number, CdpPending>();
  private eventListeners = new Map<
    string,
    Set<(params: Record<string, unknown>, sessionId?: string) => void>
  >();

  private constructor(ws: WebSocket) {
    this.ws = ws;
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data)) as {
        id?: number;
        method?: string;
        params?: Record<string, unknown>;
        sessionId?: string;
        result?: Record<string, unknown>;
        error?: { code?: number; message?: string };
      };
      if (typeof msg.id === 'number') {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          if (msg.error) {
            entry.reject(
              new Error(
                `CDP error (${msg.error.code ?? -1}): ${msg.error.message ?? 'unknown'}`
              )
            );
          } else {
            entry.resolve(msg.result ?? {});
          }
        }
        return;
      }
      if (msg.method) {
        const listeners = this.eventListeners.get(msg.method);
        if (listeners) {
          for (const fn of [...listeners]) {
            fn(msg.params ?? {}, msg.sessionId);
          }
        }
      }
    });
    this.ws.addEventListener('close', () => {
      for (const [, entry] of this.pending) {
        entry.reject(new Error('CDP WebSocket closed'));
      }
      this.pending.clear();
    });
  }

  public static async connect(wsUrl: string): Promise<CdpConnection> {
    const ws = new WebSocket(wsUrl);
    await new Promise<void>((resolve, reject) => {
      const onOpen = () => {
        ws.removeEventListener('error', onError);
        resolve();
      };
      const onError = () => {
        ws.removeEventListener('open', onOpen);
        reject(new Error(`Failed to connect CDP WebSocket to ${wsUrl}`));
      };
      ws.addEventListener('open', onOpen, { once: true });
      ws.addEventListener('error', onError, { once: true });
    });
    return new CdpConnection(ws);
  }

  public send(
    method: string,
    params: Record<string, unknown> = {},
    sessionId?: string
  ): Promise<Record<string, unknown>> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      const payload: Record<string, unknown> = { id, method, params };
      if (sessionId) {
        payload.sessionId = sessionId;
      }
      this.ws.send(JSON.stringify(payload));
    });
  }

  public on(
    method: string,
    handler: (params: Record<string, unknown>, sessionId?: string) => void
  ): void {
    let set = this.eventListeners.get(method);
    if (!set) {
      set = new Set();
      this.eventListeners.set(method, set);
    }
    set.add(handler);
  }

  public close(): void {
    try {
      this.ws.close();
    } catch {
      // Ignore
    }
  }
}

function getKeyInfo(key: string): {
  key: string;
  code: string;
  keyCode: number;
  text?: string;
} {
  const special: Record<string, { code: string; keyCode: number; text?: string }> = {
    Enter: { code: 'Enter', keyCode: 13, text: '\r' },
    Escape: { code: 'Escape', keyCode: 27 },
    Space: { code: 'Space', keyCode: 32, text: ' ' },
    ' ': { code: 'Space', keyCode: 32, text: ' ' },
    Tab: { code: 'Tab', keyCode: 9 },
    Backspace: { code: 'Backspace', keyCode: 8 },
    ShiftLeft: { code: 'ShiftLeft', keyCode: 16 },
    ShiftRight: { code: 'ShiftRight', keyCode: 16 },
    ArrowLeft: { code: 'ArrowLeft', keyCode: 37 },
    ArrowUp: { code: 'ArrowUp', keyCode: 38 },
    ArrowRight: { code: 'ArrowRight', keyCode: 39 },
    ArrowDown: { code: 'ArrowDown', keyCode: 40 },
  };
  if (key in special) {
    return {
      key: key === 'Space' ? ' ' : key === 'ShiftLeft' || key === 'ShiftRight' ? 'Shift' : key,
      ...special[key],
    };
  }
  if (/^Key[A-Z]$/.test(key)) {
    const ch = key.slice(3).toLowerCase();
    return { key: ch, code: key, keyCode: key.charCodeAt(3), text: ch };
  }
  if (/^Digit[0-9]$/.test(key)) {
    const ch = key.slice(5);
    return { key: ch, code: key, keyCode: ch.charCodeAt(0), text: ch };
  }
  if (/^[a-zA-Z]$/.test(key)) {
    const upper = key.toUpperCase();
    return {
      key,
      code: `Key${upper}`,
      keyCode: upper.charCodeAt(0),
      text: key,
    };
  }
  if (/^[0-9]$/.test(key)) {
    return {
      key,
      code: `Digit${key}`,
      keyCode: key.charCodeAt(0),
      text: key,
    };
  }
  return { key, code: key, keyCode: 0 };
}

async function removeDirWithRetry(dirPath: string): Promise<void> {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      fs.rmSync(dirPath, { recursive: true, force: true });
      return;
    } catch {
      await sleep(150);
    }
  }
  try {
    fs.rmSync(dirPath, { recursive: true, force: true });
  } catch {
    // Best-effort cleanup on Windows
  }
}

export function diffPngBase64(pngA: string, pngB: string): number {
  const bufA = Buffer.from(pngA.replace(/^data:image\/png;base64,/, ''), 'base64');
  const bufB = Buffer.from(pngB.replace(/^data:image\/png;base64,/, ''), 'base64');
  if (bufA.length !== bufB.length) {
    return Math.abs(bufA.length - bufB.length) + 1;
  }
  let diff = 0;
  for (let i = 0; i < bufA.length; i += 1) {
    if (bufA[i] !== bufB[i]) diff += 1;
  }
  return diff;
}

export async function launchCdpBrowser(options?: {
  executablePath?: string;
  viewport?: ViewportOptions;
}): Promise<CdpBrowserHandle> {
  const executablePath = options?.executablePath ?? resolveBrowserExecutable();
  const profileBase = process.env.E2E_TMP_DIR ?? os.tmpdir();
  fs.mkdirSync(profileBase, { recursive: true });
  const userDataDir = fs.mkdtempSync(path.join(profileBase, 'ssp-e2e-chrome-'));

  let proc: ChildProcess | null = null;
  let cdp: CdpConnection | null = null;

  try {
    const args = [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-extensions',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ];

    proc = spawn(executablePath, args, {
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
    });

    const browserWsUrl = await new Promise<string>((resolve, reject) => {
      let stderrBuf = '';
      const timer = setTimeout(() => {
        cleanup();
        reject(
          new Error(
            `Timed out waiting for Chrome DevTools WS URL.\nstderr: ${stderrBuf}`
          )
        );
      }, 15_000);

      const onStderr = (chunk: Buffer) => {
        stderrBuf += chunk.toString('utf8');
        const match = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (match) {
          cleanup();
          resolve(match[1]);
        }
      };

      const onExit = (code: number | null) => {
        cleanup();
        reject(
          new Error(
            `Browser exited prematurely (${code}) before DevTools ready.\nstderr: ${stderrBuf}`
          )
        );
      };

      const cleanup = () => {
        clearTimeout(timer);
        proc?.stderr?.off('data', onStderr);
        proc?.off('exit', onExit);
      };

      proc?.stderr?.on('data', onStderr);
      proc?.once('exit', onExit);
    });

    cdp = await CdpConnection.connect(browserWsUrl);

    const targetsRes = (await cdp.send('Target.getTargets')) as {
      targetInfos?: Array<{ targetId: string; type: string }>;
    };
    let pageTargetId = targetsRes.targetInfos?.find(
      (t) => t.type === 'page'
    )?.targetId;
    if (!pageTargetId) {
      const created = (await cdp.send('Target.createTarget', {
        url: 'about:blank',
      })) as { targetId: string };
      pageTargetId = created.targetId;
    }

    const attached = (await cdp.send('Target.attachToTarget', {
      targetId: pageTargetId,
      flatten: true,
    })) as { sessionId: string };
    const sessionId = attached.sessionId;

    const consoleErrors: ConsoleErrorEntry[] = [];
    const pageErrors: PageErrorEntry[] = [];
    const failedRequests: FailedRequestEntry[] = [];
    const requestUrls = new Map<string, string>();
    let sdkJsStatus: number | null = null;
    let loadResolvers: Array<() => void> = [];
    let withinDocResolvers: Array<() => void> = [];

    cdp.on('Page.loadEventFired', (_params, sid) => {
      if (sid && sid !== sessionId) return;
      const resolvers = loadResolvers;
      loadResolvers = [];
      for (const resolve of resolvers) resolve();
    });

    cdp.on('Page.navigatedWithinDocument', (_params, sid) => {
      if (sid && sid !== sessionId) return;
      const resolvers = withinDocResolvers;
      withinDocResolvers = [];
      for (const resolve of resolvers) resolve();
    });

    cdp.on('Runtime.consoleAPICalled', (params, sid) => {
      if (sid && sid !== sessionId) return;
      if (params.type === 'error') {
        const args = (params.args as Array<{ value?: unknown; description?: string }>) ?? [];
        const text = args
          .map((a) => a.description ?? (a.value !== undefined ? String(a.value) : ''))
          .filter(Boolean)
          .join(' ');
        consoleErrors.push({ source: 'console', text: text || 'console.error' });
      }
    });

    cdp.on('Log.entryAdded', (params, sid) => {
      if (sid && sid !== sessionId) return;
      const entry = params.entry as { level?: string; text?: string; source?: string } | undefined;
      if (entry?.level === 'error') {
        consoleErrors.push({
          source: 'log',
          text: entry.text ?? 'browser log error',
        });
      }
    });

    cdp.on('Runtime.exceptionThrown', (params, sid) => {
      if (sid && sid !== sessionId) return;
      const details = params.exceptionDetails as
        | {
            text?: string;
            url?: string;
            lineNumber?: number;
            columnNumber?: number;
            exception?: { description?: string };
          }
        | undefined;
      pageErrors.push({
        text:
          details?.exception?.description ?? details?.text ?? 'Uncaught exception',
        url: details?.url,
        lineNumber: details?.lineNumber,
        columnNumber: details?.columnNumber,
      });
    });

    cdp.on('Network.requestWillBeSent', (params, sid) => {
      if (sid && sid !== sessionId) return;
      const reqId = params.requestId as string | undefined;
      const req = params.request as { url?: string } | undefined;
      if (reqId && req?.url) {
        requestUrls.set(reqId, req.url);
      }
    });

    cdp.on('Network.responseReceived', (params, sid) => {
      if (sid && sid !== sessionId) return;
      const resp = params.response as
        | { url?: string; status?: number; statusText?: string }
        | undefined;
      const url = resp?.url ?? '';
      const status = resp?.status ?? 0;
      try {
        if (new URL(url).pathname === '/sdk.js') {
          sdkJsStatus = status;
        }
      } catch {
        // Ignore malformed URLs
      }
      if (status >= 400) {
        failedRequests.push({
          url,
          status,
          statusText: resp?.statusText ?? '',
          resourceType: params.type as string | undefined,
        });
      }
    });

    cdp.on('Network.loadingFailed', (params, sid) => {
      if (sid && sid !== sessionId) return;
      if (params.canceled) return;
      const reqId = params.requestId as string | undefined;
      failedRequests.push({
        url: (reqId ? requestUrls.get(reqId) : undefined) ?? '',
        status: 0,
        statusText: (params.errorText as string | undefined) ?? 'loadingFailed',
        resourceType: params.type as string | undefined,
      });
    });

    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send('Log.enable', {}, sessionId);
    await cdp.send('Network.enable', {}, sessionId);

    const evaluate = async <T = unknown>(
      expr: string | (() => T)
    ): Promise<T> => {
      const expression =
        typeof expr === 'function' ? `(${expr.toString()})()` : expr;
      const res = (await cdp!.send(
        'Runtime.evaluate',
        {
          expression,
          returnByValue: true,
          awaitPromise: true,
        },
        sessionId
      )) as {
        result?: { value?: T; type?: string; description?: string };
        exceptionDetails?: {
          text?: string;
          exception?: { description?: string };
        };
      };
      if (res.exceptionDetails) {
        throw new Error(
          `Runtime.evaluate exception: ${
            res.exceptionDetails.exception?.description ??
            res.exceptionDetails.text ??
            'unknown'
          }`
        );
      }
      return res.result?.value as T;
    };

    const setViewport = async (opts: ViewportOptions): Promise<void> => {
      const mobile = Boolean(opts.mobile);
      await cdp!.send(
        'Emulation.setDeviceMetricsOverride',
        {
          width: opts.width,
          height: opts.height,
          deviceScaleFactor: opts.deviceScaleFactor ?? (mobile ? 2 : 1),
          mobile,
        },
        sessionId
      );
      await cdp!.send(
        'Emulation.setTouchEmulationEnabled',
        {
          enabled: mobile,
          maxTouchPoints: mobile ? 5 : 1,
        },
        sessionId
      );
    };

    if (options?.viewport) {
      await setViewport(options.viewport);
    }

    const clickPoint = async (x: number, y: number): Promise<void> => {
      await cdp!.send(
        'Input.dispatchMouseEvent',
        { type: 'mouseMoved', x, y, button: 'none' },
        sessionId
      );
      await cdp!.send(
        'Input.dispatchMouseEvent',
        { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 },
        sessionId
      );
      await cdp!.send(
        'Input.dispatchMouseEvent',
        { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 },
        sessionId
      );
    };

    const tapPoint = async (x: number, y: number): Promise<void> => {
      await cdp!.send(
        'Input.dispatchTouchEvent',
        {
          type: 'touchStart',
          touchPoints: [{ x, y, radiusX: 4, radiusY: 4, force: 1, id: 1 }],
        },
        sessionId
      );
      await cdp!.send(
        'Input.dispatchTouchEvent',
        {
          type: 'touchEnd',
          touchPoints: [],
        },
        sessionId
      );
    };

    const touchHold = async (x: number, y: number, holdMs = 300): Promise<void> => {
      await cdp!.send(
        'Input.dispatchTouchEvent',
        {
          type: 'touchStart',
          touchPoints: [{ x, y, radiusX: 4, radiusY: 4, force: 1, id: 1 }],
        },
        sessionId
      );
      if (holdMs > 0) await sleep(holdMs);
      await cdp!.send(
        'Input.dispatchTouchEvent',
        {
          type: 'touchEnd',
          touchPoints: [],
        },
        sessionId
      );
    };

    const resolveTargetRect = async (
      candidates: string | string[],
      textPattern?: RegExp
    ): Promise<{ selector: string; x: number; y: number; width: number; height: number } | null> => {
      const list = Array.isArray(candidates) ? candidates : [candidates];
      const patternSource = textPattern ? textPattern.source : null;
      const patternFlags = textPattern ? textPattern.flags.replace('g', '') : null;

      return evaluate<{
        selector: string;
        x: number;
        y: number;
        width: number;
        height: number;
      } | null>(`(() => {
        const list = ${JSON.stringify(list)};
        const pSrc = ${JSON.stringify(patternSource)};
        const pFlags = ${JSON.stringify(patternFlags)};
        const rx = pSrc ? new RegExp(pSrc, pFlags || 'i') : null;

        const isVisibleRect = (el) => {
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden') return null;
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 ? r : null;
        };

        const buildUniqueSelector = (el) => {
          const tid = el.getAttribute('data-testid');
          if (tid) return '[data-testid="' + tid + '"]';
          if (el.id) return '#' + CSS.escape(el.id);
          const parts = [];
          let cur = el;
          while (cur && cur.nodeType === 1 && cur !== document.body && cur !== document.documentElement) {
            const curTid = cur.getAttribute('data-testid');
            if (curTid) {
              parts.unshift('[data-testid="' + curTid + '"]');
              break;
            }
            if (cur.id) {
              parts.unshift('#' + CSS.escape(cur.id));
              break;
            }
            const parent = cur.parentElement;
            const tag = cur.tagName.toLowerCase();
            if (!parent) {
              parts.unshift(tag);
              break;
            }
            const index = Array.prototype.indexOf.call(parent.children, cur) + 1;
            parts.unshift(tag + ':nth-child(' + index + ')');
            cur = parent;
          }
          return parts.join(' > ');
        };

        for (const sel of list) {
          let matches;
          try {
            matches = document.querySelectorAll(sel);
          } catch {
            continue;
          }
          for (const el of matches) {
            const r = isVisibleRect(el);
            if (r) {
              const tid = el.getAttribute('data-testid');
              return {
                selector: tid ? '[data-testid="' + tid + '"]' : sel,
                x: r.left,
                y: r.top,
                width: r.width,
                height: r.height
              };
            }
          }
        }
        if (rx) {
          const interactives = document.querySelectorAll('button, a, [role="button"], [role="tab"], input, select, label, [data-testid]');
          for (const el of interactives) {
            if (el.getAttribute('data-testid') === 'app-root') continue;
            const r = isVisibleRect(el);
            if (!r) continue;
            const txt = (el.textContent || el.getAttribute('aria-label') || '').trim();
            if (rx.test(txt)) {
              return {
                selector: buildUniqueSelector(el),
                x: r.left,
                y: r.top,
                width: r.width,
                height: r.height
              };
            }
          }
        }
        return null;
      })()`);
    };

    const findSelector = async (
      candidates: string | string[],
      textPattern?: RegExp
    ): Promise<string | null> => {
      const rect = await resolveTargetRect(candidates, textPattern);
      return rect ? rect.selector : null;
    };

    const waitForSelector = async (
      candidates: string | string[],
      timeoutMs = 10_000,
      textPattern?: RegExp
    ): Promise<string> => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const found = await findSelector(candidates, textPattern);
        if (found) return found;
        await sleep(60);
      }
      const list = Array.isArray(candidates) ? candidates.join(', ') : candidates;
      throw new Error(
        `Timed out after ${timeoutMs}ms waiting for selector [${list}]${textPattern ? ` /${textPattern.source}/` : ''}`
      );
    };

    const clickSelector = async (selector: string): Promise<void> => {
      const rect = await resolveTargetRect([selector]);
      if (!rect) {
        throw new Error(`Selector not found or zero size: "${selector}"`);
      }
      await evaluate(`(() => {
        const matches = document.querySelectorAll(${JSON.stringify(selector)});
        let target = matches[0] || null;
        for (const el of matches) {
          const cs = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          if (cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0) {
            target = el;
            break;
          }
        }
        target?.scrollIntoView({ block: 'center', inline: 'center' });
      })()`);
      const afterScroll = await resolveTargetRect([selector]);
      const pt = afterScroll ?? rect;
      await clickPoint(pt.x + pt.width / 2, pt.y + pt.height / 2);
    };

    /**
     * Leaves whatever is open (a sub-screen or the race results) back to the sport
     * base. The HUD has no tab strip: every screen closes with the same back button,
     * and leaving the race results plays an interstitial first — the mock one closes
     * on its own button. During a race there is nothing to click, so it is a no-op.
     */
    const returnToSportBase = async (): Promise<void> => {
      for (let hop = 0; hop < 3; hop += 1) {
        if (await resolveTargetRect(['[data-testid="btn-start-race"]'])) return;
        const back = await resolveTargetRect([
          '[data-testid="btn-back-hub"]',
          '[data-testid="btn-back-to-hub"]',
        ]);
        if (!back) return;
        await clickPoint(back.x + back.width / 2, back.y + back.height / 2);
        await sleep(150);
        const adClose = await resolveTargetRect(['[data-testid="mock-ad-complete-btn"]']);
        if (adClose) {
          await clickPoint(adClose.x + adClose.width / 2, adClose.y + adClose.height / 2);
          await sleep(150);
        }
      }
    };

    const isNavTarget = (candidates: string | string[]): boolean => {
      const list = Array.isArray(candidates) ? candidates : [candidates];
      return list.length > 0 && list.every((candidate) => candidate.includes('data-testid="nav-'));
    };

    const clickResilient = async (
      candidates: string | string[],
      textPattern?: RegExp,
      useTouch = false
    ): Promise<string> => {
      let rect = await resolveTargetRect(candidates, textPattern);
      // Navigation targets live on the sport base only, so they are reached through
      // the back button when the click starts from another screen.
      if (!rect && isNavTarget(candidates)) {
        await returnToSportBase();
        rect = await resolveTargetRect(candidates, textPattern);
      }
      if (!rect) {
        const list = Array.isArray(candidates) ? candidates.join(', ') : candidates;
        throw new Error(
          `Resilient target not found: [${list}]${textPattern ? ` /${textPattern.source}/` : ''}`
        );
      }
      await evaluate(`(() => {
        const matches = document.querySelectorAll(${JSON.stringify(rect.selector)});
        let target = matches[0] || null;
        for (const el of matches) {
          const cs = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          if (cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0) {
            target = el;
            break;
          }
        }
        target?.scrollIntoView({ block: 'center', inline: 'center' });
      })()`);
      const afterScroll = await resolveTargetRect([rect.selector]);
      const pt = afterScroll ?? rect;
      const cx = pt.x + pt.width / 2;
      const cy = pt.y + pt.height / 2;
      if (useTouch) {
        await tapPoint(cx, cy);
      } else {
        await clickPoint(cx, cy);
      }
      return rect.selector;
    };

    const pressKey = async (key: string): Promise<void> => {
      const info = getKeyInfo(key);
      await cdp!.send(
        'Input.dispatchKeyEvent',
        {
          type: 'keyDown',
          key: info.key,
          code: info.code,
          windowsVirtualKeyCode: info.keyCode,
          nativeVirtualKeyCode: info.keyCode,
          ...(info.text ? { text: info.text } : {}),
        },
        sessionId
      );
      await cdp!.send(
        'Input.dispatchKeyEvent',
        {
          type: 'keyUp',
          key: info.key,
          code: info.code,
          windowsVirtualKeyCode: info.keyCode,
          nativeVirtualKeyCode: info.keyCode,
        },
        sessionId
      );
    };

    const holdKey = async (key: string, holdMs = 300): Promise<void> => {
      const info = getKeyInfo(key);
      await cdp!.send(
        'Input.dispatchKeyEvent',
        {
          type: 'keyDown',
          key: info.key,
          code: info.code,
          windowsVirtualKeyCode: info.keyCode,
          nativeVirtualKeyCode: info.keyCode,
          ...(info.text ? { text: info.text } : {}),
        },
        sessionId
      );
      if (holdMs > 0) await sleep(holdMs);
      await cdp!.send(
        'Input.dispatchKeyEvent',
        {
          type: 'keyUp',
          key: info.key,
          code: info.code,
          windowsVirtualKeyCode: info.keyCode,
          nativeVirtualKeyCode: info.keyCode,
        },
        sessionId
      );
    };

    const navigateAndWait = async (
      url: string,
      timeoutMs: number
    ): Promise<void> => {
      let resolveLoad!: () => void;
      const loadPromise = new Promise<void>((resolve) => {
        resolveLoad = resolve;
        loadResolvers.push(resolve);
      });
      let withinDocFired = false;
      let resolveWithinDoc!: () => void;
      const withinDocPromise = new Promise<void>((resolve) => {
        resolveWithinDoc = () => {
          withinDocFired = true;
          resolve();
        };
        withinDocResolvers.push(resolveWithinDoc);
      });

      const navResult = (await cdp!.send(
        'Page.navigate',
        { url },
        sessionId
      )) as { frameId?: string; loaderId?: string; errorText?: string } | undefined;

      if (!navResult?.loaderId) {
        loadResolvers = loadResolvers.filter((r) => r !== resolveLoad);
        if (!withinDocFired) {
          await Promise.race([withinDocPromise, sleep(50)]);
        }
        withinDocResolvers = withinDocResolvers.filter(
          (r) => r !== resolveWithinDoc
        );
        return;
      }

      withinDocResolvers = withinDocResolvers.filter(
        (r) => r !== resolveWithinDoc
      );
      await Promise.race([loadPromise, sleep(timeoutMs)]);
      loadResolvers = loadResolvers.filter((r) => r !== resolveLoad);
    };

    let closed = false;

    return {
      executablePath,
      consoleErrors,
      pageErrors,
      failedRequests,
      getSdkJsStatus: () => sdkJsStatus,
      clearDiagnostics() {
        consoleErrors.length = 0;
        pageErrors.length = 0;
        failedRequests.length = 0;
      },
      setViewport,
      async goto(url: string, waitMs = 350) {
        sdkJsStatus = null;
        await navigateAndWait(url, 10_000);
        if (waitMs > 0) {
          await sleep(waitMs);
        }
      },
      async reload(waitMs = 350) {
        const loadPromise = new Promise<void>((resolve) => {
          loadResolvers.push(resolve);
        });
        await cdp!.send('Page.reload', {}, sessionId);
        await Promise.race([loadPromise, sleep(10_000)]);
        if (waitMs > 0) {
          await sleep(waitMs);
        }
      },
      evaluate,
      clickSelector,
      clickPoint,
      tapPoint,
      touchHold,
      async dragPoints(
        points: Array<{ x: number; y: number }>,
        stepDelayMs = 16
      ) {
        if (points.length === 0) return;
        const first = points[0];
        await cdp!.send(
          'Input.dispatchMouseEvent',
          { type: 'mouseMoved', x: first.x, y: first.y, button: 'none' },
          sessionId
        );
        await cdp!.send(
          'Input.dispatchMouseEvent',
          {
            type: 'mousePressed',
            x: first.x,
            y: first.y,
            button: 'left',
            buttons: 1,
            clickCount: 1,
          },
          sessionId
        );
        for (let i = 1; i < points.length; i += 1) {
          if (stepDelayMs > 0) await sleep(stepDelayMs);
          await cdp!.send(
            'Input.dispatchMouseEvent',
            {
              type: 'mouseMoved',
              x: points[i].x,
              y: points[i].y,
              button: 'left',
              buttons: 1,
            },
            sessionId
          );
        }
        const last = points[points.length - 1];
        await cdp!.send(
          'Input.dispatchMouseEvent',
          {
            type: 'mouseReleased',
            x: last.x,
            y: last.y,
            button: 'left',
            buttons: 0,
            clickCount: 1,
          },
          sessionId
        );
      },
      pressKey,
      holdKey,
      async dispatchContextMenu(
        selector: string
      ): Promise<{ defaultPrevented: boolean }> {
        return evaluate<{ defaultPrevented: boolean }>(`(() => {
          const el = document.querySelector(${JSON.stringify(selector)}) || document.body;
          if (!el) throw new Error('Selector not found for contextmenu: ' + ${JSON.stringify(selector)});
          const r = el.getBoundingClientRect();
          const ev = new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            button: 2,
            clientX: r.left + r.width / 2,
            clientY: r.top + r.height / 2,
          });
          el.dispatchEvent(ev);
          return { defaultPrevented: ev.defaultPrevented };
        })()`);
      },
      async checkLayoutAndInputLocks(
        surfaceSelector = '[data-testid="race-canvas"], [data-testid="app-root"], #root, body'
      ): Promise<LayoutLockInfo> {
        return evaluate<LayoutLockInfo>(`(() => {
          const el = document.querySelector(${JSON.stringify(surfaceSelector)}) || document.body;
          const style = getComputedStyle(el);
          const bodyStyle = getComputedStyle(document.body);
          return {
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
            scrollY: window.scrollY,
            userSelect: style.userSelect || bodyStyle.userSelect || '',
            touchAction: style.touchAction || bodyStyle.touchAction || '',
          };
        })()`);
      },
      async checkAllImagesLoaded(waitMs = 2000): Promise<LoadedImageInfo[]> {
        const deadline = Date.now() + waitMs;
        while (Date.now() < deadline) {
          const allDone = await evaluate<boolean>(`(() => {
            const imgs = Array.from(document.querySelectorAll('img'));
            return imgs.length > 0 && imgs.every((img) => img.complete);
          })()`);
          if (allDone) break;
          await sleep(80);
        }
        return evaluate<LoadedImageInfo[]>(`(() => {
          return Array.from(document.querySelectorAll('img')).map((img) => ({
            src: img.currentSrc || img.getAttribute('src') || '',
            alt: img.alt || '',
            complete: Boolean(img.complete),
            naturalWidth: img.naturalWidth || 0,
            naturalHeight: img.naturalHeight || 0,
          }));
        })()`);
      },
      async measureTimeToFun(
        url: string,
        readySelectors: string | string[],
        timeoutMs = 10_000
      ): Promise<number> {
        const t0 = performance.now();
        sdkJsStatus = null;
        await navigateAndWait(url, timeoutMs);
        await waitForSelector(readySelectors, Math.max(500, timeoutMs - (performance.now() - t0)));
        return Math.round(performance.now() - t0);
      },
      async captureCanvasPngBase64(
        selector = '[data-testid="race-canvas"], canvas'
      ): Promise<string> {
        return evaluate<string>(`(() => {
          const canvas = document.querySelector(${JSON.stringify(selector)});
          if (!canvas || !(canvas instanceof HTMLCanvasElement)) {
            throw new Error('Canvas not found for selector: ' + ${JSON.stringify(selector)});
          }
          return canvas.toDataURL('image/png');
        })()`);
      },
      async captureScreenshot(filePath: string): Promise<void> {
        const res = (await cdp!.send(
          'Page.captureScreenshot',
          { format: 'png' },
          sessionId
        )) as { data?: string };
        if (!res?.data) {
          throw new Error('Empty screenshot payload from CDP Page.captureScreenshot');
        }
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, Buffer.from(res.data, 'base64'));
      },
      async setVisibilityHidden(hidden: boolean) {
        await evaluate(`(() => {
          Object.defineProperty(document, 'hidden', {
            configurable: true,
            get: () => ${Boolean(hidden)},
          });
          Object.defineProperty(document, 'visibilityState', {
            configurable: true,
            get: () => ${hidden ? "'hidden'" : "'visible'"},
          });
          document.dispatchEvent(new Event('visibilitychange'));
        })()`);
      },
      async blurWindow() {
        await evaluate(`(() => {
          window.dispatchEvent(new FocusEvent('blur'));
        })()`);
      },
      async focusWindow() {
        await evaluate(`(() => {
          window.dispatchEvent(new FocusEvent('focus'));
        })()`);
      },
      async setFocusEmulated(enabled: boolean) {
        await cdp!.send(
          'Emulation.setFocusEmulationEnabled',
          { enabled },
          sessionId
        );
      },
      async setBlockedUrls(patterns: string[]) {
        await cdp!.send('Network.setBlockedURLs', { urls: patterns }, sessionId);
      },
      findSelector,
      waitForSelector,
      clickResilient,
      returnToSportBase,
      async getBoundingBox(
        candidates: string | string[],
        textPattern?: RegExp
      ): Promise<BoundingBox | null> {
        const rect = await resolveTargetRect(candidates, textPattern);
        if (!rect) return null;
        return {
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
        };
      },
      async getText(
        candidates: string | string[],
        textPattern?: RegExp
      ): Promise<string> {
        const sel = await findSelector(candidates, textPattern);
        if (!sel) {
          const list = Array.isArray(candidates) ? candidates.join(', ') : candidates;
          throw new Error(`Selector not found for getText: [${list}]`);
        }
        return evaluate<string>(`(() => {
          const matches = document.querySelectorAll(${JSON.stringify(sel)});
          let target = matches[0] || null;
          for (const el of matches) {
            const cs = getComputedStyle(el);
            const r = el.getBoundingClientRect();
            if (cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0) {
              target = el;
              break;
            }
          }
          return (target?.textContent || '').trim();
        })()`);
      },
      async getAttribute(
        candidates: string | string[],
        attr: string,
        textPattern?: RegExp
      ): Promise<string | null> {
        const sel = await findSelector(candidates, textPattern);
        if (!sel) return null;
        return evaluate<string | null>(`(() => {
          const matches = document.querySelectorAll(${JSON.stringify(sel)});
          let target = matches[0] || null;
          for (const el of matches) {
            const cs = getComputedStyle(el);
            const r = el.getBoundingClientRect();
            if (cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0) {
              target = el;
              break;
            }
          }
          return target ? target.getAttribute(${JSON.stringify(attr)}) : null;
        })()`);
      },
      async elementExists(
        candidates: string | string[],
        textPattern?: RegExp
      ): Promise<boolean> {
        return (await findSelector(candidates, textPattern)) !== null;
      },
      async setInputValue(
        candidates: string | string[],
        value: string
      ): Promise<void> {
        const sel = await waitForSelector(candidates, 5000);
        await evaluate(`(() => {
          const el = document.querySelector(${JSON.stringify(sel)});
          if (!el) throw new Error('Input not found: ' + ${JSON.stringify(sel)});
          const proto = Object.getPrototypeOf(el);
          const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
          if (setter) setter.call(el, ${JSON.stringify(value)});
          else el.value = ${JSON.stringify(value)};
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        })()`);
      },
      async selectOptionOrClick(
        candidates: string | string[],
        valueOrPattern: string | RegExp
      ): Promise<void> {
        const sel = await waitForSelector(candidates, 5000);
        const isRegex = valueOrPattern instanceof RegExp;
        const valStr = isRegex ? valueOrPattern.source : valueOrPattern;
        const flags = isRegex ? valueOrPattern.flags.replace('g', '') : '';
        await evaluate(`(() => {
          const el = document.querySelector(${JSON.stringify(sel)});
          if (!el) throw new Error('Select not found: ' + ${JSON.stringify(sel)});
          if (el.tagName === 'SELECT') {
            const select = el;
            const opts = Array.from(select.options);
            const rx = ${isRegex} ? new RegExp(${JSON.stringify(valStr)}, ${JSON.stringify(flags || 'i')}) : null;
            const target = opts.find((o) =>
              rx ? (rx.test(o.value) || rx.test(o.textContent || '')) : (o.value === ${JSON.stringify(valStr)} || (o.textContent || '').includes(${JSON.stringify(valStr)}))
            );
            if (!target) {
              throw new Error('Option not found in ' + ${JSON.stringify(sel)} + ': ' + ${JSON.stringify(valStr)});
            }
            select.value = target.value;
            select.dispatchEvent(new Event('change', { bubbles: true }));
            return;
          }
          el.click();
        })()`);
      },
      async close() {
        if (closed) return;
        closed = true;
        try {
          await Promise.race([cdp?.send('Browser.close'), sleep(1000)]);
        } catch {
          // Ignore
        }
        cdp?.close();
        if (proc) {
          await terminateProcess(proc);
        }
        await removeDirWithRetry(userDataDir);
      },
    };
  } catch (err) {
    cdp?.close();
    if (proc) {
      await terminateProcess(proc);
    }
    await removeDirWithRetry(userDataDir);
    throw err;
  }
}
