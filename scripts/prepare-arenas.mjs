import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = path.resolve(import.meta.dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const ARENAS_DIR = path.join(PUBLIC_DIR, 'arenas');
const MANIFEST_PATH = path.join(ARENAS_DIR, 'manifest.json');

const USER_AGENT =
  'YandexGamesSpeedSkatingAssetPrep/1.0 (https://localhost; dev@yandexgames.local) Node/22';
const ASCII_NAME_RE = /^[a-zA-Z0-9._-]+$/;
const REQUEST_DELAY_MS = 550;

/**
 * 13 verified Russian & World arenas:
 * - 12 with verified Wikimedia Commons freely-licensed photos (CC0 / CC BY / CC BY-SA)
 * - 1 (kirov_dinamo) verified absent on Wikimedia Commons -> deterministic SVG fallback
 */
const ARENA_SOURCES = [
  {
    id: 'yard_sshor',
    label: 'Gorky Park SSHOR',
    cityLabel: 'Moscow 333m',
    lapLengthM: 333,
    altitudeM: 140,
    indoor: false,
    palette: { skyTop: '#16324f', skyBottom: '#3c6e91', accent: '#f59e0b', ice: '#dbeafe' },
    wikimedia: {
      thumbUrl:
        'https://thumb.wikimedia.org/wikipedia/commons/thumb/8/8c/Ice_rink_in_Gorky_Park_December_2011.jpg/1280px-Ice_rink_in_Gorky_Park_December_2011.jpg',
      sourceUrl:
        'https://commons.wikimedia.org/wiki/File:Ice_rink_in_Gorky_Park_December_2011.jpg',
      author: 'Артём Житенёв',
      license: 'CC BY 4.0',
      title: 'File:Ice rink in Gorky Park December 2011.jpg',
    },
  },
  {
    id: 'petrovka_dinamo',
    label: 'Dinamo Petrovka',
    cityLabel: 'Moscow 450m',
    lapLengthM: 450,
    altitudeM: 150,
    indoor: false,
    palette: { skyTop: '#1e293b', skyBottom: '#475569', accent: '#38bdf8', ice: '#e0f2fe' },
    wikimedia: {
      thumbUrl:
        'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a6/Dinamo_ice_rink_in_Moscow.jpg/1280px-Dinamo_ice_rink_in_Moscow.jpg',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Dinamo_ice_rink_in_Moscow.jpg',
      author: 'Главархив Москвы',
      license: 'CC BY 4.0',
      title: 'File:Dinamo ice rink in Moscow.jpg',
    },
  },
  {
    id: 'chistye_prudy_500',
    label: 'Chistye Prudy Oval',
    cityLabel: 'Moscow 500m',
    lapLengthM: 500,
    altitudeM: 145,
    indoor: false,
    palette: { skyTop: '#1e1b4b', skyBottom: '#3b5284', accent: '#fbbf24', ice: '#e2e8f0' },
    wikimedia: {
      thumbUrl:
        'https://thumb.wikimedia.org/wikipedia/commons/thumb/9/9a/History_of_ice_sports_in_Moscow_07.jpg/1280px-History_of_ice_sports_in_Moscow_07.jpg',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:History_of_ice_sports_in_Moscow_07.jpg',
      author: 'Главархив Москвы',
      license: 'CC BY 4.0',
      title: 'File:History of ice sports in Moscow 07.jpg',
    },
  },
  {
    id: 'kirov_dinamo',
    label: 'Dinamo Stadium',
    cityLabel: 'Kirov 400m',
    lapLengthM: 400,
    altitudeM: 155,
    indoor: false,
    palette: { skyTop: '#0f2942', skyBottom: '#1e4d7b', accent: '#60a5fa', ice: '#e0f2fe' },
    wikimedia: null,
  },
  {
    id: 'yekaterinburg_yunost',
    label: 'Yunost Arena',
    cityLabel: 'Yekaterinburg 400m',
    lapLengthM: 400,
    altitudeM: 255,
    indoor: false,
    palette: { skyTop: '#172554', skyBottom: '#2563eb', accent: '#f97316', ice: '#dbeafe' },
    wikimedia: {
      thumbUrl:
        'https://thumb.wikimedia.org/wikipedia/commons/thumb/3/3f/Aerial_views_of_Yekaterinburg_%282023-02-11%29_-_1.jpg/1280px-Aerial_views_of_Yekaterinburg_%282023-02-11%29_-_1.jpg',
      sourceUrl:
        'https://commons.wikimedia.org/wiki/File:Aerial_views_of_Yekaterinburg_(2023-02-11)_-_1.jpg',
      author: 'Vyacheslav Bukharov',
      license: 'CC BY-SA 4.0',
      title: 'File:Aerial views of Yekaterinburg (2023-02-11) - 1.jpg',
    },
  },
  {
    id: 'chelyabinsk_molniya',
    label: 'Uralskaya Molniya',
    cityLabel: 'Chelyabinsk 400m',
    lapLengthM: 400,
    altitudeM: 222,
    indoor: true,
    palette: { skyTop: '#09192b', skyBottom: '#164e63', accent: '#22d3ee', ice: '#ecfeff' },
    wikimedia: {
      thumbUrl:
        'https://thumb.wikimedia.org/wikipedia/commons/thumb/6/64/Sports_arena_%2813125585255%29.jpg/1280px-Sports_arena_%2813125585255%29.jpg',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Sports_arena_(13125585255).jpg',
      author: 'Sergey Ksen',
      license: 'CC BY 2.0',
      title: 'File:Sports arena (13125585255).jpg',
    },
  },
  {
    id: 'kolomna_center',
    label: 'Kolomna Center',
    cityLabel: 'Kolomna 400m',
    lapLengthM: 400,
    altitudeM: 120,
    indoor: true,
    palette: { skyTop: '#0c1e38', skyBottom: '#1d4ed8', accent: '#38bdf8', ice: '#eff6ff' },
    wikimedia: {
      thumbUrl:
        'https://thumb.wikimedia.org/wikipedia/commons/thumb/e/e9/2016-02-11_-_Kolomna_Skating_Center_-_Photo_2.jpg/1280px-2016-02-11_-_Kolomna_Skating_Center_-_Photo_2.jpg',
      sourceUrl:
        'https://commons.wikimedia.org/wiki/File:2016-02-11_-_Kolomna_Skating_Center_-_Photo_2.jpg',
      author: 'Voltmetro',
      license: 'CC0',
      title: 'File:2016-02-11 - Kolomna Skating Center - Photo 2.jpg',
    },
  },
  {
    id: 'moscow_krylatskoye',
    label: 'Krylatskoye Ice Palace',
    cityLabel: 'Moscow 400m',
    lapLengthM: 400,
    altitudeM: 80,
    indoor: true,
    palette: { skyTop: '#111827', skyBottom: '#1e3a8a', accent: '#ef4444', ice: '#e0f2fe' },
    wikimedia: {
      thumbUrl:
        'https://thumb.wikimedia.org/wikipedia/commons/thumb/f/f2/2015-03-13_-_Krylatskoe_Ice_Palace_-_Photo_2.jpg/1280px-2015-03-13_-_Krylatskoe_Ice_Palace_-_Photo_2.jpg',
      sourceUrl:
        'https://commons.wikimedia.org/wiki/File:2015-03-13_-_Krylatskoe_Ice_Palace_-_Photo_2.jpg',
      author: 'Voltmetro',
      license: 'CC0',
      title: 'File:2015-03-13 - Krylatskoe Ice Palace - Photo 2.jpg',
    },
  },
  {
    id: 'irkutsk_baikal',
    label: 'Baikal Ice Palace',
    cityLabel: 'Irkutsk 400m',
    lapLengthM: 400,
    altitudeM: 432,
    indoor: true,
    palette: { skyTop: '#082f49', skyBottom: '#0284c7', accent: '#7dd3fc', ice: '#f0f9ff' },
    wikimedia: {
      thumbUrl:
        'https://thumb.wikimedia.org/wikipedia/commons/thumb/8/80/%D0%9B%D0%B5%D0%B4%D0%BE%D0%B2%D1%8B%D0%B9_%D0%B4%D0%B2%D0%BE%D1%80%D0%B5%D1%86_%22%D0%91%D0%B0%D0%B9%D0%BA%D0%B0%D0%BB%22_%D0%B7%D0%B8%D0%BC%D0%BE%D0%B9.jpg/1280px-%D0%9B%D0%B5%D0%B4%D0%BE%D0%B2%D1%8B%D0%B9_%D0%B4%D0%B2%D0%BE%D1%80%D0%B5%D1%86_%22%D0%91%D0%B0%D0%B9%D0%BA%D0%B0%D0%BB%22_%D0%B7%D0%B8%D0%BC%D0%BE%D0%B9.jpg',
      sourceUrl:
        'https://commons.wikimedia.org/wiki/File:%D0%9B%D0%B5%D0%B4%D0%BE%D0%B2%D1%8B%D0%B9_%D0%B4%D0%B2%D0%BE%D1%80%D0%B5%D1%86_%22%D0%91%D0%B0%D0%B9%D0%BA%D0%B0%D0%BB%22_%D0%B7%D0%B8%D0%BC%D0%BE%D0%B9.jpg',
      author: 'Bobby irk',
      license: 'CC BY-SA 4.0',
      title: 'File:Ледовый дворец "Байкал" зимой.jpg',
    },
  },
  {
    id: 'almaty_medeo',
    label: 'Medeo High-Mountain',
    cityLabel: 'Almaty 1691m',
    lapLengthM: 400,
    altitudeM: 1691,
    indoor: false,
    palette: { skyTop: '#0f172a', skyBottom: '#0369a1', accent: '#fbbf24', ice: '#e0f2fe' },
    wikimedia: {
      thumbUrl:
        'https://thumb.wikimedia.org/wikipedia/commons/thumb/0/03/12_%D0%A1%D0%BF%D0%BE%D1%80%D1%82%D0%BA%D0%BE%D0%BC%D0%BF%D0%BB%D0%B5%D0%BA%D1%81_%D0%9C%D0%B5%D0%B4%D0%B5%D0%BE.jpg/1280px-12_%D0%A1%D0%BF%D0%BE%D1%80%D1%82%D0%BA%D0%BE%D0%BC%D0%BF%D0%BB%D0%B5%D0%BA%D1%81_%D0%9C%D0%B5%D0%B4%D0%B5%D0%BE.jpg',
      sourceUrl:
        'https://commons.wikimedia.org/wiki/File:12_%D0%A1%D0%BF%D0%BE%D1%80%D1%82%D0%BA%D0%BE%D0%BC%D0%BF%D0%BB%D0%B5%D0%BA%D1%81_%D0%9C%D0%B5%D0%B4%D0%B5%D0%BE.jpg',
      author: 'Marat Rysbekov',
      license: 'CC BY-SA 4.0',
      title: 'File:12 Спорткомплекс Медео.jpg',
    },
  },
  {
    id: 'heerenveen_thialf',
    label: 'Thialf Ice Arena',
    cityLabel: 'Heerenveen 400m',
    lapLengthM: 400,
    altitudeM: 1,
    indoor: true,
    palette: { skyTop: '#1e1b4b', skyBottom: '#c2410c', accent: '#fb923c', ice: '#eff6ff' },
    wikimedia: {
      thumbUrl:
        'https://thumb.wikimedia.org/wikipedia/commons/thumb/8/82/2015_World_Single_Distance_Speed_Skating_Championships%2C_Thialf_Heerenveen.jpg/1280px-2015_World_Single_Distance_Speed_Skating_Championships%2C_Thialf_Heerenveen.jpg',
      sourceUrl:
        'https://commons.wikimedia.org/wiki/File:2015_World_Single_Distance_Speed_Skating_Championships,_Thialf_Heerenveen.jpg',
      author: 'Sander.v.Ginkel',
      license: 'CC BY-SA 4.0',
      title: 'File:2015 World Single Distance Speed Skating Championships, Thialf Heerenveen.jpg',
    },
  },
  {
    id: 'calgary_oval',
    label: 'Olympic Oval Calgary',
    cityLabel: 'Calgary 1105m',
    lapLengthM: 400,
    altitudeM: 1105,
    indoor: true,
    palette: { skyTop: '#0f172a', skyBottom: '#334155', accent: '#ef4444', ice: '#f8fafc' },
    wikimedia: {
      thumbUrl:
        'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/19/Olympic_Oval_Long_Track_%E2%80%93_Calgary_%28CAN%29.jpg/1280px-Olympic_Oval_Long_Track_%E2%80%93_Calgary_%28CAN%29.jpg',
      sourceUrl:
        'https://commons.wikimedia.org/wiki/File:Olympic_Oval_Long_Track_%E2%80%93_Calgary_(CAN).jpg',
      author: 'Ucalgaryoval',
      license: 'CC BY-SA 4.0',
      title: 'File:Olympic Oval Long Track – Calgary (CAN).jpg',
    },
  },
  {
    id: 'salt_lake_utah',
    label: 'Utah Olympic Oval',
    cityLabel: 'Salt Lake 1425m',
    lapLengthM: 400,
    altitudeM: 1425,
    indoor: true,
    palette: { skyTop: '#0b192c', skyBottom: '#1e3a8a', accent: '#38bdf8', ice: '#f0f9ff' },
    wikimedia: {
      thumbUrl:
        'https://thumb.wikimedia.org/wikipedia/commons/thumb/2/21/Utah_Olympic_Oval_%28USA%29.jpg/1280px-Utah_Olympic_Oval_%28USA%29.jpg',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Utah_Olympic_Oval_(USA).jpg',
      author: 'Ken Lund',
      license: 'CC BY-SA 2.0',
      title: 'File:Utah Olympic Oval (USA).jpg',
    },
  },
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildArenaFallbackSvg(arena) {
  const { skyTop, skyBottom, accent, ice } = arena.palette;
  const isHighMountain = arena.altitudeM >= 1000;
  const roofSvg = arena.indoor
    ? `
      <path d="M0,150 Q480,35 960,150 L960,0 L0,0 Z" fill="#0b1220" opacity="0.72"/>
      <path d="M40,145 Q480,55 920,145" stroke="${accent}" stroke-width="3" fill="none" opacity="0.45"/>
      <g fill="#f8fafc" opacity="0.85">
        <rect x="200" y="72" width="38" height="10" rx="4"/>
        <rect x="340" y="54" width="38" height="10" rx="4"/>
        <rect x="461" y="48" width="38" height="10" rx="4"/>
        <rect x="582" y="54" width="38" height="10" rx="4"/>
        <rect x="722" y="72" width="38" height="10" rx="4"/>
      </g>`
    : isHighMountain
      ? `
      <polygon points="0,245 140,120 270,210 420,92 590,220 750,108 960,235 960,275 0,275" fill="#1e293b" opacity="0.78"/>
      <polygon points="420,92 380,145 458,145" fill="#f8fafc" opacity="0.55"/>
      <polygon points="750,108 712,155 788,155" fill="#f8fafc" opacity="0.5"/>`
      : `
      <g fill="#0f172a" opacity="0.55">
        <rect x="45" y="155" width="70" height="110" rx="3"/>
        <rect x="135" y="130" width="55" height="135" rx="3"/>
        <rect x="210" y="165" width="85" height="100" rx="3"/>
        <rect x="680" y="145" width="80" height="120" rx="3"/>
        <rect x="780" y="125" width="60" height="140" rx="3"/>
        <rect x="855" y="160" width="65" height="105" rx="3"/>
      </g>
      <circle cx="195" cy="95" r="7" fill="#fef08a" opacity="0.9"/>
      <circle cx="765" cy="95" r="7" fill="#fef08a" opacity="0.9"/>`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 540" width="960" height="540">
  <defs>
    <linearGradient id="sky_${arena.id}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${skyTop}"/>
      <stop offset="100%" stop-color="${skyBottom}"/>
    </linearGradient>
    <linearGradient id="ice_${arena.id}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${ice}"/>
      <stop offset="100%" stop-color="#93c5fd"/>
    </linearGradient>
  </defs>
  <rect width="960" height="540" fill="url(#sky_${arena.id})"/>
  ${roofSvg}
  <ellipse cx="480" cy="395" rx="430" ry="138" fill="#1e293b" stroke="${accent}" stroke-width="4" opacity="0.92"/>
  <ellipse cx="480" cy="395" rx="395" ry="118" fill="url(#ice_${arena.id})"/>
  <ellipse cx="480" cy="395" rx="355" ry="96" fill="none" stroke="#38bdf8" stroke-width="3" stroke-dasharray="12 8" opacity="0.75"/>
  <ellipse cx="480" cy="395" rx="315" ry="74" fill="#0f172a" opacity="0.16"/>
  <g fill="#f97316">
    <rect x="135" y="348" width="12" height="7" rx="2"/>
    <rect x="108" y="392" width="12" height="7" rx="2"/>
    <rect x="135" y="436" width="12" height="7" rx="2"/>
    <rect x="813" y="348" width="12" height="7" rx="2"/>
    <rect x="840" y="392" width="12" height="7" rx="2"/>
    <rect x="813" y="436" width="12" height="7" rx="2"/>
  </g>
  <line x1="480" y1="470" x2="480" y2="513" stroke="#ef4444" stroke-width="4"/>
  <rect x="28" y="24" width="320" height="66" rx="12" fill="#020617" opacity="0.72" stroke="${accent}" stroke-width="1.5"/>
  <text x="46" y="53" font-family="Arial, sans-serif" font-size="22" font-weight="700" fill="#f8fafc">${escapeXml(arena.label)}</text>
  <text x="46" y="76" font-family="Arial, sans-serif" font-size="14" font-weight="600" fill="#bae6fd">${escapeXml(arena.cityLabel)} | ${arena.lapLengthM}m | ${arena.altitudeM}m ASL</text>
</svg>
`;
}

function buildGameIconSvg() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0a1628"/>
      <stop offset="55%" stop-color="#112e51"/>
      <stop offset="100%" stop-color="#07111f"/>
    </linearGradient>
    <linearGradient id="blade" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#e0f2fe"/>
      <stop offset="60%" stop-color="#38bdf8"/>
      <stop offset="100%" stop-color="#f8fafc"/>
    </linearGradient>
    <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#fde047"/>
      <stop offset="100%" stop-color="#f59e0b"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="96" fill="url(#bg)"/>
  <ellipse cx="256" cy="285" rx="196" ry="126" fill="none" stroke="#1e3a5f" stroke-width="34"/>
  <ellipse cx="256" cy="285" rx="196" ry="126" fill="none" stroke="#38bdf8" stroke-width="10"/>
  <ellipse cx="256" cy="285" rx="164" ry="96" fill="none" stroke="#ef4444" stroke-width="6" stroke-dasharray="16 10"/>
  <path d="M88,332 L364,296 C410,290 434,274 446,252 L428,244 C414,264 394,274 360,278 L88,314 Z" fill="url(#blade)"/>
  <path d="M168,292 L202,164 L286,164 L318,228 L384,244 C402,248 410,264 396,274 L168,292 Z" fill="#0f172a" stroke="#e0f2fe" stroke-width="6"/>
  <path d="M214,198 L272,198 L286,230 L206,230 Z" fill="#ef4444"/>
  <circle cx="378" cy="126" r="46" fill="url(#gold)"/>
  <polygon points="378,94 388,116 412,118 394,134 400,158 378,145 356,158 362,134 344,118 368,116" fill="#0a1628"/>
</svg>
`;
}

async function fetchImageWithRetry(url, maxAttempts = 3) {
  let lastError = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'image/jpeg,image/png,image/webp,image/*;q=0.8',
        },
        redirect: 'follow',
      });
      if (res.status === 429 || res.status === 503) {
        const waitMs = 1500 * attempt;
        console.warn(`[prepare-arenas] HTTP ${res.status} on ${url}; retrying in ${waitMs}ms...`);
        await sleep(waitMs);
        continue;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`);
      }
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.startsWith('image/')) {
        throw new Error(`Unexpected content-type: ${contentType}`);
      }
      const arr = await res.arrayBuffer();
      const buf = Buffer.from(arr);
      if (buf.byteLength <= 2048) {
        throw new Error(`Image payload too small (${buf.byteLength} bytes)`);
      }
      return buf;
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts) {
        await sleep(1000 * attempt);
      }
    }
  }
  throw lastError ?? new Error('Download failed');
}

async function run() {
  const force = process.argv.includes('--force');
  const offline = process.argv.includes('--offline');

  fs.mkdirSync(PUBLIC_DIR, { recursive: true });
  fs.mkdirSync(ARENAS_DIR, { recursive: true });

  // The download list covers only a subset of the map. Keep manually
  // credited locations (including Vologda) and never overwrite a broken
  // manifest with a partial one.
  const existingManifest = fs.existsSync(MANIFEST_PATH)
    ? JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'))
    : null;
  const manifestArenas = { ...existingManifest?.arenas };
  let downloadedCount = 0;

  for (let i = 0; i < ARENA_SOURCES.length; i++) {
    const arena = ARENA_SOURCES[i];
    if (!ASCII_NAME_RE.test(arena.id)) {
      throw new Error(`Arena id must be ASCII: ${arena.id}`);
    }
    const svgFilename = `${arena.id}.svg`;
    const svgPath = path.join(ARENAS_DIR, svgFilename);
    const svgContent = buildArenaFallbackSvg(arena);
    fs.writeFileSync(svgPath, svgContent, 'utf8');

    const fallbackSvgPath = `./arenas/${svgFilename}`;
    const prevEntry = manifestArenas[arena.id];
    const webpFilename = `${arena.id}.webp`;
    const webpPath = path.join(ARENAS_DIR, webpFilename);
    const localPath = `./arenas/${webpFilename}`;
    if (
      prevEntry?.localPath === localPath &&
      fs.existsSync(webpPath) &&
      fs.statSync(webpPath).size > 4096 &&
      (!arena.wikimedia || ((offline || !force) && prevEntry.hasRealPhoto))
    ) {
      // Reusing the existing bitmap also reuses its author and licence.
      continue;
    }

    if (!arena.wikimedia) {
      const bytes = fs.statSync(svgPath).size;
      manifestArenas[arena.id] = {
        localPath: fallbackSvgPath,
        fallbackSvgPath,
        bytes,
        sourceUrl: 'local:fallback-svg',
        author: 'Speed Skating Pro (Procedural SVG)',
        license: 'CC0-1.0',
        title: `${arena.label} (Procedural Vector Arena)`,
        hasRealPhoto: false,
      };
      console.log(`[prepare-arenas] ${arena.id}: procedural SVG fallback (${bytes} B)`);
      continue;
    }

    let hasRealPhoto = false;
    if (!offline) {
      if (i > 0) {
        await sleep(REQUEST_DELAY_MS);
      }
      try {
        const rawBuf = await fetchImageWithRetry(arena.wikimedia.thumbUrl);
        await sharp(rawBuf)
          .resize(960, 540, { fit: 'cover', position: 'centre' })
          .webp({ quality: 80 })
          .toFile(webpPath);
        hasRealPhoto = true;
        downloadedCount++;
        console.log(
          `[prepare-arenas] ${arena.id}: downloaded & converted (${fs.statSync(webpPath).size} B)`
        );
      } catch (err) {
        console.warn(
          `[prepare-arenas] WARNING ${arena.id}: Wikimedia fetch failed (${err.message}); rendering fallback .webp from SVG.`
        );
        if (!fs.existsSync(webpPath) || force) {
          await sharp(Buffer.from(svgContent)).webp({ quality: 82 }).toFile(webpPath);
        }
        hasRealPhoto = false;
      }
    } else if (!fs.existsSync(webpPath)) {
      await sharp(Buffer.from(svgContent)).webp({ quality: 82 }).toFile(webpPath);
      hasRealPhoto = false;
    }

    const bytes = fs.statSync(webpPath).size;
    manifestArenas[arena.id] = {
      localPath,
      fallbackSvgPath,
      bytes,
      sourceUrl: arena.wikimedia.sourceUrl,
      author: arena.wikimedia.author,
      license: arena.wikimedia.license,
      title: arena.wikimedia.title,
      hasRealPhoto,
    };
  }

  // Generate 512x512 and 256x256 PNG icons
  const iconSvgBuf = Buffer.from(buildGameIconSvg());
  const icon512Path = path.join(PUBLIC_DIR, 'icon-512.png');
  const icon256Path = path.join(PUBLIC_DIR, 'vk-icon-256.png');

  await sharp(iconSvgBuf).resize(512, 512).png({ compressionLevel: 9 }).toFile(icon512Path);
  await sharp(iconSvgBuf).resize(256, 256).png({ compressionLevel: 9 }).toFile(icon256Path);

  const manifest = {
    generatedAt: new Date().toISOString(),
    arenaCount: Object.keys(manifestArenas).length,
    realPhotoCount: Object.values(manifestArenas).filter((a) => a.hasRealPhoto).length,
    arenas: manifestArenas,
  };
  fs.writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  // Integrity check for all generated files
  for (const filename of fs.readdirSync(ARENAS_DIR)) {
    if (!ASCII_NAME_RE.test(filename)) {
      throw new Error(`Non-ASCII filename in public/arenas: ${filename}`);
    }
    const stat = fs.statSync(path.join(ARENAS_DIR, filename));
    if (stat.size <= 0) {
      throw new Error(`Empty file in public/arenas: ${filename}`);
    }
  }
  for (const iconPath of [icon512Path, icon256Path]) {
    if (!fs.existsSync(iconPath) || fs.statSync(iconPath).size <= 0) {
      throw new Error(`Missing or empty icon: ${iconPath}`);
    }
  }

  console.log(
    `[prepare-arenas] Done: ${manifest.arenaCount} arenas (${downloadedCount} newly downloaded), icons OK.`
  );
}

run().catch((err) => {
  console.error('[prepare-arenas] Fatal error:', err);
  process.exit(1);
});
