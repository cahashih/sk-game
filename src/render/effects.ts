import { FLASH_SEC } from '../config/animation';
import type { FootSide } from '../types/domain';
import { clamp } from './sceneCamera';

const TAU = Math.PI * 2;
export interface SnowFlake {
  x: number;
  y: number;
  /** Radius in px. */
  r: number;
  /** Fall speed, px/s. */
  vy: number;
  /** Sway amplitude, px. */
  sway: number;
  phase: number;
}

export interface RingFlash {
  /** RGB triplet, e.g. `167, 243, 208`. */
  color: string;
  ageSec: number;
}

/** Colours of the push feedback flash, keyed by the simulation event type. */
const PUSH_FLASH: Readonly<Record<string, string>> = {
  push_perfect: '167, 243, 208',
  push_good: '103, 232, 249',
  push_miss: '251, 113, 133',
};

export function pushFlashColor(eventType: string): string | null {
  return PUSH_FLASH[eventType] ?? null;
}

/**
 * Holographic rhythm dial lying on the ice under the player's skates: a squashed
 * circle with tick marks, the sweet-spot window, the rhythm cursor, and a flash of
 * light when a push lands (VISUAL_SPEC §4, screen 3).
 */
export function drawRhythmRing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radiusPx: number,
  squash: number,
  cursor01: number,
  winCenter01: number,
  winHalf01: number,
  inSweetSpot: boolean,
  facing: 1 | -1,
  flash: RingFlash | null,
  nextFoot: FootSide = 'L'
): void {
  if (radiusPx < 12) return;
  const mint = inSweetSpot ? '167, 243, 208' : '125, 250, 208';
  const toAngle = (u: number): number => -Math.PI / 2 + (u - 0.5) * TAU;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, squash);

  // Holographic glow under the whole dial.
  const glow = ctx.createRadialGradient(0, 0, radiusPx * 0.25, 0, 0, radiusPx * 1.14);
  glow.addColorStop(0, `rgba(${mint}, 0.22)`);
  glow.addColorStop(0.82, `rgba(${mint}, 0.14)`);
  glow.addColorStop(1, `rgba(${mint}, 0)`);
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, radiusPx * 1.14, 0, TAU);
  ctx.fill();

  // Dial ticks between the two rails.
  ctx.strokeStyle = `rgba(${mint}, 0.8)`;
  ctx.lineWidth = Math.max(1.5, radiusPx * 0.024);
  ctx.lineCap = 'round';
  ctx.beginPath();
  const ticks = 28;
  for (let i = 0; i < ticks; i += 1) {
    const a = (i / ticks) * TAU;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    ctx.moveTo(ca * radiusPx * 0.75, sa * radiusPx * 0.75);
    ctx.lineTo(ca * radiusPx * 0.9, sa * radiusPx * 0.9);
  }
  ctx.stroke();

  // Inner rail.
  ctx.lineWidth = Math.max(2, radiusPx * 0.022);
  ctx.strokeStyle = `rgba(${mint}, 0.72)`;
  ctx.beginPath();
  ctx.arc(0, 0, radiusPx * 0.72, 0, TAU);
  ctx.stroke();

  // Outer rail.
  ctx.lineCap = 'butt';
  ctx.lineWidth = Math.max(3, radiusPx * 0.04);
  ctx.strokeStyle = `rgba(${mint}, 0.9)`;
  ctx.beginPath();
  ctx.arc(0, 0, radiusPx * 0.96, 0, TAU);
  ctx.stroke();

  // Sweet-spot window: the bright arc the cursor has to land in.
  ctx.lineWidth = Math.max(6, radiusPx * 0.085);
  ctx.strokeStyle = `rgba(${mint}, 1)`;
  ctx.beginPath();
  ctx.arc(0, 0, radiusPx * 0.96, toAngle(winCenter01 - winHalf01), toAngle(winCenter01 + winHalf01));
  ctx.stroke();

  // Rhythm cursor.
  const cursorA = toAngle(cursor01);
  const cursorR = radiusPx * 0.855;
  const cursorX = Math.cos(cursorA) * cursorR;
  const cursorY = Math.sin(cursorA) * cursorR;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(cursorX, cursorY, Math.max(3, radiusPx * 0.05), 0, TAU);
  ctx.fill();
  ctx.strokeStyle = `rgba(${mint}, 0.9)`;
  ctx.lineWidth = Math.max(1.5, radiusPx * 0.016);
  ctx.beginPath();
  ctx.arc(cursorX, cursorY, Math.max(5.5, radiusPx * 0.085), 0, TAU);
  ctx.stroke();

  // Top and bottom index marks.
  ctx.fillStyle = `rgba(${mint}, 0.9)`;
  const triH = radiusPx * 0.1;
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(0, dir * radiusPx * 0.6);
    ctx.lineTo(-triH * 0.7, dir * radiusPx * 0.47);
    ctx.lineTo(triH * 0.7, dir * radiusPx * 0.47);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Push feedback: a ring of light bursts off the dial.
  if (flash) {
    const k = clamp(flash.ageSec / FLASH_SEC, 0, 1);
    const alpha = (1 - k) * (1 - k) * 0.9;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, squash);
    ctx.strokeStyle = `rgba(${flash.color}, ${alpha.toFixed(3)})`;
    ctx.lineWidth = Math.max(2, radiusPx * 0.05 * (1 - k));
    ctx.beginPath();
    ctx.arc(0, 0, radiusPx * (0.98 + k * 0.3), 0, TAU);
    ctx.stroke();
    ctx.fillStyle = `rgba(${flash.color}, ${(alpha * 0.2).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(0, 0, radiusPx * (0.98 + k * 0.3), 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // Forward chevrons flanking the dial, pointing along the travel.
  ctx.strokeStyle = `rgba(${mint}, 0.55)`;
  ctx.lineWidth = Math.max(2, radiusPx * 0.035);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const chevronY = cy + radiusPx * squash * 0.52;
  const chevronH = radiusPx * 0.13;
  const chevronW = radiusPx * 0.09;
  for (const side of [-1, 1]) {
    const active = side === (nextFoot === 'L' ? -1 : 1);
    ctx.strokeStyle = active ? (inSweetSpot ? '#ffffff' : '#13ffa5') : 'rgba(255,255,255,0.38)';
    ctx.lineWidth = Math.max(2, radiusPx * (active ? 0.055 : 0.025));
    const baseX = cx + side * radiusPx * 1.32;
    for (let i = 0; i < 2; i += 1) {
      const tipX = baseX + facing * (i * chevronW * 1.9 + chevronW);
      ctx.beginPath();
      ctx.moveTo(tipX - facing * chevronW, chevronY - chevronH);
      ctx.lineTo(tipX, chevronY);
      ctx.lineTo(tipX - facing * chevronW, chevronY + chevronH);
      ctx.stroke();
    }
  }
}

export interface AtmosphereOptions {
  /** Number of snowflakes in the air (0 indoors). */
  snowCount: number;
  /** Horizontal drift of the snow, px/s. */
  windPxPerSec: number;
  /** Haze over an open-air rink in a snowstorm, 0..1. */
  stormAlpha: number;
  /** White flash over the whole frame (photo finish), 0..1. */
  flashAlpha: number;
}

function spawnFlake(width: number, height: number, big: boolean): SnowFlake {
  const speedScale = height / 720;
  return {
    x: Math.random() * (width + 80) - 40,
    y: Math.random() * height,
    r: big ? 1.9 + Math.random() * 2.4 : 1 + Math.random() * 1.5,
    vy: (big ? 150 + Math.random() * 130 : 55 + Math.random() * 75) * speedScale,
    sway: 6 + Math.random() * 16,
    phase: Math.random() * TAU,
  };
}

/**
 * Weather and lens effects over the rendered scene: snowfall, storm haze, a soft
 * vignette and the photo-finish flash. The flake list is owned by the caller.
 */
export function paintAtmosphere(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  flakes: SnowFlake[],
  dtSec: number,
  options: AtmosphereOptions
): void {
  const storm = options.stormAlpha > 0.01;
  while (flakes.length < options.snowCount) flakes.push(spawnFlake(width, height, storm));
  if (flakes.length > options.snowCount) flakes.length = options.snowCount;

  if (flakes.length > 0) {
    const step = Math.min(0.05, Math.max(0, dtSec));
    const limitY = height + 12;
    for (const flake of flakes) {
      flake.phase += step * 2.2;
      flake.y += flake.vy * step;
      flake.x += (options.windPxPerSec + Math.sin(flake.phase) * flake.sway * 2.2) * step;
      if (flake.y > limitY) {
        flake.y = -10;
        flake.x = Math.random() * (width + 80) - 40;
      }
      if (flake.x > width + 12) flake.x = -12;
      else if (flake.x < -12) flake.x = width + 12;
    }
    ctx.fillStyle = storm ? 'rgba(255, 255, 255, 0.8)' : 'rgba(255, 255, 255, 0.62)';
    ctx.beginPath();
    for (const flake of flakes) {
      ctx.moveTo(flake.x + flake.r, flake.y);
      ctx.arc(flake.x, flake.y, flake.r, 0, TAU);
    }
    ctx.fill();
  }

  // Storm haze, thickest at the horizon.
  if (storm) {
    const haze = options.stormAlpha * 0.2;
    ctx.fillStyle = `rgba(222, 231, 242, ${(haze * 0.45).toFixed(3)})`;
    ctx.fillRect(0, 0, width, height * 0.3);
    ctx.fillStyle = `rgba(222, 231, 242, ${(haze * 0.8).toFixed(3)})`;
    ctx.fillRect(0, height * 0.3, width, height * 0.14);
    ctx.fillStyle = `rgba(222, 231, 242, ${haze.toFixed(3)})`;
    ctx.fillRect(0, height * 0.44, width, height * 0.1);
  }

  // Vignette pulls the eye to the skater.
  const radius = Math.hypot(width, height) * 0.56;
  const vignette = ctx.createRadialGradient(
    width * 0.5,
    height * 0.52,
    radius * 0.52,
    width * 0.5,
    height * 0.52,
    radius * 1.08
  );
  vignette.addColorStop(0, 'rgba(5, 12, 28, 0)');
  vignette.addColorStop(1, 'rgba(5, 12, 28, 0.3)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, width, height);

  if (options.flashAlpha > 0.004) {
    ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.85, options.flashAlpha).toFixed(3)})`;
    ctx.fillRect(0, 0, width, height);
  }
}
