import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import archiver from 'archiver';

const ROOT = path.resolve(import.meta.dirname, '..');
const DIST_DIR = path.join(ROOT, 'dist');
const PUBLIC_DIR = path.join(ROOT, 'public');
const RELEASE_DIR = path.join(ROOT, 'release');
const ZIP_PATH = path.join(RELEASE_DIR, 'speed-skating-pro-yandex.zip');
const TEMP_ZIP_PATH = path.join(RELEASE_DIR, 'speed-skating-pro-yandex.zip.tmp');
const MAX_UNCOMPRESSED_BYTES = 20 * 1024 * 1024;
const VALID_PATH_REGEX = /^[a-zA-Z0-9._/-]+$/;
const DEV_REACT_MARKERS = [
  'react.development.js',
  'react-dom.development.js',
  'react-dom-client.development.js',
  'react-jsx-dev-runtime',
  'jsx-dev-runtime',
  'jsxDEV',
];
const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_DIR_SIGNATURE = 0x02014b50;
const LOCAL_FILE_SIGNATURE = 0x04034b50;

function findDevReactMarkers(content) {
  return DEV_REACT_MARKERS.filter((marker) => content.includes(marker));
}

function findEocdOffset(buf) {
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

function verifyZipArchive(zipPath, expectedFiles) {
  const errors = [];
  const buffer = fs.readFileSync(zipPath);
  const eocdOffset = findEocdOffset(buffer);
  if (eocdOffset < 0) {
    return [`Invalid ZIP archive (EOCD signature not found): ${zipPath}`];
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdSize = buffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
  if (cdOffset + cdSize > eocdOffset) {
    return [`Corrupt ZIP central directory bounds in: ${zipPath}`];
  }

  const zipFiles = new Map();
  let hasRootIndexHtml = false;
  let totalBytes = 0;
  let cursor = cdOffset;

  for (let i = 0; i < totalEntries; i += 1) {
    if (cursor + 46 > buffer.length) {
      errors.push(`Truncated ZIP central directory header at entry ${i}.`);
      break;
    }
    const sig = buffer.readUInt32LE(cursor);
    if (sig !== CENTRAL_DIR_SIGNATURE) {
      errors.push(`Unexpected central directory signature 0x${sig.toString(16)} at offset ${cursor}.`);
      break;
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
      errors.push(`Truncated ZIP filename at offset ${cursor}.`);
      break;
    }

    const isUtf8 = (flags & 0x0800) !== 0;
    const name = buffer.subarray(nameStart, nameEnd).toString(isUtf8 ? 'utf8' : 'latin1').replace(/\\/g, '/');
    const isDirectory = name.endsWith('/') || (externalAttrs & 0x10) !== 0;
    cursor = nameEnd + extraLen + commentLen;

    const normalized = isDirectory ? name.replace(/\/+$/, '') : name;
    if (
      normalized.length > 0 &&
      (!VALID_PATH_REGEX.test(normalized) || normalized.startsWith('/') || normalized.split('/').includes('..'))
    ) {
      errors.push(`Invalid filename inside ZIP: ${name}`);
    }

    if (isDirectory) continue;

    totalBytes += uncompressedSize;
    zipFiles.set(name, uncompressedSize);
    if (name === 'index.html') {
      hasRootIndexHtml = true;
    }
    if (/(^|\/)sdk\.js$/i.test(name)) {
      errors.push(`ZIP archive must NOT bundle a fake sdk.js file: ${name}`);
    }

    if (name === 'index.html' || /\.(?:js|mjs)$/i.test(name)) {
      if (localHeaderOffset + 30 > buffer.length) {
        errors.push(`Invalid local header offset for ZIP entry: ${name}`);
        continue;
      }
      const localSig = buffer.readUInt32LE(localHeaderOffset);
      if (localSig !== LOCAL_FILE_SIGNATURE) {
        errors.push(`Unexpected local header signature 0x${localSig.toString(16)} for: ${name}`);
        continue;
      }
      const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
      const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      const dataEnd = dataStart + compressedSize;
      if (dataEnd > buffer.length) {
        errors.push(`Truncated compressed data for ZIP entry: ${name}`);
        continue;
      }
      const slice = buffer.subarray(dataStart, dataEnd);
      let rawBuf;
      if (compressionMethod === 0) {
        rawBuf = Buffer.from(slice);
      } else if (compressionMethod === 8) {
        rawBuf = zlib.inflateRawSync(slice);
      } else {
        errors.push(`Unsupported ZIP compression method ${compressionMethod} for: ${name}`);
        continue;
      }
      const text = rawBuf.toString('utf8');
      if (name === 'index.html') {
        if (!text.includes('/sdk.js')) {
          errors.push('ZIP Yandex index.html MUST include <script src="/sdk.js"></script>.');
        }
      } else {
        if (text.includes('VKWebAppShowOrderBox')) {
          errors.push(`ZIP Yandex JS asset MUST NOT include VK bridge code: ${name}`);
        }
        const devMarkers = findDevReactMarkers(text);
        if (devMarkers.length > 0) {
          errors.push(`ZIP Yandex JS asset contains dev-only React markers [${devMarkers.join(', ')}]: ${name}`);
        }
      }
    }
  }

  if (!hasRootIndexHtml) {
    errors.push('Missing index.html at root of Yandex ZIP archive.');
  }
  if (totalBytes > MAX_UNCOMPRESSED_BYTES) {
    errors.push(`ZIP Yandex uncompressed build is ${(totalBytes / 1024 / 1024).toFixed(2)} MB (limit: 20 MB).`);
  }
  for (const file of expectedFiles) {
    if (!zipFiles.has(file.rel)) {
      errors.push(`Expected file missing from Yandex ZIP archive: ${file.rel}`);
    } else if (zipFiles.get(file.rel) !== file.size) {
      errors.push(`Size mismatch in Yandex ZIP archive for ${file.rel}: expected ${file.size}, got ${zipFiles.get(file.rel)}`);
    }
  }
  const expectedSet = new Set(expectedFiles.map((f) => f.rel));
  for (const name of zipFiles.keys()) {
    if (!expectedSet.has(name)) {
      errors.push(`Unexpected extra file in Yandex ZIP archive: ${name}`);
    }
  }

  return errors;
}

function walkFiles(dir, base = dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, base));
    } else {
      const rel = path.relative(base, full).replace(/\\/g, '/');
      results.push({ full, rel, size: fs.statSync(full).size });
    }
  }
  return results;
}

function hasRequiredAssets() {
  const manifestPath = path.join(PUBLIC_DIR, 'arenas', 'manifest.json');
  const vkIcon = path.join(PUBLIC_DIR, 'vk-icon-256.png');
  const icon512 = path.join(PUBLIC_DIR, 'icon-512.png');
  return (
    fs.existsSync(manifestPath) &&
    fs.statSync(manifestPath).size > 0 &&
    fs.existsSync(vkIcon) &&
    fs.statSync(vkIcon).size > 0 &&
    fs.existsSync(icon512) &&
    fs.statSync(icon512).size > 0
  );
}

async function run() {
  const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  if (process.argv.includes('--prepare') || !hasRequiredAssets()) {
    execSync(`${npmBin} run prepare-arenas`, {
      cwd: ROOT,
      stdio: 'inherit',
    });
  }

  if (process.argv.includes('--build') || !fs.existsSync(DIST_DIR)) {
    execSync(`${npmBin} run build`, {
      cwd: ROOT,
      stdio: 'inherit',
      env: { ...process.env, NODE_ENV: 'production', VITE_PLATFORM: 'yandex' },
    });
  }

  if (!fs.existsSync(DIST_DIR)) {
    throw new Error('dist/ directory not found. Run npm.cmd run build first.');
  }

  const files = walkFiles(DIST_DIR);
  const errors = [];

  const indexFile = files.find((f) => f.rel === 'index.html');
  if (!indexFile) {
    errors.push('Missing index.html at archive root.');
  } else {
    const html = fs.readFileSync(indexFile.full, 'utf8');
    if (!html.includes('/sdk.js')) {
      errors.push('Yandex index.html MUST include <script src="/sdk.js"></script>.');
    }
  }

  let totalBytes = 0;
  for (const file of files) {
    totalBytes += file.size;
    if (!VALID_PATH_REGEX.test(file.rel)) {
      errors.push(`Invalid filename (must be Latin/digits/-/_/./ only): ${file.rel}`);
    }
    if (/(^|\/)sdk\.js$/i.test(file.rel)) {
      errors.push('Archive must NOT bundle a fake sdk.js file.');
    }
    if (/\.(?:js|mjs)$/i.test(file.rel)) {
      const content = fs.readFileSync(file.full, 'utf8');
      if (content.includes('VKWebAppShowOrderBox')) {
        errors.push(`Yandex bundle MUST NOT include VK bridge code: ${file.rel}`);
      }
      const devMarkers = findDevReactMarkers(content);
      if (devMarkers.length > 0) {
        errors.push(
          `Yandex bundle MUST NOT contain dev-only React markers [${devMarkers.join(', ')}]: ${file.rel}`
        );
      }
    }
  }

  if (totalBytes > MAX_UNCOMPRESSED_BYTES) {
    errors.push(
      `Uncompressed build is ${(totalBytes / 1024 / 1024).toFixed(2)} MB (limit: 20 MB).`
    );
  }

  if (errors.length > 0) {
    fs.rmSync(ZIP_PATH, { force: true });
    console.error('[build-yandex-zip] Moderation validation FAILED:');
    for (const err of errors) console.error('  -', err);
    process.exit(1);
  }

  fs.mkdirSync(RELEASE_DIR, { recursive: true });
  fs.rmSync(TEMP_ZIP_PATH, { force: true });
  const output = fs.createWriteStream(TEMP_ZIP_PATH);
  const archive = archiver('zip', { zlib: { level: 9 } });

  await new Promise((resolve, reject) => {
    output.on('close', resolve);
    output.on('error', reject);
    archive.on('error', reject);
    archive.pipe(output);
    archive.directory(DIST_DIR, false);
    archive.finalize();
  });

  const zipErrors = verifyZipArchive(TEMP_ZIP_PATH, files);
  if (zipErrors.length > 0) {
    fs.rmSync(TEMP_ZIP_PATH, { force: true });
    fs.rmSync(ZIP_PATH, { force: true });
    console.error('[build-yandex-zip] Moderation post-zip validation FAILED:');
    for (const err of zipErrors) console.error('  -', err);
    process.exit(1);
  }

  fs.rmSync(ZIP_PATH, { force: true });
  fs.renameSync(TEMP_ZIP_PATH, ZIP_PATH);

  const zipBytes = fs.statSync(ZIP_PATH).size;
  console.log('[build-yandex-zip] Moderation validation PASSED!');
  console.log(`  Files:        ${files.length}`);
  console.log(`  Uncompressed: ${(totalBytes / 1024 / 1024).toFixed(2)} MB / 20 MB limit`);
  console.log(`  Zip size:     ${(zipBytes / 1024 / 1024).toFixed(2)} MB`);
  console.log(`  Output:       ${ZIP_PATH}`);
}

run().catch((err) => {
  fs.rmSync(TEMP_ZIP_PATH, { force: true });
  console.error('[build-yandex-zip] Error:', err);
  process.exit(1);
});
