import type { RacePhase, RaceSkaterState } from '../types/domain';

export interface IceSprayParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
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
  scale: number;
  facingRight: boolean;
  isCurve: boolean;
  phase: RacePhase;
  renderClockSec: number;
  suitColorHex?: string;
  ghostDeltaSec?: number | null;
  packIndex?: number;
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
  if (dist < 6 || dist > 360) return;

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

export function drawSkater(
  ctx: CanvasRenderingContext2D,
  params: DrawSkaterParams
): void {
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
  } = params;

  const s = Math.max(0.32, Math.min(2.4, scale));
  const palette = resolveSuitPalette(skater, suitColorHex, packIndex);
  const dir = facingRight ? 1 : -1;

  const isPreStart =
    phase === 'countdown' || phase === 'marks' || phase === 'ready' || phase === 'hold';
  const isReadyCrouch = phase === 'ready' || phase === 'hold';

  // Stride phase driven by distance traveled + cadence
  const stridePhase = isPreStart
    ? 0
    : skater.distanceM * 0.82 + renderClockSec * (skater.cadenceRpm / 60) * 1.4;
  const strideSin = Math.sin(stridePhase);
  const strideCos = Math.cos(stridePhase);

  // Lateral lean on curves, wobble on marker stumble, slump on bonk
  const curveLean = isCurve && !isPreStart ? -0.26 * dir : 0;
  const stumbleWobble =
    skater.stumbleTimerSec > 0 ? Math.sin(renderClockSec * 28) * 0.19 : 0;
  const bonkOffset = skater.isBonked ? 0.1 : 0;
  const leanAngle = curveLean + stumbleWobble;

  const crouchFactor = isPreStart
    ? isReadyCrouch
      ? 0.85
      : 0.35
    : skater.paceMode === 'spurt'
      ? 1.0
      : skater.paceMode === 'cruise'
        ? 0.86
        : 0.68;

  ctx.save();
  ctx.translate(screenX, screenY);

  if (skater.isGhost) {
    ctx.globalAlpha = 0.62;
  }

  // Soft ice reflection
  ctx.save();
  ctx.scale(1, -0.34);
  ctx.globalAlpha = skater.isGhost ? 0.16 : 0.18;
  ctx.fillStyle = palette.primary;
  ctx.beginPath();
  ctx.ellipse(0, 8 * s, 14 * s, 26 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Contact shadow on ice
  ctx.fillStyle = skater.isGhost ? 'rgba(34, 211, 238, 0.25)' : 'rgba(15, 23, 42, 0.34)';
  ctx.beginPath();
  ctx.ellipse(0, 2 * s, 16 * s, 5.5 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.rotate(leanAngle);
  ctx.scale(dir, 1);

  const hipX = -3 * s;
  const hipY = (-19 + crouchFactor * 4 + bonkOffset * 12) * s;
  const shoulderX = (8 + crouchFactor * 4) * s;
  const shoulderY = (-29 + crouchFactor * 8 + bonkOffset * 14) * s;

  // Back leg & clap skate
  const backFootX = (-10 - strideSin * 9) * s;
  const backFootY = (isPreStart ? 0 : Math.min(0, -strideCos * 3.5)) * s;
  const backKneeX = (hipX + backFootX) * 0.5 + 3 * s;
  const backKneeY = (hipY + backFootY) * 0.5 - 2 * s;

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Back skate blade (clap hinge slightly open during recovery)
  ctx.strokeStyle = skater.isGhost ? '#a5f3fc' : '#e2e8f0';
  ctx.lineWidth = Math.max(1.5, 2.2 * s);
  ctx.beginPath();
  ctx.moveTo(backFootX - 7 * s, backFootY + 1.5 * s);
  ctx.lineTo(backFootX + 8 * s, backFootY + 0.5 * s);
  ctx.stroke();

  // Back leg
  ctx.strokeStyle = palette.primary;
  ctx.lineWidth = Math.max(2.5, 5.2 * s);
  ctx.beginPath();
  ctx.moveTo(hipX, hipY);
  ctx.lineTo(backKneeX, backKneeY);
  ctx.lineTo(backFootX, backFootY - 1.5 * s);
  ctx.stroke();

  // Front leg & skate
  const frontFootX = (5 + strideSin * 8) * s;
  const frontFootY = (isPreStart ? 0.5 : Math.min(0.5, strideCos * 2.5)) * s;
  const frontKneeX = (hipX + frontFootX) * 0.5 + 5.5 * s;
  const frontKneeY = (hipY + frontFootY) * 0.5 - 3 * s;

  ctx.strokeStyle = skater.isGhost ? '#a5f3fc' : '#f8fafc';
  ctx.lineWidth = Math.max(1.5, 2.4 * s);
  ctx.beginPath();
  ctx.moveTo(frontFootX - 7 * s, frontFootY + 1.5 * s);
  ctx.lineTo(frontFootX + 9 * s, frontFootY + 1.5 * s);
  ctx.stroke();

  ctx.strokeStyle = palette.primary;
  ctx.lineWidth = Math.max(2.6, 5.5 * s);
  ctx.beginPath();
  ctx.moveTo(hipX, hipY);
  ctx.lineTo(frontKneeX, frontKneeY);
  ctx.lineTo(frontFootX, frontFootY - 1.5 * s);
  ctx.stroke();

  // Boots
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.ellipse(backFootX, backFootY - 1.5 * s, 4 * s, 2.4 * s, 0, 0, Math.PI * 2);
  ctx.ellipse(frontFootX, frontFootY - 1.5 * s, 4.2 * s, 2.5 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  // Torso (aerodynamic skinsuit)
  ctx.strokeStyle = palette.primary;
  ctx.lineWidth = Math.max(4, 8.8 * s);
  ctx.beginPath();
  ctx.moveTo(hipX, hipY);
  ctx.lineTo(shoulderX, shoulderY);
  ctx.stroke();

  // Skinsuit speed stripe
  ctx.strokeStyle = palette.secondary;
  ctx.lineWidth = Math.max(1.5, 2.6 * s);
  ctx.beginPath();
  ctx.moveTo(hipX + 1 * s, hipY - 1.5 * s);
  ctx.lineTo(shoulderX + 1 * s, shoulderY - 1.5 * s);
  ctx.stroke();

  // Tucked or swinging arm
  const armSwing = isPreStart
    ? 0
    : skater.paceMode === 'spurt'
      ? strideSin * 9 * s
      : -10 * s;
  const handX = shoulderX + (skater.paceMode === 'spurt' ? armSwing : -11 * s);
  const handY = shoulderY + (skater.paceMode === 'spurt' ? 6 * s : 2 * s);

  ctx.strokeStyle = palette.primary;
  ctx.lineWidth = Math.max(2, 4.2 * s);
  ctx.beginPath();
  ctx.moveTo(shoulderX, shoulderY);
  ctx.lineTo((shoulderX + handX) * 0.5 - 2 * s, (shoulderY + handY) * 0.5 + 3 * s);
  ctx.lineTo(handX, handY);
  ctx.stroke();

  // ISU Upper-Arm Armband (White = Inner lane, Red = Outer lane)
  const armbandX = shoulderX + (handX - shoulderX) * 0.34;
  const armbandY = shoulderY + (handY - shoulderY) * 0.34 + 1 * s;
  const isWhiteArmband = skater.armband === 'white';
  ctx.fillStyle = isWhiteArmband ? '#f8fafc' : '#ef4444';
  ctx.strokeStyle = isWhiteArmband ? '#334155' : '#7f1d1d';
  ctx.lineWidth = Math.max(1, 1.4 * s);
  drawRoundedRectPath(ctx, armbandX - 3.6 * s, armbandY - 2.6 * s, 7.2 * s, 5.2 * s, 1.6 * s);
  ctx.fill();
  ctx.stroke();

  // Helmet / Hood + Visor
  const headX = shoulderX + 5.5 * s;
  const headY = shoulderY - 3.5 * s;
  ctx.fillStyle = palette.helmet;
  ctx.beginPath();
  ctx.arc(headX, headY, 5.2 * s, 0, Math.PI * 2);
  ctx.fill();

  if (skater.isGhost) {
    ctx.strokeStyle = '#a5f3fc';
    ctx.lineWidth = Math.max(1.2, 1.8 * s);
    ctx.stroke();
  }

  // Aero visor
  ctx.fillStyle = skater.isGhost ? '#ecfeff' : '#38bdf8';
  ctx.beginPath();
  ctx.ellipse(headX + 2.6 * s, headY + 0.5 * s, 2.8 * s, 1.9 * s, 0.15, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  // Ghost circular avatar pin + delta badge (matches mobile portrait mockup)
  if (skater.isGhost) {
    const pinY = -50 * s;
    ctx.globalAlpha = 0.96;

    // Circular avatar pin
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, pinY, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#cffafe';
    ctx.font = 'bold 10px Nunito, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const initial = (skater.name || 'G').trim().charAt(0).toUpperCase() || 'G';
    ctx.fillText(initial, 0, pinY + 0.5);

    if (typeof ghostDeltaSec === 'number' && Number.isFinite(ghostDeltaSec)) {
      const ahead = ghostDeltaSec <= 0;
      const sign = ahead ? '' : '+';
      const label = `${sign}${ghostDeltaSec.toFixed(2)}s`;
      const pillW = 48;
      const pillH = 16;
      const pillY = pinY - 22;

      ctx.fillStyle = ahead ? 'rgba(22, 163, 74, 0.92)' : 'rgba(220, 38, 38, 0.92)';
      drawRoundedRectPath(ctx, -pillW * 0.5, pillY, pillW, pillH, 8);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.font = '700 10px Rubik, monospace';
      ctx.fillText(label, 0, pillY + pillH * 0.5 + 0.5);
    }
  } else if (skater.isPlayer && s >= 0.55) {
    // Subtle player marker triangle above helmet
    const markerY = -44 * s;
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(0, markerY + 5);
    ctx.lineTo(-4.5, markerY - 2);
    ctx.lineTo(4.5, markerY - 2);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}
