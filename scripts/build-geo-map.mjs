import fs from 'node:fs';
import path from 'node:path';

const GEO_DIR =
  process.argv[2] ||
  'C:/Users/shiaa.INVEST/.gemini/antigravity/brain/2a7d2b3f-011d-4af0-a06a-a7ccbc6b4015/scratch/ne-geojson';
const OUT_FILE = path.resolve(
  'c:/Users/shiaa.INVEST/source/repos/YandexGames/games/09-speed-skating-pro/src/config/geoMapData.ts'
);

const VIEW_W = 1000;
const VIEW_H = 560;
const DEG = Math.PI / 180;

// Web Mercator (EPSG:3857) matching Yandex Maps / OpenStreetMap / Google Maps orientation:
// meridians are strictly vertical (X strictly increases West -> East) and
// parallels are strictly horizontal (Y strictly increases North -> South).
const RUSSIA_MERC_MAX_LAT = 75.5;
const RUSSIA_MERC_MIN_LAT = 37;

function wrapRussiaLon(lon) {
  return lon < -100 ? lon + 360 : lon;
}

function rawMercator(lon, lat, wrap = false) {
  const clampedLat = Math.max(-62, Math.min(77, lat));
  const useLon = wrap ? wrapRussiaLon(lon) : lon;
  return {
    x: useLon * DEG,
    y: -Math.log(Math.tan(Math.PI / 4 + (clampedLat * DEG) / 2)),
  };
}

const countries = JSON.parse(
  fs.readFileSync(path.join(GEO_DIR, 'ne_50m_admin_0_countries.geojson'), 'utf8')
);
const admin1 = JSON.parse(
  fs.readFileSync(path.join(GEO_DIR, 'ne_50m_admin_1_states_provinces_lines.geojson'), 'utf8')
);
const lakes = JSON.parse(fs.readFileSync(path.join(GEO_DIR, 'ne_50m_lakes.geojson'), 'utf8'));
const rivers = JSON.parse(
  fs.readFileSync(path.join(GEO_DIR, 'ne_50m_rivers_lake_centerlines.geojson'), 'utf8')
);

function getCountryRings(feature) {
  const g = feature.geometry;
  if (!g) return [];
  if (g.type === 'Polygon') return [g.coordinates[0]];
  if (g.type === 'MultiPolygon') return g.coordinates.map((poly) => poly[0]);
  return [];
}

function getLineStrings(feature) {
  const g = feature.geometry;
  if (!g) return [];
  if (g.type === 'LineString') return [g.coordinates];
  if (g.type === 'MultiLineString') return g.coordinates;
  return [];
}

const rusFeature = countries.features.find((f) => f.properties.ADM0_A3 === 'RUS');
if (!rusFeature) throw new Error('Russia feature not found in countries GeoJSON');

// Fit Russia mainland (19.0E..191.0E, 40.5N..75.5N) cleanly into viewBox 1000x560
const rMin = rawMercator(19.0, RUSSIA_MERC_MAX_LAT, true);
const rMax = rawMercator(190.5, 40.5, true);
const padX = 18;
const padY = 18;
const availW = VIEW_W - padX * 2;
const availH = VIEW_H - padY * 2;
const rawW = rMax.x - rMin.x;
const rawH = rMax.y - rMin.y;
const rusScale = Math.min(availW / rawW, availH / rawH);
const rusOffsetX = padX + (availW - rawW * rusScale) / 2 - rMin.x * rusScale;
const rusOffsetY = padY + (availH - rawH * rusScale) / 2 - rMin.y * rusScale;

function projectRussia(lon, lat) {
  const clamped = Math.max(RUSSIA_MERC_MIN_LAT, Math.min(RUSSIA_MERC_MAX_LAT + 1.5, lat));
  const r = rawMercator(lon, clamped, true);
  return [r.x * rusScale + rusOffsetX, r.y * rusScale + rusOffsetY];
}

// World equirectangular (clean global framing for North America, Europe, Central Asia, Russia)
const WORLD_BOUNDS = {
  minLon: -168,
  maxLon: 180,
  minLat: -54,
  maxLat: 78,
  x0: 14,
  y0: 16,
  w: VIEW_W - 28,
  h: VIEW_H - 32,
};

function projectWorld(lon, lat) {
  const x =
    WORLD_BOUNDS.x0 +
    ((lon - WORLD_BOUNDS.minLon) / (WORLD_BOUNDS.maxLon - WORLD_BOUNDS.minLon)) * WORLD_BOUNDS.w;
  const y =
    WORLD_BOUNDS.y0 +
    ((WORLD_BOUNDS.maxLat - lat) / (WORLD_BOUNDS.maxLat - WORLD_BOUNDS.minLat)) * WORLD_BOUNDS.h;
  return [x, y];
}

// Ramer-Douglas-Peucker simplification
function sqSegDist(p, a, b) {
  let x = a[0];
  let y = a[1];
  let dx = b[0] - x;
  let dy = b[1] - y;
  if (dx !== 0 || dy !== 0) {
    const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy);
    if (t > 1) {
      x = b[0];
      y = b[1];
    } else if (t > 0) {
      x += dx * t;
      y += dy * t;
    }
  }
  dx = p[0] - x;
  dy = p[1] - y;
  return dx * dx + dy * dy;
}

function simplifyDP(pts, tol) {
  if (pts.length <= 2) return pts;
  const sqTol = tol * tol;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length > 0) {
    const [first, last] = stack.pop();
    let maxDist = 0;
    let index = -1;
    for (let i = first + 1; i < last; i += 1) {
      const d = sqSegDist(pts[i], pts[first], pts[last]);
      if (d > maxDist) {
        maxDist = d;
        index = i;
      }
    }
    if (maxDist > sqTol && index !== -1) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  const out = [];
  for (let i = 0; i < pts.length; i += 1) {
    if (keep[i]) out.push(pts[i]);
  }
  return out;
}

function r1(v) {
  return Math.round(v * 10) / 10;
}

function ringBBox(pts) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of pts) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

function bboxesOverlap(a, b) {
  return a.x1 >= b.x0 && a.x0 <= b.x1 && a.y1 >= b.y0 && a.y0 <= b.y1;
}

function ringArea(pts) {
  let sum = 0;
  for (let i = 0; i < pts.length - 1; i += 1) {
    sum += pts[i][0] * pts[i + 1][1] - pts[i + 1][0] * pts[i][1];
  }
  return Math.abs(sum) * 0.5;
}

function ptsToPath(pts, closed = false, maxJump = 120) {
  if (pts.length < 2) return '';
  let d = `M${r1(pts[0][0])},${r1(pts[0][1])}`;
  let hasJump = false;
  for (let i = 1; i < pts.length; i += 1) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const dist = Math.hypot(curr[0] - prev[0], curr[1] - prev[1]);
    if (dist > maxJump) {
      hasJump = true;
      d += `M${r1(curr[0])},${r1(curr[1])}`;
    } else {
      d += `L${r1(curr[0])},${r1(curr[1])}`;
    }
  }
  if (closed && !hasJump) {
    const endJump = Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]);
    if (endJump <= maxJump) d += 'Z';
  }
  return d;
}

function clipAndFormatRings(features, projectFn, options) {
  const { tol, minArea = 8, minSpan = 3, bounds, maxJump = 120, include = () => true, skipJumps = false } = options;
  const parts = [];
  let jumpBreaks = 0;
  for (const f of features) {
    if (!include(f)) continue;
    for (const rawRing of getCountryRings(f)) {
      const projected = rawRing.map(([lon, lat]) => projectFn(lon, lat));
      const bb = ringBBox(projected);
      if (bounds && !bboxesOverlap(bb, bounds)) continue;
      if (bb.w < minSpan && bb.h < minSpan) continue;
      let hasRawJump = false;
      for (let i = 1; i < projected.length; i += 1) {
        if (Math.hypot(projected[i][0] - projected[i - 1][0], projected[i][1] - projected[i - 1][1]) > maxJump) {
          hasRawJump = true;
          break;
        }
      }
      if (hasRawJump && skipJumps) continue;
      if (hasRawJump) jumpBreaks += 1;
      const simp = simplifyDP(projected, tol);
      if (simp.length < 4) continue;
      if (!hasRawJump && ringArea(simp) < minArea) continue;
      const p = ptsToPath(simp, true, maxJump);
      if (p) parts.push(p);
    }
  }
  return { d: parts.join(''), jumpBreaks, count: parts.length };
}

function formatLines(features, projectFn, options) {
  const { tol, minLen = 7, bounds, maxJump = 120, include = () => true } = options;
  const parts = [];
  let jumpBreaks = 0;
  for (const f of features) {
    if (!include(f)) continue;
    for (const line of getLineStrings(f)) {
      const projected = line.map(([lon, lat]) => projectFn(lon, lat));
      const bb = ringBBox(projected);
      if (bounds && !bboxesOverlap(bb, bounds)) continue;
      if (Math.hypot(bb.w, bb.h) < minLen) continue;
      const simp = simplifyDP(projected, tol);
      if (simp.length < 2) continue;
      let run = [simp[0]];
      const flush = () => {
        if (run.length >= 2) {
          const rbb = ringBBox(run);
          if (Math.hypot(rbb.w, rbb.h) >= minLen) {
            parts.push(ptsToPath(run, false, maxJump));
          }
        }
      };
      for (let i = 1; i < simp.length; i += 1) {
        const dist = Math.hypot(simp[i][0] - simp[i - 1][0], simp[i][1] - simp[i - 1][1]);
        if (dist > maxJump) {
          jumpBreaks += 1;
          flush();
          run = [simp[i]];
        } else {
          run.push(simp[i]);
        }
      }
      flush();
    }
  }
  return { d: parts.join(''), jumpBreaks, count: parts.length };
}

// --- RUSSIA MAP ---
const RUS_BOUNDS = { x0: -25, y0: -25, x1: VIEW_W + 25, y1: VIEW_H + 25 };

const NEIGHBOR_CODES = new Set([
  'FIN', 'NOR', 'SWE', 'EST', 'LVA', 'LTU', 'POL', 'BLR', 'UKR', 'MDA',
  'GEO', 'AZE', 'ARM', 'TUR', 'IRN', 'ROU', 'BGR', 'HUN', 'SVK', 'CZE',
  'DEU', 'DNK', 'KAZ', 'UZB', 'TKM', 'KGZ', 'TJK', 'AFG', 'MNG', 'CHN',
  'PRK', 'KOR', 'JPN', 'USA', 'SJM', 'AUT', 'ITA', 'SRB', 'HRV', 'BIH',
  'MNE', 'ALB', 'MKD', 'SVN', 'NLD', 'BEL', 'GBR', 'CHE', 'FRA',
]);

const rusNeighbors = clipAndFormatRings(countries.features, projectRussia, {
  tol: 2.2,
  minArea: 22,
  minSpan: 4.5,
  bounds: RUS_BOUNDS,
  maxJump: 120,
  skipJumps: true,
  include: (f) => {
    const a3 = f.properties.ADM0_A3;
    return a3 !== 'RUS' && NEIGHBOR_CODES.has(a3);
  },
});

const rusMain = clipAndFormatRings([rusFeature], projectRussia, {
  tol: 1.5,
  minArea: 9,
  minSpan: 2.8,
  bounds: RUS_BOUNDS,
  maxJump: 120,
  skipJumps: false,
});

const rusOblasts = formatLines(admin1.features, projectRussia, {
  tol: 2.3,
  minLen: 9,
  bounds: RUS_BOUNDS,
  maxJump: 120,
  include: (f) => f.properties.ADM0_A3 === 'RUS',
});

const RUS_LAKE_NAMES = new Set([
  'Lake Ladoga',
  'Lake Onega',
  'Lake Baikal',
  'Lake Khanka',
  'Lake Peipus',
  'Lake Taymyr',
  'Lake Beloye',
  'Lake Balkhash',
  'North Aral Sea',
  'South Aral Sea',
  'Lake Ilmen',
  'Lake Segozero',
  'Lake Topozero',
  'Lake Pyaozero',
  'Lake Vygozero',
  'Lake Imandra',
  'Lake Uvs',
  'Lake Khovsgol',
  'Lake Zaysan',
  'Lake Issyk-Kul',
]);

const rusLakes = clipAndFormatRings(lakes.features, projectRussia, {
  tol: 1.1,
  minArea: 2.6,
  minSpan: 2.0,
  bounds: RUS_BOUNDS,
  maxJump: 120,
  include: (f) => RUS_LAKE_NAMES.has(f.properties.name || ''),
});

const RUS_RIVER_RE = /^(Volga|Kama|Don|Ob|Irtysh|Yenisey|Verkhniy Yenisey|Angara|Lena|Amur|Pechora|Severnaya Dvina|Neva|Tobol|Oka|Ural|Vilyuy|Aldan|Kolyma|Indigirka|Nizhnyaya Tunguska|Podkamennaya Tunguska|Ussuri|Dnieper|Dnepr)$/i;

const rusRivers = formatLines(rivers.features, projectRussia, {
  tol: 1.8,
  minLen: 12,
  bounds: RUS_BOUNDS,
  maxJump: 120,
  include: (f) => RUS_RIVER_RE.test(f.properties.name || ''),
});

const rusGratParts = [];
for (const lat of [45, 50, 55, 60, 65, 70, 75]) {
  const p0 = projectRussia(14, lat);
  const p1 = projectRussia(194, lat);
  if (p0[1] >= 0 && p0[1] <= VIEW_H) {
    rusGratParts.push(`M${r1(Math.max(0, p0[0]))},${r1(p0[1])}L${r1(Math.min(VIEW_W, p1[0]))},${r1(p1[1])}`);
  }
}
for (const lon of [20, 35, 50, 65, 80, 95, 110, 125, 140, 155, 170, 185]) {
  const p0 = projectRussia(lon, RUSSIA_MERC_MIN_LAT);
  const p1 = projectRussia(lon, RUSSIA_MERC_MAX_LAT);
  if (p0[0] >= 0 && p0[0] <= VIEW_W) {
    rusGratParts.push(`M${r1(p0[0])},${r1(Math.max(0, p1[1]))}L${r1(p1[0])},${r1(Math.min(VIEW_H, p0[1]))}`);
  }
}
const rusGraticule = rusGratParts.join('');

// --- WORLD MAP ---
const WORLD_CLIP = { x0: 0, y0: 0, x1: VIEW_W, y1: VIEW_H };

const worldLand = clipAndFormatRings(countries.features, projectWorld, {
  tol: 2.3,
  minArea: 14,
  minSpan: 3.6,
  bounds: WORLD_CLIP,
  maxJump: 120,
  skipJumps: true,
  include: (f) => f.properties.ADM0_A3 !== 'ATA' && f.properties.ADM0_A3 !== 'RUS',
});

const worldRussia = clipAndFormatRings([rusFeature], projectWorld, {
  tol: 2.1,
  minArea: 10,
  minSpan: 3.0,
  bounds: WORLD_CLIP,
  maxJump: 120,
  skipJumps: true,
});

const worldLakes = clipAndFormatRings(lakes.features, projectWorld, {
  tol: 1.4,
  minArea: 3.5,
  minSpan: 2.2,
  bounds: WORLD_CLIP,
  maxJump: 120,
  skipJumps: true,
  include: (f) => f.properties.scalerank === 0,
});

const worldGratParts = [];
for (const lat of [-40, -20, 0, 20, 40, 60]) {
  const p0 = projectWorld(WORLD_BOUNDS.minLon, lat);
  const p1 = projectWorld(WORLD_BOUNDS.maxLon, lat);
  worldGratParts.push(`M${r1(p0[0])},${r1(p0[1])}L${r1(p1[0])},${r1(p1[1])}`);
}
for (const lon of [-150, -120, -90, -60, -30, 0, 30, 60, 90, 120, 150]) {
  const p0 = projectWorld(lon, WORLD_BOUNDS.minLat);
  const p1 = projectWorld(lon, WORLD_BOUNDS.maxLat);
  worldGratParts.push(`M${r1(p0[0])},${r1(p0[1])}L${r1(p1[0])},${r1(p1[1])}`);
}
const worldGraticule = worldGratParts.join('');

const output = `// AUTO-GENERATED by scripts/build-geo-map.mjs from Natural Earth 1:50m (CC0 public domain).
// Zero external runtime requests; offline SVG vector cartography.
// Russia uses Web Mercator (EPSG:3857) matching Yandex Maps / OpenStreetMap / Google Maps bearing.

export const GEO_VIEWBOX = { width: ${VIEW_W}, height: ${VIEW_H} } as const;

export const RUSSIA_AFFINE = {
  minLat: ${RUSSIA_MERC_MIN_LAT},
  maxLat: ${RUSSIA_MERC_MAX_LAT + 1.5},
  scale: ${rusScale.toFixed(6)},
  offsetX: ${rusOffsetX.toFixed(4)},
  offsetY: ${rusOffsetY.toFixed(4)},
} as const;

export const WORLD_BOUNDS = {
  minLon: ${WORLD_BOUNDS.minLon},
  maxLon: ${WORLD_BOUNDS.maxLon},
  minLat: ${WORLD_BOUNDS.minLat},
  maxLat: ${WORLD_BOUNDS.maxLat},
  x0: ${WORLD_BOUNDS.x0},
  y0: ${WORLD_BOUNDS.y0},
  w: ${WORLD_BOUNDS.w},
  h: ${WORLD_BOUNDS.h},
} as const;

export const RUSSIA_MAP_DATA = {
  neighbors: ${JSON.stringify(rusNeighbors.d)},
  russia: ${JSON.stringify(rusMain.d)},
  oblasts: ${JSON.stringify(rusOblasts.d)},
  lakes: ${JSON.stringify(rusLakes.d)},
  rivers: ${JSON.stringify(rusRivers.d)},
  graticule: ${JSON.stringify(rusGraticule)},
} as const;

export const WORLD_MAP_DATA = {
  land: ${JSON.stringify(worldLand.d)},
  russia: ${JSON.stringify(worldRussia.d)},
  lakes: ${JSON.stringify(worldLakes.d)},
  graticule: ${JSON.stringify(worldGraticule)},
} as const;
`;

fs.writeFileSync(OUT_FILE, output, 'utf8');

const zlib = await import('node:zlib');
const gz = zlib.gzipSync(Buffer.from(output, 'utf8'));

console.log('Generated:', OUT_FILE);
console.log('Raw bytes:', output.length, '(', (output.length / 1024).toFixed(1), 'KB )');
console.log('Gzip bytes:', gz.length, '(', (gz.length / 1024).toFixed(1), 'KB )');
console.log('Russia:', {
  mainParts: rusMain.count,
  mainJumpBreaks: rusMain.jumpBreaks,
  neighborParts: rusNeighbors.count,
  oblastLines: rusOblasts.count,
  lakeParts: rusLakes.count,
  riverLines: rusRivers.count,
});
console.log('World:', {
  landParts: worldLand.count,
  russiaParts: worldRussia.count,
  lakeParts: worldLakes.count,
});

const samples = [
  ['kaliningrad', 54.71, 20.45],
  ['spb', 60.022, 30.382],
  ['murmansk', 68.969, 33.081],
  ['moscow', 55.759, 37.432],
  ['cherepovets', 59.124, 37.921],
  ['vologda', 59.222, 39.858],
  ['yaroslavl', 57.580, 39.840],
  ['kostroma', 57.752, 41.097],
  ['arkhangelsk', 64.544, 40.531],
  ['nizhny', 56.342, 43.876],
  ['kirov', 58.604, 49.687],
  ['yekaterinburg', 56.826, 60.606],
  ['omsk', 54.962, 73.404],
  ['irkutsk', 52.248, 104.267],
  ['chita', 52.106, 113.539],
  ['khabarovsk', 48.477, 135.060],
];
console.log('\nRussia SVG sample coords (Web Mercator 1000x560):');
for (const [name, lat, lon] of samples) {
  const [x, y] = projectRussia(lon, lat);
  console.log(`  ${name.padEnd(14)} -> (${x.toFixed(1)}, ${y.toFixed(1)})  pct: (${((x/VIEW_W)*100).toFixed(1)}%, ${((y/VIEW_H)*100).toFixed(1)}%)`);
}
