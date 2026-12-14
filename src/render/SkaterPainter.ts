import {
  BOOST_BURST_SEC,
  LUNGE_DISTANCE_M,
  START_RUN_DISTANCE_M,
  TUCK_GLIDE_SHARE,
} from '../config/animation';
import type { RacePhase, RaceSkaterState, SkaterSkinId } from '../types/domain';
import { getArtImage } from './raceAssets';
import { isPreStart, strideRate, type StridePose } from './skaterAnimation';
import { drawSkatingFigure } from './skatingFigure';

export interface IceSprayParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
}

/** Camera-facing sprite sheet: broadcast side view, back view, head-on view. */
export type SkaterView = 'side' | 'chase' | 'front';

export const SKATER_SHEET_CELL_PX = 256;
/** Real-life skater height used to scale the sprites in perspective. */
export const SKATER_HEIGHT_M = 1.85;
/** The drawn figure with its painted ground shadow occupies rows 10..245 of a 256 px cell. */
const FIGURE_ROWS = 235;
/** The painted shadow is centred on the projected point of the skates on the ice. */
const FEET_ANCHOR = 0.93;

export function skaterSheetPath(skin: SkaterSkinId, view: SkaterView): string {
  return `./race/skater_${skin}_${view === 'side' ? 'sheet' : view}.webp`;
}

export interface SkaterPoseContext {
  phase: RacePhase;
  isCurve: boolean;
  renderClockSec: number;
  /** Metres left to the finish line (negative once passed). */
  distanceToFinishM: number;
  /** The player won the matchup — unlocks the victory pose after the finish. */
  won?: boolean;
  animation?: StridePose;
}

export interface SpriteFrame {
  col: number;
  row: number;
}

/** Start acceleration: three explosive first strides blended with the straight cycle. */
const START_RUN_FRAMES: ReadonlyArray<SpriteFrame> = [
  { col: 1, row: 2 },
  { col: 2, row: 2 },
  { col: 3, row: 2 },
  { col: 3, row: 0 },
];
const CHASE_STRIDE_FRAMES: ReadonlyArray<SpriteFrame> = [
  { col: 0, row: 0 },
  { col: 1, row: 0 },
  { col: 2, row: 0 },
  { col: 0, row: 1 },
  { col: 1, row: 1 },
  { col: 2, row: 1 },
];
const CHASE_CURVE_FRAMES: readonly SpriteFrame[] = [
  ...CHASE_STRIDE_FRAMES.slice(0, 3),
  { col: 3, row: 1 },
  ...CHASE_STRIDE_FRAMES.slice(3),
  { col: 3, row: 1 },
];

/** Picks the sprite cell for a skater from its racing state (VISUAL_SPEC §2.2). */
export function resolveSkaterFrame(
  view: SkaterView,
  skater: RaceSkaterState,
  pose: SkaterPoseContext
): SpriteFrame {
  const preStart = isPreStart(pose.phase);
  const cyclePos = preStart
    ? 0
    : (pose.animation?.cycle ?? (pose.renderClockSec * strideRate(skater)) % 1);
  const frameAt = (frames: readonly SpriteFrame[]) => frames[Math.floor(cyclePos * frames.length)];
  const gliding = skater.paceMode === 'eco' || skater.inDraft;

  if (view === 'front') {
    if (preStart || pose.phase === 'dq') return { col: 3, row: 0 };
    if (pose.phase === 'finished' || pose.phase === 'photofinish') {
      // Finishing throw with the chest towards the camera (frame 7 of the 4x2 sheet).
      return { col: 3, row: 1 };
    }
    return frameAt(CHASE_STRIDE_FRAMES);
  }

  if (view === 'chase') {
    if (preStart || pose.phase === 'finished' || pose.phase === 'dq') return { col: 3, row: 0 };
    if (pose.isCurve) return frameAt(CHASE_CURVE_FRAMES);
    if (gliding && cyclePos < TUCK_GLIDE_SHARE) return { col: 3, row: 0 };
    return frameAt(CHASE_STRIDE_FRAMES);
  }

  // Broadcast side sheet: row 0 straight, row 1 curve, row 2 special phases.
  if (preStart || pose.phase === 'dq') return { col: 0, row: 2 };
  if (pose.phase === 'finished') {
    return skater.isPlayer && pose.won ? { col: 7, row: 2 } : { col: 4, row: 2 };
  }
  if (
    pose.distanceToFinishM <= LUNGE_DISTANCE_M &&
    (pose.phase === 'photofinish' || pose.phase === 'running')
  ) {
    return { col: 6, row: 2 };
  }

  const burst =
    pose.animation?.burst ?? (skater.paceMode === 'spurt' && pose.renderClockSec < BOOST_BURST_SEC);
  if (burst) return { col: 5, row: 2 };
  if (skater.distanceM < START_RUN_DISTANCE_M && !gliding) {
    return START_RUN_FRAMES[Math.floor(cyclePos * 8) % START_RUN_FRAMES.length];
  }
  if (gliding && cyclePos < TUCK_GLIDE_SHARE) return { col: 4, row: 2 };
  return { col: Math.floor(cyclePos * 8), row: pose.isCurve ? 1 : 0 };
}

export function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  const radius = Math.max(0, Math.min(r, Math.abs(w) * 0.5, Math.abs(h) * 0.5));
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export interface DrawSkaterParams {
  skater: RaceSkaterState;
  screenX: number;
  screenY: number;
  /** Perspective scale of the procedural fallback figure (1 ≈ 46 px tall). */
  scale: number;
  facingRight: boolean;
  isCurve: boolean;
  phase: RacePhase;
  renderClockSec: number;
  suitColorHex?: string;
  ghostDeltaSec?: number | null;
  packIndex?: number;
  /** Sprite skin; omit to force the procedural vector skater. */
  skin?: SkaterSkinId;
  view?: SkaterView;
  /** On-screen height of the skater in pixels (defaults to the fallback figure size). */
  heightPx?: number;
  distanceToFinishM?: number;
  won?: boolean;
  animation?: StridePose;
}

const MASS_START_ACCENTS = ['#f59e0b', '#10b981', '#a855f7', '#ec4899', '#64748b'];

function resolveSuitPalette(
  skater: RaceSkaterState,
  suitColorHex?: string,
  packIndex = 0
): { primary: string; secondary: string; helmet: string } {
  if (skater.isGhost) {
    return {
      primary: '#22d3ee',
      secondary: '#a5f3fc',
      helmet: '#67e8f9',
    };
  }
  if (skater.isPlayer || skater.teamId === 'player') {
    return {
      primary: suitColorHex ?? '#1d4ed8',
      secondary: '#38bdf8',
      helmet: '#0f172a',
    };
  }
  if (skater.teamId === 'opponent') {
    return {
      primary: '#dc2626',
      secondary: '#fb7185',
      helmet: '#1e293b',
    };
  }
  if (skater.id.startsWith('rival_')) {
    const accent = MASS_START_ACCENTS[packIndex % MASS_START_ACCENTS.length];
    return {
      primary: accent,
      secondary: '#f8fafc',
      helmet: '#0f172a',
    };
  }
  return {
    primary: '#dc2626',
    secondary: '#fca5a5',
    helmet: '#1e293b',
  };
}

/**
 * Aerodynamic ribbon from a leading skater to the one drafting behind.
 * Uses exactly three linear gradients — `uiSmoke.test.ts` pins the renderer's
 * total `createLinearGradient` count (3 without a same-lane draft, 6 with one).
 */
export function drawSlipstreamRibbon(
  ctx: CanvasRenderingContext2D,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  scale: number,
  clockSec: number
): void {
  const dx = toX - fromX;
  const dy = toY - fromY;
  const dist = Math.hypot(dx, dy);
  if (dist < 6 || dist > 760) return;

  ctx.save();
  for (let i = -1; i <= 1; i += 1) {
    const offset = i * 5 * scale;
    const wave = Math.sin(clockSec * 9 + i * 1.4) * 3.5 * scale;
    const midX = (fromX + toX) * 0.5 + wave;
    const midY = (fromY + toY) * 0.5 + offset * 0.5;

    const grad = ctx.createLinearGradient(fromX, fromY, toX, toY);
    grad.addColorStop(0, 'rgba(56, 189, 248, 0.52)');
    grad.addColorStop(0.55, 'rgba(186, 230, 253, 0.32)');
    grad.addColorStop(1, 'rgba(56, 189, 248, 0.04)');

    ctx.strokeStyle = grad;
    ctx.lineWidth = Math.max(1.2, 2.2 * scale);
    ctx.beginPath();
    ctx.moveTo(fromX, fromY - 12 * scale + offset * 0.4);
    ctx.quadraticCurveTo(midX, midY - 11 * scale, toX, toY - 10 * scale + offset * 0.3);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawIceSpray(
  ctx: CanvasRenderingContext2D,
  particles: readonly IceSprayParticle[]
): void {
  if (particles.length === 0) return;
  ctx.save();
  for (const p of particles) {
    const alpha = Math.max(0, Math.min(0.9, p.life / p.maxLife));
    ctx.fillStyle = `rgba(224, 242, 254, ${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export interface BladeContact {
  x: number;
  y: number;
  side: number;
}

/** Moving athletes return the projected support blade for the particle emitter.
 * Keep the painted cells for stationary starts, the photo and the podium celebration. */
export function drawSkater(
  ctx: CanvasRenderingContext2D,
  params: DrawSkaterParams
): BladeContact | undefined {
  const {
    skater,
    screenX,
    screenY,
    scale,
    facingRight,
    isCurve,
    phase,
    renderClockSec,
    suitColorHex,
    ghostDeltaSec,
    packIndex = 0,
    skin,
    view = 'side',
    heightPx,
    distanceToFinishM = Number.POSITIVE_INFINITY,
    won = false,
  } = params;

  const s = Math.max(0.32, Math.min(6, scale));
  const palette = resolveSuitPalette(skater, suitColorHex, packIndex);
  const dir = facingRight ? 1 : -1;
  const pixelHeight = heightPx ?? 46 * s;

  ctx.save();
  ctx.translate(screenX, screenY);

  if (skater.isGhost) {
    ctx.globalAlpha = 0.55;
  }

  let contact: BladeContact | undefined;
  const sheet = skin ? getArtImage(skaterSheetPath(skin, view)) : null;
  const moving =
    view !== 'front' && (phase === 'running' || phase === 'photofinish') && skater.speedMs > 0;
  if (!sheet || moving) {
    const animation = params.animation ?? {
      cycle: isPreStart(phase) ? 0 : (renderClockSec * strideRate(skater)) % 1,
      lean: 0,
      turn: 0,
      burst: false,
      impulse: 0,
      tuck: 0,
      effort: 0,
    };
    const kit = skin ?? {
      suit: palette.primary,
      shade: palette.helmet,
      shine: palette.secondary,
      trim: palette.secondary,
      yoke: '#fff',
      boot: '#f1f5f9',
    };
    ctx.save();
    ctx.scale(dir, 1);
    contact = drawSkatingFigure(
      ctx,
      sheet,
      kit,
      view === 'chase',
      pixelHeight,
      animation,
      skater.distanceM,
      distanceToFinishM
    );
    contact.x = screenX + dir * contact.x;
    contact.y += screenY;
    ctx.restore();
  } else {
    const frame = resolveSkaterFrame(view, skater, {
      phase,
      isCurve,
      renderClockSec,
      distanceToFinishM,
      won,
      animation: params.animation,
    });
    const cellPx = (pixelHeight * SKATER_SHEET_CELL_PX) / FIGURE_ROWS;
    const sx = frame.col * SKATER_SHEET_CELL_PX;
    const sy = frame.row * SKATER_SHEET_CELL_PX;
    ctx.save();
    if (view === 'chase' && params.animation) ctx.rotate(params.animation.lean);
    ctx.scale(dir, 1);
    ctx.drawImage(
      sheet,
      sx,
      sy,
      SKATER_SHEET_CELL_PX,
      SKATER_SHEET_CELL_PX,
      -cellPx * 0.5,
      -cellPx * FEET_ANCHOR,
      cellPx,
      cellPx
    );
    ctx.restore();
  }

  // Ghost pin and markers scale with the skater instead of staying screen-sized.
  const ui = Math.max(0.6, Math.min(2.6, pixelHeight / 46));

  // Ghost circular avatar pin + delta badge
  if (skater.isGhost) {
    const pinY = -pixelHeight * 1.1;
    ctx.globalAlpha = 0.96;

    // Circular avatar pin
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 2 * ui;
    ctx.beginPath();
    ctx.arc(0, pinY, 11 * ui, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#cffafe';
    ctx.font = `bold ${Math.round(10 * ui)}px Montserrat, "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const initial = (skater.name || 'G').trim().charAt(0).toUpperCase() || 'G';
    ctx.fillText(initial, 0, pinY + 0.5);

    if (typeof ghostDeltaSec === 'number' && Number.isFinite(ghostDeltaSec)) {
      const ahead = ghostDeltaSec <= 0;
      const sign = ahead ? '' : '+';
      const label = `${sign}${ghostDeltaSec.toFixed(2)}s`;
      const pillW = 48 * ui;
      const pillH = 16 * ui;
      const pillY = pinY - 22 * ui;

      ctx.fillStyle = ahead ? 'rgba(22, 163, 74, 0.92)' : 'rgba(220, 38, 38, 0.92)';
      drawRoundedRectPath(ctx, -pillW * 0.5, pillY, pillW, pillH, 8 * ui);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${Math.round(10 * ui)}px Montserrat, "Segoe UI", sans-serif`;
      ctx.fillText(label, 0, pillY + pillH * 0.5 + 0.5);
    }
  } else if (skater.isPlayer && !sheet && s >= 0.55) {
    // Subtle player marker triangle above the fallback figure's helmet
    const markerY = -pixelHeight * 1.08;
    ctx.fillStyle = 'rgba(56, 189, 248, 0.9)';
    ctx.beginPath();
    ctx.moveTo(0, markerY + 5 * ui);
    ctx.lineTo(-4.5 * ui, markerY - 2 * ui);
    ctx.lineTo(4.5 * ui, markerY - 2 * ui);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
  return contact;
}
