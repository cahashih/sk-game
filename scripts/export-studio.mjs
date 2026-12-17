import { build } from 'vite';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// An offline review copy. Keep the platform entry, public directory and rollup
// chunking rules completely separate from this one-file developer build.
const output = resolve(process.argv[2] ?? 'studio-dist');
const result = await build({
  configFile: false,
  publicDir: false,
  build: {
    write: false,
    target: 'es2020',
    cssCodeSplit: false,
    lib: { entry: 'src/studio/main.ts', formats: ['iife'], name: 'SkatingStudio' },
  },
});
const entries = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output);
const js = entries.find((e) => e.type === 'chunk')?.code;
const css = entries.find((e) => e.fileName.endsWith('.css'))?.source;
if (
  !js ||
  !css ||
  !js.includes('data:application/octet-stream;base64,') ||
  !js.includes('./race/pano_indoor.webp')
) {
  throw new Error('Review bundle is incomplete');
}
const pano = await readFile('public/race/pano_indoor.webp');
const code = js.replace('./race/pano_indoor.webp', 'data:image/webp;base64,' + pano.toString('base64'));
const html = (await readFile('studio.html', 'utf8'))
  .replace('</head>', () => '<style>' + css + '</style></head>')
  .replace(
    '<script type="module" src="/src/studio/main.ts"></script>',
    () => '<script>' + code.replaceAll('</script>', '<\\/script>') + '</script>'
  );
if (!html.includes('<script>') || html.includes('src="/src/studio/main.ts"')) {
  throw new Error('Review entry point was not inlined');
}
const license = await readFile('node_modules/three/LICENSE', 'utf8');
await mkdir(output, { recursive: true });
const document = html + '\n<!--\nBase mesh: MakeHuman community, CC0 1.0\n' + license + '\n-->\n';
await writeFile(resolve(output, 'skater-3d.html'), document);
console.log(resolve(output, 'skater-3d.html'), Buffer.byteLength(document));
