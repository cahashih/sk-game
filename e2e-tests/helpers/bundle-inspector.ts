import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const PROJECT_ROOT = path.resolve(__dirname, '../..');
export const DIST_YANDEX_DIR = path.join(PROJECT_ROOT, 'dist');
export const DIST_VK_DIR = path.join(PROJECT_ROOT, 'dist-vk');
export const RELEASE_DIR = path.join(PROJECT_ROOT, 'release');
export const MAX_PORTFOLIO_BUNDLE_BYTES = 20 * 1024 * 1024;
export const VALID_PATH_REGEX = /^[a-zA-Z0-9._/-]+$/;
export const DEV_REACT_MARKERS = [
  'react.development.js',
  'react-dom.development.js',
  'react-dom-client.development.js',
  'react-jsx-dev-runtime',
  'jsx-dev-runtime',
  'jsxDEV',
] as const;
export const DEV_REACT_MARKER_REGEX =
  /react(?:-dom(?:[.-]client)?)?\.development\.js|(?:react-)?jsx-dev-runtime|jsxDEV/;

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_DIR_SIGNATURE = 0x02014b50;
const LOCAL_FILE_SIGNATURE = 0x04034b50;

export interface CmdResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export async function runNpmCmd(
  args: string[],
  options?: {
    cwd?: string;
    env?: Record<string, string | undefined>;
    timeoutMs?: number;
  }
): Promise<CmdResult> {
  const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  return runCommand(npmBin, args, options);
}

export async function runNpxCmd(
  args: string[],
  options?: {
    cwd?: string;
    env?: Record<string, string | undefined>;
    timeoutMs?: number;
  }
): Promise<CmdResult> {
  const npxBin = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  return runCommand(npxBin, args, options);
}

export function resolveNpmCommandEnv(
  args: string[],
  baseEnv: Record<string, string | undefined> = process.env,
  overrideEnv: Record<string, string | undefined> = {}
): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {
    ...baseEnv,
    ...overrideEnv,
  };

  const isBuildScript = args.some((a) => a === 'build' || /^build:/i.test(a));
  if (isBuildScript) {
    env.NODE_ENV = overrideEnv.NODE_ENV ?? 'production';
    const isPlainBuild =
      args.includes('build') && !args.some((a) => /^build:/i.test(a));
    if (isPlainBuild) {
      env.VITE_PLATFORM = overrideEnv.VITE_PLATFORM ?? 'yandex';
    }
  }

  return env;
}

function runCommand(
  bin: string,
  args: string[],
  options?: {
    cwd?: string;
    env?: Record<string, string | undefined>;
    timeoutMs?: number;
  }
): Promise<CmdResult> {
  const cwd = options?.cwd ?? PROJECT_ROOT;
  const timeoutMs = options?.timeoutMs ?? 120_000;
  const env = resolveNpmCommandEnv(args, process.env, options?.env);

  return new Promise((resolve, reject) => {
    const isWin = process.platform === 'win32';
    const cmdBin = isWin ? (process.env.ComSpec ?? 'cmd.exe') : bin;
    const cmdArgs = isWin ? ['/d', '/s', '/c', bin, ...args] : args;
    const proc = spawn(cmdBin, cmdArgs, {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        proc.kill('SIGKILL');
      } catch {
        // Ignore
      }
      reject(new Error(`Command "${bin} ${args.join(' ')}" timed out after ${timeoutMs}ms.\nstdout:\n${stdout}\nstderr:\n${stderr}`));
    }, timeoutMs);

    proc.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    proc.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });

    proc.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });

    proc.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        exitCode: code ?? 1,
        stdout,
        stderr,
      });
    });
  });
}

export interface BundleFileEntry {
  name: string;
  isDirectory: boolean;
  uncompressedSize: number;
}

export interface BundleInspectionResult {
  sourcePath: string;
  sourceKind: 'directory' | 'zip';
  entries: BundleFileEntry[];
  totalUncompressedBytes: number;
  compressedFileBytes: number | null;
  hasRootIndexHtml: boolean;
  invalidPaths: string[];
  hasSdkJs: boolean;
  readEntryBuffer: (entryName: string) => Buffer;
  readTextEntry: (entryName: string) => string;
}

function walkDirectory(dir: string, base = dir): BundleFileEntry[] {
  const results: BundleFileEntry[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(base, full).replace(/\\/g, '/');
    if (entry.isDirectory()) {
      results.push({ name: `${rel}/`, isDirectory: true, uncompressedSize: 0 });
      results.push(...walkDirectory(full, base));
    } else {
      results.push({
        name: rel,
        isDirectory: false,
        uncompressedSize: fs.statSync(full).size,
      });
    }
  }
  return results;
}

function validatePaths(entries: BundleFileEntry[]): string[] {
  const invalidPaths: string[] = [];
  for (const entry of entries) {
    const normalized = entry.isDirectory
      ? entry.name.replace(/\/+$/, '')
      : entry.name;
    if (
      normalized.length > 0 &&
      (!VALID_PATH_REGEX.test(normalized) ||
        normalized.startsWith('/') ||
        normalized.split('/').includes('..'))
    ) {
      invalidPaths.push(entry.name);
    }
  }
  return invalidPaths;
}

export function inspectBuildDirectory(dirPath: string): BundleInspectionResult {
  if (!fs.existsSync(dirPath) || !fs.statSync(dirPath).isDirectory()) {
    throw new Error(`Build directory not found at "${dirPath}".`);
  }

  const entries = walkDirectory(dirPath);
  let totalUncompressedBytes = 0;
  for (const entry of entries) {
    if (!entry.isDirectory) {
      totalUncompressedBytes += entry.uncompressedSize;
    }
  }

  const invalidPaths = validatePaths(entries);
  const hasRootIndexHtml = entries.some(
    (e) => !e.isDirectory && e.name === 'index.html'
  );
  const hasSdkJs = entries.some(
    (e) => !e.isDirectory && /(^|\/)sdk\.js$/i.test(e.name)
  );

  const readEntryBuffer = (entryName: string): Buffer => {
    const normalized = entryName.replace(/\\/g, '/').replace(/^\/+/, '');
    const target = path.resolve(dirPath, normalized);
    if (!target.startsWith(path.resolve(dirPath))) {
      throw new Error(`Path traversal rejected: "${entryName}"`);
    }
    if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
      throw new Error(`File "${entryName}" not found under "${dirPath}".`);
    }
    return fs.readFileSync(target);
  };

  return {
    sourcePath: dirPath,
    sourceKind: 'directory',
    entries,
    totalUncompressedBytes,
    compressedFileBytes: null,
    hasRootIndexHtml,
    invalidPaths,
    hasSdkJs,
    readEntryBuffer,
    readTextEntry: (entryName: string) => readEntryBuffer(entryName).toString('utf8'),
  };
}

function findEocdOffset(buf: Buffer): number {
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i -= 1) {
    if (buf.readUInt32LE(i) === EOCD_SIGNATURE) {
      const commentLen = buf.readUInt16LE(i + 20);
      if (i + 22 + commentLen === buf.length) {
        return i;
      }
    }
  }
  return -1;
}

function decodeEntryName(raw: Buffer, flags: number): string {
  const isUtf8 = (flags & 0x0800) !== 0;
  return raw.toString(isUtf8 ? 'utf8' : 'latin1').replace(/\\/g, '/');
}

export function inspectZipArchive(zipPath: string): BundleInspectionResult {
  if (!fs.existsSync(zipPath)) {
    throw new Error(`ZIP archive not found at "${zipPath}".`);
  }

  const buffer = fs.readFileSync(zipPath);
  const eocdOffset = findEocdOffset(buffer);
  if (eocdOffset < 0) {
    throw new Error(`Invalid ZIP archive (EOCD signature not found): "${zipPath}".`);
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdSize = buffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);

  if (cdOffset + cdSize > eocdOffset) {
    throw new Error(`Corrupt ZIP central directory bounds in "${zipPath}".`);
  }

  interface InternalZipInfo extends BundleFileEntry {
    compressionMethod: number;
    compressedSize: number;
    localHeaderOffset: number;
  }

  const entries: InternalZipInfo[] = [];
  const entryMap = new Map<string, InternalZipInfo>();

  let cursor = cdOffset;
  for (let i = 0; i < totalEntries; i += 1) {
    if (cursor + 46 > buffer.length) {
      throw new Error(`Truncated ZIP central directory header at entry ${i}.`);
    }
    const sig = buffer.readUInt32LE(cursor);
    if (sig !== CENTRAL_DIR_SIGNATURE) {
      throw new Error(
        `Unexpected central directory signature 0x${sig.toString(16)} at offset ${cursor}.`
      );
    }

    const flags = buffer.readUInt16LE(cursor + 8);
    const compressionMethod = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const fileNameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const externalAttrs = buffer.readUInt32LE(cursor + 38);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);

    const nameStart = cursor + 46;
    const nameEnd = nameStart + fileNameLen;
    if (nameEnd > buffer.length) {
      throw new Error(`Truncated ZIP entry filename at offset ${cursor}.`);
    }

    const name = decodeEntryName(buffer.subarray(nameStart, nameEnd), flags);
    const isDirectory = name.endsWith('/') || (externalAttrs & 0x10) !== 0;

    const info: InternalZipInfo = {
      name,
      isDirectory,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    };
    entries.push(info);
    entryMap.set(name, info);
    cursor = nameEnd + extraLen + commentLen;
  }

  let totalUncompressedBytes = 0;
  for (const entry of entries) {
    if (!entry.isDirectory) {
      totalUncompressedBytes += entry.uncompressedSize;
    }
  }

  const invalidPaths = validatePaths(entries);
  const hasRootIndexHtml = entries.some(
    (entry) => !entry.isDirectory && entry.name === 'index.html'
  );
  const hasSdkJs = entries.some(
    (entry) => !entry.isDirectory && /(^|\/)sdk\.js$/i.test(entry.name)
  );

  const readEntryBuffer = (entryName: string): Buffer => {
    const normalized = entryName.replace(/\\/g, '/').replace(/^\/+/, '');
    const entry = entryMap.get(normalized);
    if (!entry) {
      throw new Error(`ZIP entry "${entryName}" not found in "${zipPath}".`);
    }
    if (entry.isDirectory) {
      throw new Error(`ZIP entry "${entryName}" is a directory.`);
    }

    const lh = entry.localHeaderOffset;
    if (lh + 30 > buffer.length) {
      throw new Error(`Invalid local header offset for "${entryName}".`);
    }
    const localSig = buffer.readUInt32LE(lh);
    if (localSig !== LOCAL_FILE_SIGNATURE) {
      throw new Error(
        `Unexpected local file signature 0x${localSig.toString(16)} for "${entryName}".`
      );
    }

    const localNameLen = buffer.readUInt16LE(lh + 26);
    const localExtraLen = buffer.readUInt16LE(lh + 28);
    const dataStart = lh + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + entry.compressedSize;
    if (dataEnd > buffer.length) {
      throw new Error(`Truncated compressed data for "${entryName}".`);
    }

    const compressedSlice = buffer.subarray(dataStart, dataEnd);
    if (entry.compressionMethod === 0) {
      return Buffer.from(compressedSlice);
    }
    if (entry.compressionMethod === 8) {
      return zlib.inflateRawSync(compressedSlice);
    }
    throw new Error(
      `Unsupported ZIP compression method ${entry.compressionMethod} for "${entryName}".`
    );
  };

  return {
    sourcePath: zipPath,
    sourceKind: 'zip',
    entries,
    totalUncompressedBytes,
    compressedFileBytes: buffer.length,
    hasRootIndexHtml,
    invalidPaths,
    hasSdkJs,
    readEntryBuffer,
    readTextEntry: (entryName: string) => readEntryBuffer(entryName).toString('utf8'),
  };
}

export function findReleaseZip(platform: 'vk' | 'yandex'): string {
  if (!fs.existsSync(RELEASE_DIR)) {
    throw new Error(`Release directory not found at "${RELEASE_DIR}".`);
  }
  const files = fs
    .readdirSync(RELEASE_DIR)
    .filter((f) => f.toLowerCase().endsWith('.zip'));
  const preferred = files.find((f) => f.toLowerCase().includes(platform));
  if (preferred) {
    return path.join(RELEASE_DIR, preferred);
  }
  if (
    files.length === 1 &&
    platform === 'yandex' &&
    !files[0].toLowerCase().includes('vk')
  ) {
    return path.join(RELEASE_DIR, files[0]);
  }
  throw new Error(
    `No ${platform} .zip archive found in "${RELEASE_DIR}". Found: ${files.join(', ') || 'none'}`
  );
}

export function findDevReactAssets(result: BundleInspectionResult): string[] {
  const hits: string[] = [];
  for (const entry of result.entries) {
    if (!entry.isDirectory && /\.(?:js|mjs)$/i.test(entry.name)) {
      const content = result.readTextEntry(entry.name);
      if (
        DEV_REACT_MARKER_REGEX.test(content) ||
        DEV_REACT_MARKERS.some((marker) => content.includes(marker))
      ) {
        hits.push(entry.name);
      }
    }
  }
  return hits;
}

export function assertProductionReactBundle(
  result: BundleInspectionResult
): string[] {
  const devAssets = findDevReactAssets(result);
  return devAssets.map((assetName) => {
    const content = result.readTextEntry(assetName);
    const matched = DEV_REACT_MARKERS.filter((m) => content.includes(m));
    const detail = matched.length > 0 ? matched.join(', ') : 'dev-react-marker';
    return `Dev-only React marker(s) [${detail}] found in "${assetName}" (${result.sourcePath})`;
  });
}

export function assertDirectoryMatchesZip(
  dirResult: BundleInspectionResult,
  zipResult: BundleInspectionResult
): string[] {
  const errors: string[] = [];
  const dirFiles = dirResult.entries
    .filter((e) => !e.isDirectory)
    .sort((a, b) => a.name.localeCompare(b.name));
  const zipFiles = zipResult.entries
    .filter((e) => !e.isDirectory)
    .sort((a, b) => a.name.localeCompare(b.name));

  const dirMap = new Map<string, number>();
  for (const entry of dirFiles) {
    if (dirMap.has(entry.name)) {
      errors.push(`Duplicate directory entry "${entry.name}" in "${dirResult.sourcePath}"`);
    }
    dirMap.set(entry.name, entry.uncompressedSize);
  }

  const zipMap = new Map<string, number>();
  for (const entry of zipFiles) {
    if (zipMap.has(entry.name)) {
      errors.push(`Duplicate zip entry "${entry.name}" in "${zipResult.sourcePath}"`);
    }
    zipMap.set(entry.name, entry.uncompressedSize);
  }

  for (const [name, size] of dirMap) {
    if (!zipMap.has(name)) {
      errors.push(
        `Entry "${name}" in directory "${dirResult.sourcePath}" is missing from zip "${zipResult.sourcePath}"`
      );
    } else if (zipMap.get(name) !== size) {
      errors.push(
        `Size mismatch for "${name}": directory has ${size} bytes, zip has ${zipMap.get(name)} bytes`
      );
    }
  }

  for (const [name] of zipMap) {
    if (!dirMap.has(name)) {
      errors.push(
        `Extra entry "${name}" in zip "${zipResult.sourcePath}" is missing from directory "${dirResult.sourcePath}"`
      );
    }
  }

  if (dirResult.totalUncompressedBytes !== zipResult.totalUncompressedBytes) {
    errors.push(
      `Total uncompressed byte mismatch: directory has ${dirResult.totalUncompressedBytes}, zip has ${zipResult.totalUncompressedBytes}`
    );
  }

  return errors;
}

export function assertVkCompliance(
  result: BundleInspectionResult,
  maxBytes = MAX_PORTFOLIO_BUNDLE_BYTES
): string[] {
  const errors: string[] = [];
  if (!result.hasRootIndexHtml) {
    errors.push(`Missing index.html at root of ${result.sourcePath}`);
  }
  if (result.invalidPaths.length > 0) {
    errors.push(`Invalid non-ASCII/unsafe paths: ${result.invalidPaths.join(', ')}`);
  }
  if (result.totalUncompressedBytes > maxBytes) {
    errors.push(
      `VK bundle uncompressed size ${result.totalUncompressedBytes} exceeds ${maxBytes} bytes`
    );
  }
  if (result.hasSdkJs) {
    errors.push(`VK bundle must not contain sdk.js`);
  }

  if (result.hasRootIndexHtml) {
    const html = result.readTextEntry('index.html');
    if (html.includes('/sdk.js') || html.includes('YaGames')) {
      errors.push('VK index.html contains /sdk.js or YaGames reference');
    }
  }

  for (const entry of result.entries) {
    if (!entry.isDirectory && /\.(?:js|mjs)$/i.test(entry.name)) {
      const content = result.readTextEntry(entry.name);
      if (
        content.includes('YaGames') ||
        content.includes('"/sdk.js"') ||
        content.includes("'/sdk.js'")
      ) {
        errors.push(`VK JS asset "${entry.name}" contains YaGames or /sdk.js reference`);
      }
    }
  }

  errors.push(...assertProductionReactBundle(result));

  return errors;
}

export function assertYandexCompliance(
  result: BundleInspectionResult,
  maxBytes = MAX_PORTFOLIO_BUNDLE_BYTES
): string[] {
  const errors: string[] = [];
  if (!result.hasRootIndexHtml) {
    errors.push(`Missing index.html at root of ${result.sourcePath}`);
  }
  if (result.invalidPaths.length > 0) {
    errors.push(`Invalid non-ASCII/unsafe paths: ${result.invalidPaths.join(', ')}`);
  }
  if (result.totalUncompressedBytes > maxBytes) {
    errors.push(
      `Yandex bundle uncompressed size ${result.totalUncompressedBytes} exceeds ${maxBytes} bytes`
    );
  }
  if (result.hasSdkJs) {
    errors.push(`Yandex bundle must NOT include a bundled sdk.js file`);
  }

  if (result.hasRootIndexHtml) {
    const html = result.readTextEntry('index.html');
    if (!/<script[^>]+src=["']\/sdk\.js["']/i.test(html)) {
      errors.push('Yandex index.html must include <script src="/sdk.js"></script>');
    }
  }

  for (const entry of result.entries) {
    if (!entry.isDirectory && /\.(?:js|mjs)$/i.test(entry.name)) {
      const content = result.readTextEntry(entry.name);
      if (content.includes('VKWebAppShowOrderBox')) {
        errors.push(
          `Yandex JS asset "${entry.name}" must not contain VKWebAppShowOrderBox`
        );
      }
    }
  }

  errors.push(...assertProductionReactBundle(result));

  return errors;
}

export async function ensureBuildsExist(target: 'yandex' | 'vk' | 'both' = 'both'): Promise<void> {
  if (
    (target === 'yandex' || target === 'both') &&
    (!fs.existsSync(path.join(DIST_YANDEX_DIR, 'index.html')) ||
      !fs.existsSync(path.join(RELEASE_DIR, 'speed-skating-pro-yandex.zip')))
  ) {
    const res = await runNpmCmd(['run', 'build:yandex']);
    if (res.exitCode !== 0) {
      throw new Error(
        `npm run build:yandex failed (${res.exitCode}):\n${res.stdout}\n${res.stderr}`
      );
    }
  }
  if (
    (target === 'vk' || target === 'both') &&
    (!fs.existsSync(path.join(DIST_VK_DIR, 'index.html')) ||
      !fs.existsSync(path.join(RELEASE_DIR, 'speed-skating-pro-vk.zip')))
  ) {
    const res = await runNpmCmd(['run', 'build:vk']);
    if (res.exitCode !== 0) {
      throw new Error(
        `npm run build:vk failed (${res.exitCode}):\n${res.stdout}\n${res.stderr}`
      );
    }
  }
}
