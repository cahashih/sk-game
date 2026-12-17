// Export the approved transparent sheets into individual cards, without resizing the rest of the UI.
import sharp from 'sharp';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const [file, type, output = 'public/ui/gear'] = process.argv.slice(2);
if (!file || !['boots', 'kit'].includes(type)) {
  throw new Error('Usage: node scripts/pack-equipment.mjs sheet.png boots|kit [output]');
}
const sheet = sharp(file);
const { width, height, hasAlpha } = await sheet.metadata();
const [w, h] = type === 'boots' ? [1254, 1254] : [1536, 1024];
if (w !== width || h !== height || !hasAlpha) throw new Error('Unexpected artwork format');
await mkdir(output, { recursive: true });
async function sprite(name, left, top, right, bottom, maxWidth, maxHeight) {
  await sheet
    .clone()
    .extract({ left, top, width: right - left, height: bottom - top })
    .resize(maxWidth, maxHeight, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 90, alphaQuality: 95 })
    .toFile(join(output, name + '.webp'));
}
if (type === 'boots') {
  const names = ['club', 'thermo', 'carbon', 'arc', 'drive', 'flow'];
  for (const [i, name] of names.entries()) {
    const row = Math.floor(i / 2);
    const y = [42, 438, 820, 1210];
    const cut = [631, 634, 629][row];
    await sprite('boots_' + name, i % 2 ? cut : 0, y[row], i % 2 ? w : cut, y[row + 1], 620, 390);
  }
} else {
  await sprite('suit_flash', 0, 0, 486, h, 240, 480);
  await sprite('suit_tide', 486, 0, 966, h, 240, 480);
  await sprite('visor_amber', 966, 40, w, 350, 448, 254);
  await sprite('visor_ice', 966, 350, w, 657, 448, 254);
  await sprite('visor_prism', 966, 657, w, 964, 448, 254);
}
