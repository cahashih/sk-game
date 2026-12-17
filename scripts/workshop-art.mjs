// Rebuild the transparent catalogue parts, keeping the approved boot photography separate.
import sharp from 'sharp';
const svg = (body, viewBox = '0 0 760 208') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="760">${body}</svg>`;
const gradient = (id, colors, vert = true) =>
  `<linearGradient id="${id}" ${vert ? 'x2="0" y2="100%"' : ''}>${colors
    .split(' ')
    .map((color, i, l) => `<stop offset="${i / (l.length - 1)}" stop-color="#${color}"/>`)
    .join('')}</linearGradient>`;
const steel = gradient('steel', '71788e e2e6ef fdfefa 9aa4b6 dfe4ef fafbff 899ab4', false);
const black = gradient('black', '31354d 959bb8 272d47 080914 000512 39405a');
const silver = gradient('silver', 'edf5ff 959bad 444c63 838da4 ffffff 838a9a');
const gold = gradient('gold', '703305 fff3ac ffb92a f8db6b 914202 522303 fbcc54');
const rivet = (x, y, r = 8) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#silver)" stroke="#141725"/><circle cx="${x}" cy="${y}" r="${r * 0.63}" fill="#242b37"/><circle cx="${x}" cy="${y}" r="${r * 0.32}" fill="url(#steel)"/>`;
const palette = [
  'd97707 ffe991 b2540e fbc044',
  '67091f ff4b4d 9b1123 f32f3f',
  '0b2762 78cfff 1763a5 022d64',
  '783306 ffe69d f49c0d 815115',
  '085052 68f7dc 13bbad 045266',
  '2e1a60 ce8fff 7444eb 352363',
];
const bridge = (x) =>
  `<g transform="translate(${x} 0)"><path d="M0 133L16 94H96L112 133H0ZM24 120H88L82 103H30Z" fill-rule="evenodd" fill="url(#frame)" stroke="#7f4611" stroke-width="2"/>${rivet(12, 126, 5)}${rivet(99, 126, 5)}</g>`;
const blade = (i) => `<defs>${black + gold + silver + steel + gradient('frame', palette[i])}</defs>
<path d="M19 157 H741 Q738 181 714 181 Q360 184 45 181 Q22 181 19 157Z" fill="url(#steel)" stroke="#606981"/>
<path d="M34 178Q380 182 727 178" stroke="white" fill="none" stroke-width="2"/>
<path d="M19 158Q22 129 54 129H708Q738 129 741 158Z" fill="url(#${i === 0 || i === 3 ? 'gold' : i === 4 ? 'silver' : 'black'})" stroke="#1b2034"/>
${
  i === 0
    ? bridge(180) + bridge(477)
    : `
<path d="M524 134L531 112H573L578 134Z" fill="url(#black)"/>
<path d="M209 99Q257 106 354 85T531 79L580 78L565 120H529Q515 87 455 93 C354 105 297 146 209 99Z" fill="url(#frame)" stroke="#182239" stroke-width="2"/>
<path d="M225 103Q328 100 385 84 Q341 107 225 103" fill="#141725"/>
<path d="M214 94L329 89L327 96L214 101Z M481 70H581V80H481Z" fill="url(#black)"/>
<path d="M176 131Q178 80 213 93L276 118L282 131Z" fill="url(#black)" stroke="#505973"/>
<path d="M223 115 L305 96" stroke="#151629" stroke-width="5"/>${rivet(201, 108, 14)}
${i === 4 ? '<path d="M253 134H650 M260 140H690" stroke="#034f58" stroke-width="3"/><path d="M397 93Q455 78 541 86" stroke="#8affdd" stroke-width="3" fill="none"/>' : ''}
${i === 5 ? '<path d="M386 91L433 83L421 92L374 99ZM442 82L478 80L465 88L431 91Z" fill="#14132a"/><path d="M200 135H550L644 147" stroke="#bc99ff" fill="none" stroke-width="3"/>' : ''}`
}`;
const glasses = svg(
  `<defs>${black + silver + gradient('ice', '390751 a3115e fa5932 fdb942 71224f 1b1171')}</defs>
<path d="M31 246Q103 101 278 60L313 72L102 253Z M642 181Q465 16 337 56L623 255Z" fill="url(#black)" stroke="#a9bfd8" stroke-width="6"/>
<path d="M41 200Q332 99 714 129L641 305Q631 333 551 352L451 375Q423 380 402 342Q370 288 337 367Q325 409 277 402L149 369Q88 358 41 200Z" fill="url(#ice)" stroke="#282637" stroke-width="16"/>
<path d="M32 177Q324 84 727 117L708 143Q371 134 50 217Z" fill="url(#silver)"/><path d="M115 214L245 188L191 333ZM454 174L627 160L510 209Z" fill="#fff" opacity=".34"/><path d="M308 394Q354 256 425 351" fill="none" stroke="url(#black)" stroke-width="21" stroke-linecap="round"/>`,
  '0 0 760 460'
);
async function write(path, document, w) {
  await sharp(Buffer.from(document))
    .resize(w)
    .webp({ quality: 90 })
    .toFile('public/ui/' + path + '.webp');
}
for (const [i, name] of ['steel', 'sprint', 'clap_pro', 'gold_clap', 'glide', 'turn'].entries())
  await write('gear/blades_' + name, svg(blade(i)), 680);
await write('gear/visor_solar', glasses, 480);
const upper = `<path d="M158 76 Q145 26 205 18 Q365 -1 419 -92 Q434 -121 444 -133 L542 -123 Q637 -53 595 50 L572 74 Q520 67 464 71L286 100 Q189 109 158 76" fill="url(#black)" stroke="#c5dbef" stroke-width="5"/>
<path d="M403 83 Q470 -39 596 -33Q626 28 569 74Z" fill="url(#gold)"/><path d="M177 46Q367 28 449 -117" fill="none" stroke="#edcc91" stroke-width="34" stroke-linecap="round"/>
<path d="M187 36Q377 17 434 -108" fill="none" stroke="#4d221b" stroke-width="22" stroke-dasharray="12 24"/>`;
await write(
  'icons/icon_workshop',
  svg(`<g transform="rotate(-13 380 35)">${blade(1)}${upper}</g>`, '0 -285 760 627'),
  192
);
