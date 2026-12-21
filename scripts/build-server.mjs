import path from 'node:path';
import esbuild from 'esbuild';

const ROOT = path.resolve(import.meta.dirname, '..');

await esbuild.build({
  entryPoints: [path.join(ROOT, 'server', 'src', 'index.ts')],
  outfile: path.join(ROOT, 'dist-server', 'server.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  tsconfig: path.join(ROOT, 'tsconfig.json'),
  external: ['node:sqlite'],
  minify: true,
  sourcemap: false,
  banner: {
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
});

console.log('[build-server] Built dist-server/server.mjs successfully.');
