import { describe, expect, it } from 'vitest';
import {
  assertDirectoryMatchesZip,
  assertProductionReactBundle,
  assertVkCompliance,
  assertYandexCompliance,
  DEV_REACT_MARKER_REGEX,
  DEV_REACT_MARKERS,
  findDevReactAssets,
  resolveNpmCommandEnv,
  type BundleFileEntry,
  type BundleInspectionResult,
} from '../e2e-tests/helpers/bundle-inspector';

function createSyntheticBundle(options: {
  sourcePath?: string;
  sourceKind: 'directory' | 'zip';
  files: Record<string, string>;
  includeAssetDirEntry?: boolean;
  totalBytesOverride?: number;
}): BundleInspectionResult {
  const entries: BundleFileEntry[] = [];
  if (options.includeAssetDirEntry) {
    entries.push({ name: 'assets/', isDirectory: true, uncompressedSize: 0 });
  }
  let totalUncompressedBytes = 0;
  for (const [name, content] of Object.entries(options.files)) {
    const size = Buffer.byteLength(content, 'utf8');
    totalUncompressedBytes += size;
    entries.push({ name, isDirectory: false, uncompressedSize: size });
  }

  return {
    sourcePath: options.sourcePath ?? `synthetic-${options.sourceKind}`,
    sourceKind: options.sourceKind,
    entries,
    totalUncompressedBytes: options.totalBytesOverride ?? totalUncompressedBytes,
    compressedFileBytes: options.sourceKind === 'zip' ? totalUncompressedBytes : null,
    hasRootIndexHtml: Object.prototype.hasOwnProperty.call(options.files, 'index.html'),
    invalidPaths: [],
    hasSdkJs: Object.keys(options.files).some((name) => /(^|\/)sdk\.js$/i.test(name)),
    readEntryBuffer: (entryName: string) => {
      if (!Object.prototype.hasOwnProperty.call(options.files, entryName)) {
        throw new Error(`Missing synthetic entry "${entryName}"`);
      }
      return Buffer.from(options.files[entryName], 'utf8');
    },
    readTextEntry: (entryName: string) => {
      if (!Object.prototype.hasOwnProperty.call(options.files, entryName)) {
        throw new Error(`Missing synthetic entry "${entryName}"`);
      }
      return options.files[entryName];
    },
  };
}

describe('resolveNpmCommandEnv', () => {
  it('forces NODE_ENV=production for build scripts even when Vitest sets NODE_ENV=test', () => {
    const baseEnv: Record<string, string | undefined> = {
      NODE_ENV: 'test',
      VITE_PLATFORM: 'vk',
      PATH: '/usr/bin',
    };
    const snapshot = { ...baseEnv };

    const plainBuildEnv = resolveNpmCommandEnv(['run', 'build'], baseEnv);
    expect(plainBuildEnv.NODE_ENV).toBe('production');
    expect(plainBuildEnv.VITE_PLATFORM).toBe('yandex');

    const vkBuildEnv = resolveNpmCommandEnv(['run', 'build:vk'], baseEnv);
    expect(vkBuildEnv.NODE_ENV).toBe('production');
    expect(vkBuildEnv.VITE_PLATFORM).toBe('vk');

    const yandexBuildEnv = resolveNpmCommandEnv(['run', 'build:yandex'], baseEnv);
    expect(yandexBuildEnv.NODE_ENV).toBe('production');

    // Original baseEnv must never be mutated
    expect(baseEnv).toEqual(snapshot);
  });

  it('preserves baseEnv.NODE_ENV for non-build commands and honors explicit overrides', () => {
    const baseEnv: Record<string, string | undefined> = {
      NODE_ENV: 'test',
      VITE_PLATFORM: 'vk',
    };

    const typecheckEnv = resolveNpmCommandEnv(['run', 'typecheck'], baseEnv);
    expect(typecheckEnv.NODE_ENV).toBe('test');
    expect(typecheckEnv.VITE_PLATFORM).toBe('vk');

    const overriddenBuildEnv = resolveNpmCommandEnv(
      ['run', 'build'],
      baseEnv,
      { NODE_ENV: 'staging', VITE_PLATFORM: 'vk' }
    );
    expect(overriddenBuildEnv.NODE_ENV).toBe('staging');
    expect(overriddenBuildEnv.VITE_PLATFORM).toBe('vk');
  });
});

describe('Dev-React Bundle Guardrails & Compliance', () => {
  it('detects every dev-only React marker in .js and .mjs assets for directory and zip bundles', () => {
    expect(DEV_REACT_MARKERS.length).toBeGreaterThanOrEqual(6);

    for (const marker of DEV_REACT_MARKERS) {
      expect(DEV_REACT_MARKER_REGEX.test(marker)).toBe(true);

      for (const sourceKind of ['directory', 'zip'] as const) {
        const vkDirty = createSyntheticBundle({
          sourceKind,
          files: {
            'index.html': '<!doctype html><html><head></head><body></body></html>',
            'assets/vendor-dev.js': `/* ${marker} */ export const x = 1;`,
          },
        });
        expect(findDevReactAssets(vkDirty)).toEqual(['assets/vendor-dev.js']);
        const prodErrs = assertProductionReactBundle(vkDirty);
        expect(prodErrs).toHaveLength(1);
        expect(prodErrs[0]).toContain('assets/vendor-dev.js');

        const vkErrs = assertVkCompliance(vkDirty);
        expect(vkErrs.some((e) => e.includes('assets/vendor-dev.js'))).toBe(true);

        const yandexDirty = createSyntheticBundle({
          sourceKind,
          files: {
            'index.html': '<!doctype html><html><head><script src="/sdk.js"></script></head><body></body></html>',
            'assets/entry-dev.mjs': `console.log("${marker}");`,
          },
        });
        const yandexErrs = assertYandexCompliance(yandexDirty);
        expect(yandexErrs.some((e) => e.includes('assets/entry-dev.mjs'))).toBe(true);
      }
    }
  });

  it('accepts clean production React bundles for both VK and Yandex', () => {
    const cleanVk = createSyntheticBundle({
      sourceKind: 'zip',
      files: {
        'index.html': '<!doctype html><html><head><meta property="og:type" content="website" /></head><body></body></html>',
        'assets/vendor-prod.js': '/* react.production.js */ function jsx(t,p){return{type:t,props:p}}',
        'assets/index-prod.js': 'console.log("vk-ready");',
      },
    });
    expect(findDevReactAssets(cleanVk)).toEqual([]);
    expect(assertProductionReactBundle(cleanVk)).toEqual([]);
    expect(assertVkCompliance(cleanVk)).toEqual([]);

    const cleanYandex = createSyntheticBundle({
      sourceKind: 'directory',
      files: {
        'index.html': '<!doctype html><html><head><script src="/sdk.js"></script></head><body></body></html>',
        'assets/vendor-prod.js': '/* react-dom.production.min.js */ export const v=19;',
        'assets/index-prod.js': 'window.YaGames?.init?.();',
      },
    });
    expect(findDevReactAssets(cleanYandex)).toEqual([]);
    expect(assertProductionReactBundle(cleanYandex)).toEqual([]);
    expect(assertYandexCompliance(cleanYandex)).toEqual([]);
  });
});

describe('assertDirectoryMatchesZip', () => {
  it('passes when directory and zip contain identical files regardless of zip directory entries', () => {
    const files = {
      'index.html': '<!doctype html><html></html>',
      'assets/vendor-abc.js': 'export const ok = true;',
    };
    const dir = createSyntheticBundle({ sourceKind: 'directory', files });
    const zip = createSyntheticBundle({
      sourceKind: 'zip',
      files,
      includeAssetDirEntry: true,
    });

    expect(assertDirectoryMatchesZip(dir, zip)).toEqual([]);
  });

  it('reports missing files, extra files, and byte size mismatches', () => {
    const dir = createSyntheticBundle({
      sourceKind: 'directory',
      files: {
        'index.html': '<!doctype html><html></html>',
        'assets/vendor-abc.js': 'export const ok = true;',
      },
    });
    const mismatchedZip = createSyntheticBundle({
      sourceKind: 'zip',
      files: {
        'index.html': '<!doctype html><html></html>',
        'assets/vendor-abc.js': 'export const ok = false;',
        'assets/stale.js': 'old();',
      },
    });

    const errors = assertDirectoryMatchesZip(dir, mismatchedZip);
    expect(errors.length).toBeGreaterThanOrEqual(3);
    expect(errors.some((e) => e.includes('Size mismatch'))).toBe(true);
    expect(errors.some((e) => e.includes('Extra entry "assets/stale.js"'))).toBe(true);
    expect(errors.some((e) => e.includes('Total uncompressed byte mismatch'))).toBe(true);
  });
});
