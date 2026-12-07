import { SLIPSTREAM_MAX_GAP_M, SLIPSTREAM_MIN_GAP_M } from '../config/balance';
import { COACHES_CONFIG } from '../config/coaches';
import { DISTANCES_CONFIG } from '../config/distances';
import { computeGhostDeltaSec } from '../engine/ghostRecorder';
import {
  computeDistanceRaceLayout,
  forwardSDistance,
  getOvalSegmentAtS,
  isInCrossoverZone,
  normalizeS,
  projectOvalPosition,
} from '../engine/trackGeometry';
import type {
  CameraPreference,
  GhostRun,
  RaceSimulationState,
  RaceSkaterState,
  StadiumConfig,
} from '../types/domain';
import {
  drawIceSpray,
  drawRoundedRectPath,
  drawSkater,
  drawSlipstreamRibbon,
  type IceSprayParticle,
} from './SkaterPainter';

export type ActiveCameraMode = 'tv_oval' | 'chase_cam' | 'photofinish';

export interface OvalRenderOptions {
  ghostRun?: GhostRun | null;
  suitColorHex?: string;
  arenaTitle?: string;
}

interface ScreenPoint {
  x: number;
  y: number;
  scale: number;
  visible: boolean;
}

interface ProjectedSkater {
  skater: RaceSkaterState;
  x: number;
  y: number;
  scale: number;
  depthKey: number;
  facingRight: boolean;
  isCurve: boolean;
  visible: boolean;
  packIndex: number;
}

export function resolveEffectiveCameraMode(
  state: RaceSimulationState,
  player: RaceSkaterState | undefined
): ActiveCameraMode {
  const distCfg = DISTANCES_CONFIG[state.distanceId];
  const nearFinish =
    player != null &&
    player.targetDistanceM - player.distanceM <= 15 &&
    (state.phase === 'running' || state.phase === 'photofinish' || state.phase === 'finished');

  if (state.phase === 'photofinish' || state.phase === 'finished' || nearFinish) {
    return 'photofinish';
  }
  if (state.cameraPref === 'chase_cam' && distCfg.supportsChaseCam) {
    return 'chase_cam';
  }
  return 'tv_oval';
}

export class OvalRenderer {
  private camX = 0;
  private camY = 0;
  private camInitialized = false;
  private photofinishBlend = 0;
  private renderClockSec = 0;
  private particles: IceSprayParticle[] = [];

  public reset(): void {
    this.camInitialized = false;
    this.photofinishBlend = 0;
    this.particles = [];
  }

  public render(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    state: RaceSimulationState,
    stadium: StadiumConfig,
    dtSec = 0.016,
    options: OvalRenderOptions = {}
  ): ActiveCameraMode {
    const safeDt = Math.min(0.05, Math.max(0.001, Number.isFinite(dtSec) ? dtSec : 0.016));
    this.renderClockSec += safeDt;

    const player = state.skaters.find((s) => s.isPlayer) ?? state.skaters[0];
    const mode = resolveEffectiveCameraMode(state, player);

    const targetPhotoBlend = mode === 'photofinish' ? 1 : 0;
    const blendRate = 1 - Math.exp(-5.5 * safeDt);
    this.photofinishBlend += (targetPhotoBlend - this.photofinishBlend) * blendRate;

    // Update smooth TV camera target
    const lookAheadM = mode === 'photofinish' ? 2 : 7.5;
    const targetProj = player
      ? projectOvalPosition(
          state.geometry,
          mode === 'photofinish' ? 0 : player.sAlongOval + lookAheadM,
          mode === 'photofinish' ? state.geometry.laneWidthM * 0.5 : player.lateralOffsetM * 0.45
        )
      : { x: 0, y: 0 };

    if (!this.camInitialized) {
      this.camX = targetProj.x;
      this.camY = targetProj.y;
      this.camInitialized = true;
    } else {
      const camLerp = 1 - Math.exp(-7.5 * safeDt);
      this.camX += (targetProj.x - this.camX) * camLerp;
      this.camY += (targetProj.y - this.camY) * camLerp;
    }

    ctx.clearRect(0, 0, width, height);

    if (mode === 'chase_cam' && player) {
      this.renderChaseCam(ctx, width, height, state, stadium, player, safeDt, options);
    } else {
      this.renderTvOrPhotofinish(ctx, width, height, state, stadium, player, safeDt, options, mode);
    }

    return mode;
  }

  private drawBackdrop(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    stadium: StadiumConfig,
    horizonY: number,
    options: OvalRenderOptions
  ): void {
    const isThialf = stadium.id === 'heerenveen_thialf';

    if (stadium.indoor) {
      // Indoor vaulted roof & floodlights
      const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
      bgGrad.addColorStop(0, '#050b16');
      bgGrad.addColorStop(0.45, '#0b1830');
      bgGrad.addColorStop(1, '#081222');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Steel roof truss ribs
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
      ctx.lineWidth = 2;
      const archCount = 7;
      for (let i = 0; i <= archCount; i += 1) {
        const x = (width * i) / archCount;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.quadraticCurveTo(width * 0.5, horizonY * 0.25, x, horizonY * 0.72);
        ctx.stroke();
      }

      // Overhead LED floodlight bars
      const lightCount = 5;
      for (let i = 0; i < lightCount; i += 1) {
        const lx = width * (0.14 + (i * 0.72) / (lightCount - 1));
        const ly = horizonY * 0.22;
        const glow = ctx.createRadialGradient(lx, ly, 2, lx, ly, 65);
        glow.addColorStop(0, 'rgba(224, 242, 254, 0.55)');
        glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = glow;
        ctx.fillRect(lx - 65, ly - 40, 130, 80);

        ctx.fillStyle = '#e0f2fe';
        ctx.fillRect(lx - 18, ly - 3, 36, 5);
      }

      // Multi-tier stands
      const standTop = horizonY * 0.42;
      const standHeight = horizonY * 0.55;
      const standGrad = ctx.createLinearGradient(0, standTop, 0, standTop + standHeight);
      if (isThialf) {
        standGrad.addColorStop(0, 'rgba(154, 52, 18, 0.88)');
        standGrad.addColorStop(1, 'rgba(234, 88, 12, 0.45)');
      } else {
        standGrad.addColorStop(0, 'rgba(15, 23, 42, 0.9)');
        standGrad.addColorStop(1, 'rgba(30, 58, 95, 0.55)');
      }
      ctx.fillStyle = standGrad;
      ctx.fillRect(0, standTop, width, standHeight);

      // Crowd dots
      const cols = Math.max(24, Math.floor(width / 26));
      for (let r = 0; r < 3; r += 1) {
        const y = standTop + 10 + r * (standHeight * 0.26);
        for (let c = 0; c < cols; c += 1) {
          const x = (c + 0.5) * (width / cols) + ((r % 2) * 8);
          const pulse = Math.sin(this.renderClockSec * (2 + stadium.crowdPressure * 2) + c * 0.7 + r);
          ctx.fillStyle = isThialf
            ? pulse > 0
              ? 'rgba(251, 146, 60, 0.85)'
              : 'rgba(249, 115, 22, 0.7)'
            : pulse > 0.2
              ? 'rgba(125, 211, 252, 0.55)'
              : 'rgba(148, 163, 184, 0.35)';
          ctx.beginPath();
          ctx.arc(x, y, 2.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else {
      // Outdoor winter sky
      const skyGrad = ctx.createLinearGradient(0, 0, 0, height);
      const isTwilight = stadium.id === 'yard_sshor' || stadium.id === 'petrovka_dinamo';
      if (isTwilight) {
        skyGrad.addColorStop(0, '#0f172a');
        skyGrad.addColorStop(0.45, '#1e3a5f');
        skyGrad.addColorStop(1, '#0b1524');
      } else {
        skyGrad.addColorStop(0, '#0284c7');
        skyGrad.addColorStop(0.42, '#7dd3fc');
        skyGrad.addColorStop(1, '#0c1c32');
      }
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, width, height);

      // Mountains for high-altitude Medeo
      if (stadium.altitudeM >= 1000) {
        ctx.fillStyle = '#334155';
        ctx.beginPath();
        ctx.moveTo(0, horizonY);
        ctx.lineTo(width * 0.15, horizonY * 0.36);
        ctx.lineTo(width * 0.32, horizonY * 0.65);
        ctx.lineTo(width * 0.52, horizonY * 0.28);
        ctx.lineTo(width * 0.74, horizonY * 0.6);
        ctx.lineTo(width * 0.9, horizonY * 0.34);
        ctx.lineTo(width, horizonY * 0.7);
        ctx.lineTo(width, horizonY);
        ctx.closePath();
        ctx.fill();

        // Snow caps
        ctx.fillStyle = '#f1f5f9';
        for (const [px, py] of [
          [width * 0.15, horizonY * 0.36],
          [width * 0.52, horizonY * 0.28],
          [width * 0.9, horizonY * 0.34],
        ]) {
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px - 34, py + 24);
          ctx.lineTo(px + 34, py + 24);
          ctx.closePath();
          ctx.fill();
        }
      }

      // Pine / treeline silhouette along outdoor rink edge
      ctx.fillStyle = '#0f293a';
      const treeStep = 28;
      for (let x = 0; x <= width; x += treeStep) {
        const th = 14 + ((x * 13) % 18);
        ctx.beginPath();
        ctx.moveTo(x, horizonY);
        ctx.lineTo(x + treeStep * 0.45, horizonY - th);
        ctx.lineTo(x + treeStep * 0.9, horizonY);
        ctx.closePath();
        ctx.fill();
      }

      // Outdoor floodlight towers
      for (const tx of [width * 0.18, width * 0.82]) {
        ctx.strokeStyle = 'rgba(203, 213, 225, 0.4)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(tx, horizonY);
        ctx.lineTo(tx, horizonY * 0.22);
        ctx.stroke();

        ctx.fillStyle = '#fef9c3';
        ctx.fillRect(tx - 10, horizonY * 0.2, 20, 5);
      }

      // Animated wind streaks proportional to baseWindMs
      if (stadium.baseWindMs > 0.2) {
        const streakCount = Math.min(18, Math.round(stadium.baseWindMs * 4));
        ctx.strokeStyle = 'rgba(224, 242, 254, 0.25)';
        ctx.lineWidth = 1.2;
        for (let i = 0; i < streakCount; i += 1) {
          const speed = 45 + stadium.baseWindMs * 28;
          const sx = ((i * 97 + this.renderClockSec * speed) % (width + 80)) - 40;
          const sy = 20 + ((i * 53) % Math.max(40, horizonY - 25));
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx + 26 + stadium.baseWindMs * 6, sy + 2);
          ctx.stroke();
        }
      }
    }

    // Subtle stadium banner strip (altitude + name)
    const bannerW = Math.min(260, width * 0.48);
    const bannerH = 20;
    const bx = width * 0.5 - bannerW * 0.5;
    const by = Math.max(8, horizonY * 0.76);
    ctx.fillStyle = 'rgba(6, 13, 24, 0.72)';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.32)';
    ctx.lineWidth = 1;
    drawRoundedRectPath(ctx, bx, by, bannerW, bannerH, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#bae6fd';
    ctx.font = '700 10px Nunito, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const title = options.arenaTitle ?? stadium.id.replace(/_/g, ' ').toUpperCase();
    ctx.fillText(`${title} • ${stadium.altitudeM}m`, width * 0.5, by + bannerH * 0.5);
  }

  private projectTvPoint(
    wx: number,
    wy: number,
    wz: number,
    width: number,
    height: number
  ): ScreenPoint {
    const isPortrait = height > width;
    const basePxPerM = Math.min(width, height) * (isPortrait ? 0.036 : 0.025);
    const zoom = basePxPerM * (1 + this.photofinishBlend * 0.62);
    const dx = wx - this.camX;
    const dy = wy - this.camY;
    const depthY = -dy;
    const persp = 1 / (1 + Math.max(-0.42, depthY * 0.01));
    const tiltY = 0.54 - this.photofinishBlend * 0.06;

    return {
      x: width * 0.5 + dx * zoom * persp,
      y: height * 0.54 + (-dy) * zoom * tiltY * persp - wz * zoom * persp,
      scale: persp * (1 + this.photofinishBlend * 0.38),
      visible: true,
    };
  }

  private renderTvOrPhotofinish(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    state: RaceSimulationState,
    stadium: StadiumConfig,
    player: RaceSkaterState | undefined,
    dtSec: number,
    options: OvalRenderOptions,
    mode: ActiveCameraMode
  ): void {
    const horizonY = height * 0.28;
    this.drawBackdrop(ctx, width, height, stadium, horizonY, options);

    const geom = state.geometry;
    const lapL = geom.lapLengthM;
    const laneW = geom.laneWidthM;
    const samples = 96;

    const proj = (s: number, lat: number, z = 0) => {
      const p = projectOvalPosition(geom, s, lat);
      return this.projectTvPoint(p.x, p.y, z, width, height);
    };

    // Outer foam barrier skirt
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, horizonY, width, height - horizonY);

    // Build outer & inner oval polygons
    const outerRing: ScreenPoint[] = [];
    const innerRing: ScreenPoint[] = [];
    for (let i = 0; i <= samples; i += 1) {
      const s = (i / samples) * lapL;
      outerRing.push(proj(s, laneW * 2 + 1.4));
      innerRing.push(proj(s, -1.6));
    }

    // Ice sheet base gradient (modulated by iceHardness)
    const iceGrad = ctx.createLinearGradient(0, horizonY, 0, height);
    if (stadium.iceHardness === 'hard') {
      iceGrad.addColorStop(0, '#cfe9fb');
      iceGrad.addColorStop(0.5, '#e8f6ff');
      iceGrad.addColorStop(1, '#d8efff');
    } else if (stadium.iceHardness === 'medium') {
      iceGrad.addColorStop(0, '#bfdcf7');
      iceGrad.addColorStop(0.5, '#dbeafe');
      iceGrad.addColorStop(1, '#c7e2fc');
    } else {
      iceGrad.addColorStop(0, '#b6cde4');
      iceGrad.addColorStop(0.5, '#d1e3f5');
      iceGrad.addColorStop(1, '#bdd4ec');
    }

    // Fill outer ice oval
    ctx.fillStyle = iceGrad;
    ctx.beginPath();
    outerRing.forEach((pt, idx) => {
      if (idx === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.closePath();
    ctx.fill();

    // Inner infield frosted area
    ctx.fillStyle = stadium.indoor ? '#1e3a5f' : '#94a3b8';
    ctx.beginPath();
    innerRing.forEach((pt, idx) => {
      if (idx === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.closePath();
    ctx.fill();

    // Cushioned white foam perimeter pads (outer & inner)
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 6;
    ctx.beginPath();
    outerRing.forEach((pt, idx) => {
      if (idx === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.closePath();
    ctx.stroke();

    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 5;
    ctx.beginPath();
    innerRing.forEach((pt, idx) => {
      if (idx === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.closePath();
    ctx.stroke();

    // Subtle skate scratch arcs along curves
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
    ctx.lineWidth = 1;
    for (const offset of [0.4, 1.3, 2.4, 4.8, 6.2]) {
      ctx.beginPath();
      for (let i = 0; i <= 24; i += 1) {
        const s = (i / 24) * geom.segmentLengthS.curveM;
        const pt = proj(s, offset);
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.stroke();
    }

    // Lane boundary lines: inner (-0.5), divider (laneW*0.5), outer (laneW*1.5)
    const drawTrackLine = (lat: number, color: string, lw: number, dashed = false) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      if (dashed) ctx.setLineDash([8, 6]);
      ctx.beginPath();
      for (let i = 0; i <= samples; i += 1) {
        const s = (i / samples) * lapL;
        const pt = proj(s, lat);
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    };

    drawTrackLine(-0.5, '#2563eb', 2.2);
    drawTrackLine(laneW * 0.5, '#1d4ed8', 2.0, DISTANCES_CONFIG[state.distanceId].hasCrossovers);
    drawTrackLine(laneW * 1.5, '#1e40af', 2.4);

    // Holographic Crossover Corridor
    this.drawCrossoverCorridorTv(ctx, state, proj);

    // Biomechanic Ideal Line overlay
    const headCoach = COACHES_CONFIG[state.activeCoachId];
    const assistantCoach = state.assistantCoachId ? COACHES_CONFIG[state.assistantCoachId] : null;
    if (headCoach?.hasIdealLineOverlay || assistantCoach?.hasIdealLineOverlay) {
      ctx.save();
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 2.4;
      ctx.setLineDash([7, 5]);
      const baseLat = player?.lane === 'outer' ? laneW : 0;
      for (const startS of [0, geom.segmentLengthS.curveM + geom.segmentLengthS.straightM]) {
        ctx.beginPath();
        for (let i = 0; i <= 18; i += 1) {
          const s = startS + (i / 18) * geom.segmentLengthS.curveM;
          const pt = proj(s, baseLat - 0.2);
          if (i === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    // Staggered start lines
    const layout = computeDistanceRaceLayout(geom, state.distanceId, state.category);
    const drawLineAcrossLane = (s: number, latA: number, latB: number, color: string, lw: number) => {
      const pA = proj(s, latA);
      const pB = proj(s, latB);
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(pA.x, pA.y);
      ctx.lineTo(pB.x, pB.y);
      ctx.stroke();
    };
    drawLineAcrossLane(layout.innerStartS, -0.5, laneW * 0.5, '#f8fafc', 3);
    drawLineAcrossLane(layout.outerStartS, laneW * 0.5, laneW * 1.5, '#ef4444', 3);

    // Finish line + laser + gantry (s = 0)
    this.drawFinishLineAndGantryTv(ctx, state, stadium, proj);

    // Orange curve marker cones
    this.drawCurveConesTv(ctx, state, player, proj);

    // Coach with live split board at inner rail
    if (
      (headCoach?.hasSplitBoard || assistantCoach?.hasSplitBoard) &&
      state.coachSplitDeltaSec !== null
    ) {
      const coachPt = proj(lapL - 28, -2.9);
      this.drawCoachWithBoard(ctx, coachPt.x, coachPt.y, coachPt.scale, state.coachSplitDeltaSec);
    }

    // Slipstream ribbons + depth-sorted skaters
    this.drawSkatersAndEffects(ctx, state, player, dtSec, options, mode, (s, lat) => proj(s, lat));

    // Photofinish corner badge
    if (this.photofinishBlend > 0.45) {
      ctx.save();
      ctx.fillStyle = 'rgba(239, 68, 68, 0.88)';
      drawRoundedRectPath(ctx, width - 134, height - 38, 120, 24, 6);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 11px Rubik, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`LASER ${state.raceClockSec.toFixed(2)}s`, width - 74, height - 26);
      ctx.restore();
    }
  }

  private drawCrossoverCorridorTv(
    ctx: CanvasRenderingContext2D,
    state: RaceSimulationState,
    proj: (s: number, lat: number, z?: number) => ScreenPoint
  ): void {
    const distCfg = DISTANCES_CONFIG[state.distanceId];
    if (!distCfg.hasCrossovers) return;

    const { startS, endS } = state.geometry.crossoverZone;
    const laneW = state.geometry.laneWidthM;
    const isActive = state.mustSwapThisStraight;
    const isOmittedRule =
      distCfg.omitFirstStraightCrossover &&
      !state.mustSwapThisStraight &&
      state.crossoverCompletedForLap === 0;

    if (!isActive && !isOmittedRule) return;

    const p1 = proj(startS, -0.3);
    const p2 = proj(endS, -0.3);
    const p3 = proj(endS, laneW * 1.5);
    const p4 = proj(startS, laneW * 1.5);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.lineTo(p3.x, p3.y);
    ctx.lineTo(p4.x, p4.y);
    ctx.closePath();

    if (isActive) {
      ctx.fillStyle = 'rgba(34, 211, 238, 0.22)';
      ctx.fill();
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Animated golden chevrons
      const count = 5;
      const shift = (this.renderClockSec * 1.6) % 1;
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.88)';
      ctx.lineWidth = 2.5;
      for (let i = 0; i < count; i += 1) {
        const u = (i + shift) / count;
        const sPos = startS + (endS - startS) * u;
        const cLeft = proj(sPos - 2, laneW * 0.15);
        const cMid = proj(sPos + 2.5, laneW * 0.55);
        const cRight = proj(sPos - 2, laneW * 0.95);
        ctx.beginPath();
        ctx.moveTo(cLeft.x, cLeft.y);
        ctx.lineTo(cMid.x, cMid.y);
        ctx.lineTo(cRight.x, cRight.y);
        ctx.stroke();
      }
    } else {
      // Omitted 1st straight corridor (1000m / 1500m)
      ctx.fillStyle = 'rgba(148, 163, 184, 0.16)';
      ctx.fill();
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.65)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawFinishLineAndGantryTv(
    ctx: CanvasRenderingContext2D,
    state: RaceSimulationState,
    stadium: StadiumConfig,
    proj: (s: number, lat: number, z?: number) => ScreenPoint
  ): void {
    const laneW = state.geometry.laneWidthM;
    const fIn = proj(0, -0.5);
    const fOut = proj(0, laneW * 1.5);

    // Checkered / red ISU timing strip
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(fIn.x, fIn.y);
    ctx.lineTo(fOut.x, fOut.y);
    ctx.stroke();

    // Glowing red laser beam during running / photofinish
    if (state.phase === 'running' || state.phase === 'photofinish' || state.phase === 'finished') {
      const lIn = proj(0, -0.5, 0.5);
      const lOut = proj(0, laneW * 1.5, 0.5);
      ctx.save();
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(lIn.x, lIn.y);
      ctx.lineTo(lOut.x, lOut.y);
      ctx.stroke();

      // Finish tripod camera on inner edge
      const camBase = proj(0, -1.8, 0);
      const camTop = proj(0, -1.8, 1.3);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(camBase.x - 4, camBase.y);
      ctx.lineTo(camTop.x, camTop.y);
      ctx.lineTo(camBase.x + 4, camBase.y);
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(camTop.x - 5, camTop.y - 4, 10, 6);
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(camTop.x + 3, camTop.y - 1, 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Overhead timing gantry (electronic timing or photofinish)
    if (stadium.hasElectronicTiming || this.photofinishBlend > 0.25) {
      const gIn = proj(0, -0.8, 3.6);
      const gOut = proj(0, laneW * 1.7, 3.6);
      ctx.save();
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(fIn.x, fIn.y);
      ctx.lineTo(gIn.x, gIn.y);
      ctx.lineTo(gOut.x, gOut.y);
      ctx.lineTo(fOut.x, fOut.y);
      ctx.stroke();

      const midX = (gIn.x + gOut.x) * 0.5;
      const midY = (gIn.y + gOut.y) * 0.5;
      ctx.fillStyle = '#020617';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.5;
      drawRoundedRectPath(ctx, midX - 34, midY - 11, 68, 22, 4);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#f87171';
      ctx.font = '700 11px Rubik, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(state.raceClockSec.toFixed(2), midX, midY + 0.5);
      ctx.restore();
    }
  }

  private drawCurveConesTv(
    ctx: CanvasRenderingContext2D,
    state: RaceSimulationState,
    player: RaceSkaterState | undefined,
    proj: (s: number, lat: number, z?: number) => ScreenPoint
  ): void {
    const { curveM, straightM } = state.geometry.segmentLengthS;
    const laneW = state.geometry.laneWidthM;
    const coneStep = 4.6;
    const isPlayerStumbling = (player?.stumbleTimerSec ?? 0) > 0;

    const drawCone = (s: number, lat: number) => {
      const pt = proj(s, lat, 0);
      const size = Math.max(3, 6.2 * pt.scale);
      const nearPlayer =
        isPlayerStumbling &&
        player != null &&
        Math.abs(normalizeS(s - player.sAlongOval, state.geometry.lapLengthM)) < 6;

      ctx.fillStyle = nearPlayer ? '#fef08a' : '#f97316';
      ctx.beginPath();
      ctx.moveTo(pt.x, pt.y - size * 1.4);
      ctx.lineTo(pt.x - size * 0.85, pt.y + size * 0.2);
      ctx.lineTo(pt.x + size * 0.85, pt.y + size * 0.2);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#c2410c';
      ctx.beginPath();
      ctx.moveTo(pt.x, pt.y - size * 1.4);
      ctx.lineTo(pt.x + size * 0.85, pt.y + size * 0.2);
      ctx.lineTo(pt.x, pt.y + size * 0.2);
      ctx.closePath();
      ctx.fill();
    };

    for (const curveStart of [0, curveM + straightM]) {
      for (let d = 2; d < curveM - 1; d += coneStep) {
        drawCone(curveStart + d, -0.35);
        drawCone(curveStart + d, laneW - 0.35);
      }
    }
  }

  private drawCoachWithBoard(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    scale: number,
    deltaSec: number
  ): void {
    const s = Math.max(0.45, scale);
    ctx.save();
    ctx.translate(x, y);

    // Coach figure in blue track jacket
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-3 * s, -12 * s, 2.5 * s, 12 * s);
    ctx.fillRect(0.5 * s, -12 * s, 2.5 * s, 12 * s);
    ctx.fillStyle = '#0284c7';
    drawRoundedRectPath(ctx, -5 * s, -24 * s, 10 * s, 13 * s, 3 * s);
    ctx.fill();
    ctx.fillStyle = '#fde68a';
    ctx.beginPath();
    ctx.arc(0, -28 * s, 3.8 * s, 0, Math.PI * 2);
    ctx.fill();

    // Handheld split board
    const sign = deltaSec <= 0 ? '' : '+';
    const text = `${sign}${deltaSec.toFixed(2)}`;
    const bw = 46;
    const bh = 18;
    ctx.fillStyle = '#020617';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.5;
    drawRoundedRectPath(ctx, -bw * 0.5, -48 * s, bw, bh, 4);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = deltaSec <= 0 ? '#22c55e' : '#ef4444';
    ctx.font = '700 11px Rubik, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, -48 * s + bh * 0.5 + 0.5);
    ctx.restore();
  }

  private renderChaseCam(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    state: RaceSimulationState,
    stadium: StadiumConfig,
    player: RaceSkaterState,
    dtSec: number,
    options: OvalRenderOptions
  ): void {
    const horizonY = height * 0.30;
    this.drawBackdrop(ctx, width, height, stadium, horizonY, options);

    const geom = state.geometry;
    const pCam = projectOvalPosition(geom, player.sAlongOval, player.lateralOffsetM);
    const fx = Math.cos(pCam.headingRad);
    const fy = Math.sin(pCam.headingRad);
    const rx = Math.sin(pCam.headingRad);
    const ry = -Math.cos(pCam.headingRad);
    const eyeX = pCam.x - fx * 6.0;
    const eyeY = pCam.y - fy * 6.0;
    const camHeightM = 2.5;
    const focalPx = Math.min(width, height) * 0.92;
    const rollShift = pCam.isCurve ? -18 : 0;

    const projectChase = (wx: number, wy: number, wz = 0): ScreenPoint => {
      const vx = wx - eyeX;
      const vy = wy - eyeY;
      const zCam = vx * fx + vy * fy;
      if (zCam <= 0.7) {
        return { x: width * 0.5, y: height * 1.4, scale: 0, visible: false };
      }
      const xCam = vx * rx + vy * ry;
      const sx = width * 0.5 + (xCam / zCam) * focalPx;
      const sy =
        horizonY +
        (camHeightM / zCam) * focalPx -
        (wz / zCam) * focalPx +
        rollShift * (xCam / Math.max(10, zCam));
      return {
        x: sx,
        y: sy,
        scale: Math.max(0.25, Math.min(2.2, 6.2 / zCam)),
        visible: true,
      };
    };

    const projS = (s: number, lat: number, wz = 0) => {
      const p = projectOvalPosition(geom, s, lat);
      return projectChase(p.x, p.y, wz);
    };

    // Draw ice ribbon ahead (-3m to +54m)
    const laneW = geom.laneWidthM;
    const stepM = 2;
    const leftEdge: ScreenPoint[] = [];
    const rightEdge: ScreenPoint[] = [];
    for (let d = -3; d <= 54; d += stepM) {
      const s = player.sAlongOval + d;
      leftEdge.push(projS(s, -1.2));
      rightEdge.push(projS(s, laneW * 2 + 0.8));
    }

    ctx.fillStyle = stadium.iceHardness === 'hard' ? '#dff2ff' : '#d0e6fa';
    ctx.beginPath();
    leftEdge.forEach((pt, idx) => {
      if (idx === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    for (let i = rightEdge.length - 1; i >= 0; i -= 1) {
      ctx.lineTo(rightEdge[i].x, rightEdge[i].y);
    }
    ctx.closePath();
    ctx.fill();

    // Lane dividers & foam borders
    const drawChaseLine = (lat: number, color: string, lw: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.beginPath();
      let started = false;
      for (let d = -2; d <= 54; d += stepM) {
        const pt = projS(player.sAlongOval + d, lat);
        if (!pt.visible) continue;
        if (!started) {
          ctx.moveTo(pt.x, pt.y);
          started = true;
        } else {
          ctx.lineTo(pt.x, pt.y);
        }
      }
      ctx.stroke();
    };
    drawChaseLine(-1.2, '#f8fafc', 5);
    drawChaseLine(laneW * 2 + 0.8, '#f8fafc', 5);
    drawChaseLine(-0.4, '#2563eb', 2.4);
    drawChaseLine(laneW * 0.5, '#1d4ed8', 2.2);
    drawChaseLine(laneW * 1.5, '#1e40af', 2.4);

    // Orange cones ahead in curves
    for (let d = 1; d <= 52; d += 4.2) {
      const s = normalizeS(player.sAlongOval + d, geom.lapLengthM);
      const seg = getOvalSegmentAtS(geom, s);
      if (seg === 'curve1' || seg === 'curve2') {
        for (const lat of [-0.35, laneW - 0.35]) {
          const pt = projS(s, lat);
          if (!pt.visible) continue;
          const sz = Math.max(2.5, 6.5 * pt.scale);
          ctx.fillStyle = '#f97316';
          ctx.beginPath();
          ctx.moveTo(pt.x, pt.y - sz * 1.5);
          ctx.lineTo(pt.x - sz * 0.8, pt.y);
          ctx.lineTo(pt.x + sz * 0.8, pt.y);
          ctx.closePath();
          ctx.fill();
        }
      }
    }

    // Crossover corridor highlight ahead if in/near crossover straight
    if (DISTANCES_CONFIG[state.distanceId].hasCrossovers && state.mustSwapThisStraight) {
      for (let d = 0; d <= 48; d += 4) {
        const s = normalizeS(player.sAlongOval + d, geom.lapLengthM);
        if (isInCrossoverZone(geom, s)) {
          const a = projS(s, 0);
          const b = projS(s, laneW);
          if (a.visible && b.visible) {
            ctx.strokeStyle = 'rgba(34, 211, 238, 0.55)';
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
      }
    }

    // Skaters depth-sorted
    this.drawSkatersAndEffects(ctx, state, player, dtSec, options, 'chase_cam', (s, lat) =>
      projS(s, lat)
    );
  }

  private drawSkatersAndEffects(
    ctx: CanvasRenderingContext2D,
    state: RaceSimulationState,
    player: RaceSkaterState | undefined,
    dtSec: number,
    options: OvalRenderOptions,
    mode: ActiveCameraMode,
    projectFn: (s: number, lat: number) => ScreenPoint
  ): void {
    const geom = state.geometry;
    const ghostDeltaSec =
      options.ghostRun && player
        ? computeGhostDeltaSec(options.ghostRun, player.distanceM, state.raceClockSec, player.speedMs)
        : null;

    // Step and spawn ice spray particles
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const p of this.particles) {
      p.x += p.vx * dtSec;
      p.y += p.vy * dtSec;
      p.vy += 45 * dtSec;
      p.life -= dtSec;
    }

    const projected: ProjectedSkater[] = [];
    let rivalCounter = 0;

    for (const skater of state.skaters) {
      const pt = projectFn(skater.sAlongOval, skater.lateralOffsetM);
      if (!pt.visible) continue;

      const pos = projectOvalPosition(geom, skater.sAlongOval, skater.lateralOffsetM);
      const aheadPos = projectOvalPosition(geom, skater.sAlongOval + 1.5, skater.lateralOffsetM);
      const pAhead = this.projectTvPoint(aheadPos.x, aheadPos.y, 0, 1000, 600);
      const pNow = this.projectTvPoint(pos.x, pos.y, 0, 1000, 600);
      const facingRight = mode === 'chase_cam' ? true : pAhead.x >= pNow.x;

      if (
        (state.phase === 'running' || state.phase === 'photofinish') &&
        skater.speedMs > 8 &&
        !skater.isGhost &&
        (pos.isCurve || skater.paceMode === 'spurt' || state.phase === 'photofinish') &&
        this.particles.length < 70
      ) {
        this.particles.push({
          x: pt.x + (facingRight ? -6 : 6) * pt.scale,
          y: pt.y,
          vx: (facingRight ? -1 : 1) * (18 + Math.random() * 26) * pt.scale,
          vy: -(14 + Math.random() * 24) * pt.scale,
          life: 0.25 + Math.random() * 0.2,
          maxLife: 0.45,
          size: Math.max(1, 2.2 * pt.scale),
        });
      }

      const packIndex = skater.id.startsWith('rival_') ? rivalCounter++ : 0;
      projected.push({
        skater,
        x: pt.x,
        y: pt.y,
        scale: pt.scale,
        depthKey: pt.y,
        facingRight,
        isCurve: pos.isCurve,
        visible: pt.visible,
        packIndex,
      });
    }

    // Depth sort: farthest (smallest screenY) drawn first
    projected.sort((a, b) => a.depthKey - b.depthKey);

    // Slipstream ribbons
    const hasCrossovers = DISTANCES_CONFIG[state.distanceId].hasCrossovers;
    for (const item of projected) {
      if (
        !item.skater.inDraft ||
        item.skater.isGhost ||
        item.skater.disqualReason !== null ||
        item.skater.finishTimeSec !== null
      ) {
        continue;
      }
      let leader: ProjectedSkater | undefined;
      let bestGap = Number.POSITIVE_INFINITY;
      for (const other of projected) {
        if (
          other.skater.id === item.skater.id ||
          other.skater.isGhost ||
          other.skater.disqualReason !== null ||
          other.skater.finishTimeSec !== null
        ) {
          continue;
        }
        const gapM = forwardSDistance(
          item.skater.sAlongOval,
          other.skater.sAlongOval,
          geom.lapLengthM
        );
        if (gapM < SLIPSTREAM_MIN_GAP_M - 1e-9 || gapM > SLIPSTREAM_MAX_GAP_M + 1e-9) {
          continue;
        }
        const sameTrack = hasCrossovers
          ? other.skater.lane === item.skater.lane
          : Math.abs(other.skater.lateralOffsetM - item.skater.lateralOffsetM) <= 1.25;
        if (sameTrack && gapM < bestGap) {
          bestGap = gapM;
          leader = other;
        }
      }
      if (leader) {
        drawSlipstreamRibbon(
          ctx,
          leader.x,
          leader.y,
          item.x,
          item.y,
          item.scale,
          this.renderClockSec
        );
      }
    }

    drawIceSpray(ctx, this.particles);

    for (const item of projected) {
      drawSkater(ctx, {
        skater: item.skater,
        screenX: item.x,
        screenY: item.y,
        scale: item.scale,
        facingRight: item.facingRight,
        isCurve: item.isCurve,
        phase: state.phase,
        renderClockSec: this.renderClockSec,
        suitColorHex: options.suitColorHex,
        ghostDeltaSec: item.skater.isGhost ? ghostDeltaSec : null,
        packIndex: item.packIndex,
      });
    }
  }
}

export function renderOvalFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: RaceSimulationState,
  stadium: StadiumConfig,
  dtSec = 0.016,
  options: OvalRenderOptions = {}
): ActiveCameraMode {
  const renderer = new OvalRenderer();
  return renderer.render(ctx, width, height, state, stadium, dtSec, options);
}

export type { CameraPreference };
