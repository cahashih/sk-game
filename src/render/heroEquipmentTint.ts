import {
  resolveHeroEquipmentLook,
  type HeroEquipmentLook,
} from '../config/equipmentLook';
import type { CareerState } from '../types/domain';

type Rgb = readonly [number, number, number];

function parseHexColor(hex: string): Rgb {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]
      : clean;
  const n = Number.parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function numToRgb(hex: number): Rgb {
  return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
}

function scaleRgb(c: Rgb, factor: number): Rgb {
  return [
    Math.min(255, Math.max(0, Math.round(c[0] * factor))),
    Math.min(255, Math.max(0, Math.round(c[1] * factor))),
    Math.min(255, Math.max(0, Math.round(c[2] * factor))),
  ];
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const u = Math.min(1, Math.max(0, t));
  return [
    a[0] + (b[0] - a[0]) * u,
    a[1] + (b[1] - a[1]) * u,
    a[2] + (b[2] - a[2]) * u,
  ];
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** 3-stop studio ramp preserving dark ink lines and glossy lycra highlights. */
function sampleThreeStop(shade: Rgb, mid: Rgb, shine: Rgb, lum: number): Rgb {
  if (lum < 0.14) {
    const f = Math.max(0.22, lum / 0.14);
    return [shade[0] * f, shade[1] * f, shade[2] * f];
  }
  const t = clamp01((lum - 0.14) / 0.68);
  let out = t < 0.5 ? mixRgb(shade, mid, t * 2) : mixRgb(mid, shine, (t - 0.5) * 2);
  if (lum > 0.78) {
    out = mixRgb(out, [255, 255, 255], clamp01((lum - 0.78) / 0.22) * 0.52);
  }
  return out;
}

function isNearWhite(c: Rgb): boolean {
  return c[0] > 232 && c[1] > 236 && c[2] > 238;
}

/** True when any equipped slot differs from the base Style C artwork. */
export function needsHeroTint(gear: CareerState['equippedGear']): boolean {
  const look = resolveHeroEquipmentLook(gear);
  return Boolean(look.suitKit || look.boot || look.rail !== null || look.lens !== null);
}

/**
 * Pure pixel recoloring for Style C transparent hero cutouts (`560×840`).
 * Uses strict anatomical vertical zones + HSV masks so face/skin/hair remain untouched.
 */
export function recolorHeroPixels(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  look: HeroEquipmentLook
): void {
  const suitShade = look.suitKit ? parseHexColor(look.suitKit.shade) : null;
  const suitMid = look.suitKit ? parseHexColor(look.suitKit.suit) : null;
  const suitShine = look.suitKit ? parseHexColor(look.suitKit.shine) : null;
  const suitIsLight = Boolean(
    suitMid && (0.299 * suitMid[0] + 0.587 * suitMid[1] + 0.114 * suitMid[2]) / 255 > 0.72
  );
  const yokeColor = look.suitKit ? parseHexColor(look.suitKit.yoke) : null;
  const tintYoke = Boolean(yokeColor && !isNearWhite(yokeColor));
  const yokeShade = yokeColor ? scaleRgb(yokeColor, 0.54) : null;
  const yokeShine = yokeColor ? mixRgb(yokeColor, [255, 255, 255], 0.36) : null;
  const trimMid = look.suitKit ? parseHexColor(look.suitKit.trim) : null;
  const trimShade = trimMid ? scaleRgb(trimMid, 0.48) : null;
  const trimShine = trimMid ? mixRgb(trimMid, [255, 255, 255], 0.42) : null;

  const lensMid = look.lens !== null ? numToRgb(look.lens) : null;
  const lensShade = lensMid ? scaleRgb(lensMid, 0.34) : null;
  const lensShine = lensMid ? mixRgb(lensMid, [255, 255, 255], 0.62) : null;

  const bootShell = look.boot ? parseHexColor(look.boot.shell) : null;
  const bootShellShade = bootShell ? scaleRgb(bootShell, 0.45) : null;
  const bootHighlight = look.boot ? parseHexColor(look.boot.highlight) : null;
  const bootStripe = look.boot ? parseHexColor(look.boot.stripe) : null;
  const bootStripeShade = bootStripe ? scaleRgb(bootStripe, 0.5) : null;
  const bootStripeShine = bootStripe ? mixRgb(bootStripe, [255, 255, 255], 0.35) : null;
  const bootLaces = look.boot?.laces ? parseHexColor(look.boot.laces) : null;
  const bootLacesShade = bootLaces ? scaleRgb(bootLaces, 0.52) : null;
  const bootLacesShine = bootLaces ? mixRgb(bootLaces, [255, 255, 255], 0.38) : null;
  const bootLight = Boolean(look.boot?.lightShell);
  const bootVivid = Boolean(look.boot?.vividShell);

  const railMid = look.rail !== null ? numToRgb(look.rail) : null;
  const railShade = railMid ? scaleRgb(railMid, 0.4) : null;
  const railShine = railMid ? mixRgb(railMid, [255, 255, 255], 0.55) : null;

  const invH = 1 / Math.max(1, height);

  // Per-column skate blade silhouette detection prevents boot dye bleeding onto steel blades.
  const useSilhouette = width >= 8;
  const bottomY = useSilhouette ? new Int32Array(width).fill(-1) : null;
  if (bottomY) {
    const scanTop = Math.floor(height * 0.78);
    for (let x = 0; x < width; x += 1) {
      for (let y = height - 1; y >= scanTop; y -= 1) {
        if (data[(y * width + x) * 4 + 3] >= 80) {
          bottomY[x] = y;
          break;
        }
      }
    }
  }

  for (let y = 0; y < height; y += 1) {
    const yn = y * invH;
    const rowOff = y * width * 4;
    const inVisorBand = lensMid !== null && yn >= 0.044 && yn <= 0.102;
    const inSuitBand = suitMid !== null && yn >= 0.154 && yn <= 0.878;
    const inYokeBand = tintYoke && yn >= 0.176 && yn <= 0.368;
    const inBootBand =
      bootShell !== null && yn >= (useSilhouette ? 0.842 : 0.816) && yn <= 0.946;
    const inBladeBand = railMid !== null && yn >= 0.888 && yn <= 0.99;

    if (!inVisorBand && !inSuitBand && !inBootBand && !inBladeBand) continue;

    for (let x = 0; x < width; x += 1) {
      const i = rowOff + x * 4;
      const a = data[i + 3];
      if (a < 20) continue;

      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const rn = r / 255;
      const gn = g / 255;
      const bn = b / 255;
      const max = rn > gn ? (rn > bn ? rn : bn) : gn > bn ? gn : bn;
      const min = rn < gn ? (rn < bn ? rn : bn) : gn < bn ? gn : bn;
      const delta = max - min;
      const sat = max > 1e-4 ? delta / max : 0;
      const lum = 0.299 * rn + 0.587 * gn + 0.114 * bn;

      let hue = 0;
      if (delta > 1e-4) {
        if (max === rn) hue = 60 * (((gn - bn) / delta + 6) % 6);
        else if (max === gn) hue = 60 * ((bn - rn) / delta + 2);
        else hue = 60 * ((rn - gn) / delta + 4);
      }

      // 1. Mirrored visor goggles lens on forehead
      if (inVisorBand && lensShade && lensMid && lensShine) {
        const cyanHue = hue >= 148 && hue <= 242;
        const coolSpec = bn >= rn + 0.05 && gn >= rn + 0.015 && max > 0.3;
        if ((cyanHue && sat > 0.17) || coolSpec) {
          const w = cyanHue
            ? smoothstep(0.16, 0.34, sat)
            : smoothstep(0.04, 0.14, bn - rn) * 0.85;
          const target = sampleThreeStop(lensShade, lensMid, lensShine, lum);
          data[i] = Math.round(r + (target[0] - r) * w);
          data[i + 1] = Math.round(g + (target[1] - g) * w);
          data[i + 2] = Math.round(b + (target[2] - b) * w);
          continue;
        }
      }

      const distFromBladeBottom =
        bottomY && bottomY[x] >= 0 ? (bottomY[x] - y) * invH : 1;
      const isAboveBlade = !useSilhouette || distFromBladeBottom > 0.025;
      const isOnBladeBridge =
        !useSilhouette || (distFromBladeBottom >= 0.011 && distFromBladeBottom <= 0.027);

      // 2. Boots (heel accent stripe, laces & shell finish — strictly above skate blade)
      if (
        inBootBand &&
        isAboveBlade &&
        bootShell &&
        bootShellShade &&
        bootHighlight &&
        bootStripe &&
        bootStripeShade &&
        bootStripeShine
      ) {
        const isRedStripe =
          yn <= 0.916 && (hue <= 18 || hue >= 330) && sat > 0.28 && r > g * 1.25;
        if (isRedStripe) {
          const w = smoothstep(0.26, 0.45, sat);
          const target = sampleThreeStop(bootStripeShade, bootStripe, bootStripeShine, lum);
          data[i] = Math.round(r + (target[0] - r) * w);
          data[i + 1] = Math.round(g + (target[1] - g) * w);
          data[i + 2] = Math.round(b + (target[2] - b) * w);
          continue;
        }
        // Colored shoelaces / zip accent
        if (
          bootLaces &&
          bootLacesShade &&
          bootLacesShine &&
          yn >= 0.840 &&
          yn <= 0.898 &&
          (!useSilhouette || distFromBladeBottom > 0.032) &&
          sat < 0.16 &&
          max >= 0.48
        ) {
          const w = (1 - smoothstep(0.10, 0.16, sat)) * smoothstep(0.46, 0.62, max);
          const target = sampleThreeStop(
            bootLacesShade,
            bootLaces,
            bootLacesShine,
            clamp01(0.24 + (lum - 0.46) * 1.1)
          );
          data[i] = Math.round(r + (target[0] - r) * w);
          data[i + 1] = Math.round(g + (target[1] - g) * w);
          data[i + 2] = Math.round(b + (target[2] - b) * w);
          continue;
        }
        // Boot shell (dark charcoal leather/carbon, skipping bright white laces & blade metal)
        if (yn <= 0.928 && sat < 0.28 && max > 0.04 && max < 0.46) {
          if (bootLight) {
            const mapped = clamp01(0.48 + lum * 1.35);
            const target = mixRgb(bootShell, bootHighlight, mapped);
            const w = smoothstep(0.04, 0.14, max) * (1 - smoothstep(0.36, 0.46, max));
            data[i] = Math.round(r + (target[0] - r) * w * 0.92);
            data[i + 1] = Math.round(g + (target[1] - g) * w * 0.92);
            data[i + 2] = Math.round(b + (target[2] - b) * w * 0.92);
            continue;
          } else if (bootVivid) {
            const target = sampleThreeStop(
              bootShellShade,
              bootShell,
              bootHighlight,
              clamp01(lum * 2.2)
            );
            const w = 0.88 * smoothstep(0.05, 0.13, max) * (1 - smoothstep(0.40, 0.48, max));
            data[i] = Math.round(r + (target[0] - r) * w);
            data[i + 1] = Math.round(g + (target[1] - g) * w);
            data[i + 2] = Math.round(b + (target[2] - b) * w);
            continue;
          } else {
            const spec = smoothstep(0.12, 0.38, max);
            const target = mixRgb(bootShell, bootHighlight, spec);
            const w = 0.62 * smoothstep(0.05, 0.16, max);
            data[i] = Math.round(r + (target[0] - r) * w);
            data[i + 1] = Math.round(g + (target[1] - g) * w);
            data[i + 2] = Math.round(b + (target[2] - b) * w);
            continue;
          }
        }
      }

      // 3. Clap skate anodized upper bridge (leaving lower steel runner gleaming silver)
      if (inBladeBand && isOnBladeBridge && railShade && railMid && railShine) {
        if (sat < 0.27 && max >= 0.26) {
          const target = sampleThreeStop(railShade, railMid, railShine, clamp01(lum * 1.05));
          const w = 0.85 * smoothstep(0.24, 0.40, max);
          data[i] = Math.round(r + (target[0] - r) * w);
          data[i + 1] = Math.round(g + (target[1] - g) * w);
          data[i + 2] = Math.round(b + (target[2] - b) * w);
          continue;
        }
      }

      // 4. Skinsuit body, blue chevron/trim, and white chest yoke
      if (inSuitBand && suitShade && suitMid && suitShine && trimShade && trimMid && trimShine) {
        // 4a. Primary red suit fabric (strictly rejects warm peach skin & neck shadows)
        const redHue = hue <= 12 || hue >= 334;
        const collarGuard = yn >= 0.172 ? 1.24 : 1.48;
        const deepRedShadow =
          yn >= 0.176 && (hue <= 16 || hue >= 330) && r > g * 1.25 && r > b * 1.18;
        const bodyRedEdge =
          yn >= 0.19 && (hue <= 22 || hue >= 330) && sat >= 0.20 && r > g * 1.16 && r > b * 1.12;
        if (
          (redHue && sat >= 0.30 && r > g * collarGuard && r > b * 1.18) ||
          (deepRedShadow && sat >= 0.22) ||
          bodyRedEdge
        ) {
          const w = smoothstep(0.18, 0.38, sat);
          const suitLum = suitIsLight ? 0.22 + clamp01((lum - 0.12) / 0.64) * 0.72 : lum;
          const target = sampleThreeStop(suitShade, suitMid, suitShine, suitLum);
          data[i] = Math.round(r + (target[0] - r) * w);
          data[i + 1] = Math.round(g + (target[1] - g) * w);
          data[i + 2] = Math.round(b + (target[2] - b) * w);
          continue;
        }

        // 4b. Blue chest chevron, bicep bands & ankle trim
        if (hue >= 190 && hue <= 254 && sat >= 0.22 && b > r * 1.12) {
          const w = smoothstep(0.22, 0.38, sat);
          const target = sampleThreeStop(trimShade, trimMid, trimShine, lum);
          data[i] = Math.round(r + (target[0] - r) * w);
          data[i + 1] = Math.round(g + (target[1] - g) * w);
          data[i + 2] = Math.round(b + (target[2] - b) * w);
          continue;
        }

        // 4c. Cool-white upper chest & shoulder chevron yoke (when suit kit specifies colored yoke)
        if (
          inYokeBand &&
          yokeShade &&
          yokeColor &&
          yokeShine &&
          sat <= 0.19 &&
          max >= 0.46 &&
          b >= r - 14
        ) {
          const w = (1 - smoothstep(0.11, 0.20, sat)) * smoothstep(0.44, 0.58, max);
          // Remap white fold range [0.46..0.98] cleanly into [0.16..0.76] so colored yokes stay vivid.
          const yokeLum = 0.16 + clamp01((lum - 0.46) / 0.52) * 0.60;
          const target = sampleThreeStop(yokeShade, yokeColor, yokeShine, yokeLum);
          data[i] = Math.round(r + (target[0] - r) * w);
          data[i + 1] = Math.round(g + (target[1] - g) * w);
          data[i + 2] = Math.round(b + (target[2] - b) * w);
        }
      }
    }
  }
}

const MAX_CACHE = 16;
const tintedCache = new Map<string, string>();
const inFlight = new Map<string, Promise<string>>();

export function gearCacheKey(src: string, gear: CareerState['equippedGear']): string {
  return `${src}|${gear.suit}|${gear.boots}|${gear.blades}|${gear.visor}`;
}

export function getCachedHeroSrc(
  src: string,
  gear: CareerState['equippedGear']
): string | null {
  if (!needsHeroTint(gear)) return src;
  return tintedCache.get(gearCacheKey(src, gear)) ?? null;
}

/** Loads a Style C hero cutout, applies equipped gear palette, and caches a PNG data URL. */
export function renderTintedHeroSrc(
  src: string,
  gear: CareerState['equippedGear']
): Promise<string> {
  if (!needsHeroTint(gear) || typeof document === 'undefined' || typeof Image === 'undefined') {
    return Promise.resolve(src);
  }
  const key = gearCacheKey(src, gear);
  const cached = tintedCache.get(key);
  if (cached) return Promise.resolve(cached);
  const pending = inFlight.get(key);
  if (pending) return pending;

  const look = resolveHeroEquipmentLook(gear);
  const task = new Promise<string>((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) {
          resolve(src);
          return;
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(src);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const imgData = ctx.getImageData(0, 0, w, h);
        recolorHeroPixels(imgData.data, w, h, look);
        ctx.putImageData(imgData, 0, 0);
        const url = canvas.toDataURL('image/png');
        if (tintedCache.size >= MAX_CACHE) {
          const oldest = tintedCache.keys().next().value;
          if (oldest) tintedCache.delete(oldest);
        }
        tintedCache.set(key, url);
        resolve(url);
      } catch {
        resolve(src);
      }
    };
    img.onerror = () => resolve(src);
    img.src = src;
  }).finally(() => {
    inFlight.delete(key);
  });

  inFlight.set(key, task);
  return task;
}
