import { RUN_UP, TURN } from '../config/raceControl';
import { RACE_MODEL } from '../config/raceModel';
import { bodyFollowOffset } from './bodyFollow';
import {
  BROADCAST as B,
  CAMERA_DAMPING,
  FINISH_FLASH_SEC,
  FLASH_SEC,
  MAX_SPRAY_PARTICLES,
  RIBBON_SCALE_REF,
  RING_LEAD_M,
  RING_RADIUS_M,
  SPRAY,
} from '../config/animation';
import { SLIPSTREAM_MAX_GAP_M, SLIPSTREAM_MIN_GAP_M } from '../config/balance';
import { DISTANCES_CONFIG } from '../config/distances';
import { resolveRacePanorama, type RaceWeather } from '../config/raceArt';
import { MOTION } from '../config/skatingMotion';
import { computeGhostDeltaSec } from '../engine/ghostRecorder';
import { normalRhythmPhase } from '../engine/raceTelemetry';
import { forwardSDistance, projectOvalPosition } from '../engine/trackGeometry';
import type {
  CameraPreference,
  FootSide,
  GhostRun,
  RacePanoramaId,
  RaceSimulationState,
  RaceSkaterState,
  SkaterSkinId,
  StadiumConfig,
} from '../types/domain';
import {
  drawRhythmRing,
  paintAtmosphere,
  pushFlashColor,
  type RingFlash,
  type SnowFlake,
} from './effects';
import { IceTrails, LensTransition } from './iceTrails';
import {
  CHASE_VIEW,
  FAR_STANDS_DEPTH_M,
  FINISH_VIEW,
  MIN_DEPTH_M,
  SIDE_VIEW,
  buildChaseCamera,
  buildHeadOnCamera,
  buildSideCamera,
  clamp,
  computeAutoZoom,
  dampHeading,
  broadcastAngle,
  foregroundOpacity,
  isPortrait,
  project,
  projectSample,
  resolveEffectiveCameraMode,
  sampleTrack,
  sampleTrackRange,
  screenMotionSign,
  type ActiveCameraMode,
  type CameraRig,
  type SceneCamera,
  type Shot,
  type TrackSample,
} from './sceneCamera';
import type { RaceModels } from './raceModels';
import type { RaceWorld } from './raceWorld';
import type { StridePose } from './skaterAnimation';
import { SkaterAnimation } from './skaterAnimation';
import {
  SKATER_HEIGHT_M,
  drawIceSpray,
  drawSkater,
  drawGhostPin,
  drawLiveRivalPin,
  drawSlipstreamRibbon,
  type BladeContact,
  type IceSprayParticle,
  type SkaterView,
} from './SkaterPainter';
import {
  isOutdoorsPanorama,
  paintBackdrop,
  paintCrossoverCorridor,
  paintIdealLine,
  paintProps,
  paintTrack,
} from './trackPaint';
import { paintFinishGantry } from './finishGantry';

export type { ActiveCameraMode };

export interface OvalRenderOptions {
  replay?: { shot: ActiveCameraMode; poses: ReadonlyMap<string, StridePose> };
  nextFoot?: FootSide;
  ghostRun?: GhostRun | null;
  suitColorHex?: string;
  /** Sprite skin of the player (and their team), from `resolvePlayerSkin`. */
  playerSkin?: SkaterSkinId;
  bootTier?: number;
  equipment?: import('../config/equipmentLook').EquipmentLook;
  fixedBlade?: boolean;
  followBody?: boolean;
  /** Sprite skins of the rivals by skater id, from `resolveRivalSkin`. */
  rivalSkins?: Readonly<Record<string, SkaterSkinId>>;
  panorama?: RacePanoramaId;
  weather?: RaceWeather | null;
  /** The player won the matchup: unlocks the victory pose after the finish. */
  won?: boolean;
}

export interface TrackedSkater {
  heading: number;
  skater: RaceSkaterState;
  x: number;
  y: number;
  depth: number;
  /** On-screen height of the skater in pixels. */
  heightPx: number;
  /** Scale of the procedural fallback figure (1 ≈ 46 px tall). */
  scale: number;
  facingRight: boolean;
  isCurve: boolean;
  blade?: BladeContact;
  packIndex: number;
  skin: SkaterSkinId | undefined;
}

/**
 * Draws the race as a 2.5D broadcast scene: a parallax grandstand, the ice in
 * perspective, volumetric props, articulated skaters and the holographic rhythm dial.
 *
 * `uiSmoke.test.ts` pins the number of `ctx.createLinearGradient` calls per frame
 * (3, or 6 while a same-lane slipstream ribbon is drawn), so the scene uses exactly
 * three linear gradients — panorama tint, ground and ice sheet — plus three per
 * ribbon. Everything else is painted with radial gradients, images and flat fills.
 */
export class OvalRenderer {
  constructor(
    private readonly models?: RaceModels,
    private readonly world?: RaceWorld
  ) {}
  private readonly trails = new IceTrails();
  private readonly transition = new LensTransition();
  private speedBlend = 0;
  private readonly motion = new Map<string, StridePose>();
  get poses(): ReadonlyMap<string, StridePose> {
    return this.motion;
  }
  private readonly animation = new SkaterAnimation();
  private heading: number | null = null;
  private finishBlend = 0;
  private sprayBudget = 0;
  private renderClockSec = 0;
  /** Smoothed lens zoom of the current shot (`null` until the first frame). */
  private zoom: number | null = null;
  private lastShot: Shot | null = null;
  private lastLapLengthM = Number.NaN;
  /** Time spent in the finished phase: drives the photo-finish freeze. */
  private finishAgeSec = 0;
  private particles: IceSprayParticle[] = [];
  private flakes: SnowFlake[] = [];
  private ringFlash: RingFlash | null = null;
  private pushed = false;
  private processedEvents = 0;

  /** Horizontal scroll of the grandstand in screen pixels (parallax). */
  private panoScrollPx = 0;
  private lastCamX = 0;
  private lastCamY = 0;

  public reset(): void {
    this.renderClockSec = 0;
    this.animation.reset();
    this.motion.clear();
    this.trails.reset();
    this.transition.reset();
    this.speedBlend = 0;
    this.heading = null;
    this.finishBlend = 0;
    this.sprayBudget = 0;
    this.zoom = null;
    this.lastShot = null;
    this.lastLapLengthM = Number.NaN;
    this.finishAgeSec = 0;
    this.particles = [];
    this.flakes = [];
    this.ringFlash = null;
    this.pushed = false;
    this.processedEvents = 0;

    this.panoScrollPx = 0;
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
    const safeDt = clamp(Number.isFinite(dtSec) ? dtSec : 0.016, 0.001, 0.05);
    let player = state.skaters.find((s) => s.isPlayer) ?? state.skaters[0];
    const mode = options.replay?.shot ?? resolveEffectiveCameraMode(state, player);
    if (!player || width < 2 || height < 2) return mode;

    this.renderClockSec += safeDt;
    this.finishAgeSec = state.phase === 'finished' ? this.finishAgeSec + safeDt : 0;
    if (!options.replay) this.updateRingFlash(state, player, safeDt);
    const coast = clamp((this.finishAgeSec - FINISH_VIEW.holdSec) / MOTION.coastSec, 0, 1);
    // Keep rolling after the freeze. This displacement is for the camera only.
    if (coast > 0) {
      const offset = MOTION.coastSpeed * MOTION.coastSec * (coast - 0.5 * coast ** 2);
      player = { ...player, sAlongOval: player.sAlongOval + offset };
      state = { ...state, skaters: state.skaters.map((sk) => (sk.isPlayer ? player : sk)) };
    }
    const speedGoal = clamp(player.speedMs / B.speedRef, 0, 1);
    this.speedBlend += (speedGoal - this.speedBlend) * (1 - Math.exp(-B.reaction * safeDt));

    // A different shot (or a new race on another oval) is a camera cut: nothing carries over.
    const shot = options.replay?.shot ?? this.resolveShot(mode, state);
    const trackingFinish = this.lastShot === 'tv_oval' && shot === 'photofinish';
    const cut =
      (shot !== this.lastShot && !trackingFinish) ||
      state.geometry.lapLengthM !== this.lastLapLengthM;
    if (
      cut &&
      this.lastShot &&
      state.geometry.lapLengthM === this.lastLapLengthM &&
      shot !== 'head-on' &&
      !(this.world?.isDirectCanvas() && !options.replay)
    ) {
      this.transition.capture(ctx);
    }
    this.lastShot = shot;
    if (cut) {
      this.lastLapLengthM = state.geometry.lapLengthM;
      this.zoom = null;
      this.particles = [];
      this.flakes = [];
    }

    const geom = state.geometry;
    const panorama =
      options.panorama ?? resolveRacePanorama(stadium, state.distanceId, options.weather ?? null);

    /* Camera -------------------------------------------------------------------------------- */
    let rig: CameraRig;
    let lineup = 0;
    if (shot === 'head-on') {
      rig = buildHeadOnCamera(width, height, geom);
      this.zoom = 1;
    } else if (shot === 'chase_cam') {
      const full = buildChaseCamera(
        width,
        height,
        geom,
        player.sAlongOval,
        player.lateralOffsetM,
        1
      );
      const target = computeAutoZoom(
        full,
        state,
        player,
        width,
        height,
        B.chaseZoom,
        CHASE_VIEW.zoomMin
      );
      this.zoom = this.approachZoom(target, safeDt);
      rig = buildChaseCamera(
        width,
        height,
        geom,
        player.sAlongOval,
        player.lateralOffsetM,
        this.zoom
      );
    } else {
      const finishShot = shot === 'photofinish';
      const goal = finishShot ? 1 : 0;
      this.finishBlend = cut
        ? goal
        : this.finishBlend +
          (goal - this.finishBlend) * (1 - Math.exp(-CAMERA_DAMPING.finish * safeDt));
      const opening = B.packOpening;
      const u =
        state.distanceId === 'mass_start'
          ? clamp(1 - (player.distanceM - opening.holdM) / opening.fadeM, 0, 1)
          : 0;
      lineup = u * u * (3 - 2 * u);
      const baseAnchor = isPortrait(width, height)
        ? SIDE_VIEW.portraitAnchorX
        : SIDE_VIEW.anchorX + this.finishBlend * (SIDE_VIEW.finishAnchorX - SIDE_VIEW.anchorX);
      const anchorX =
        baseAnchor +
        ((isPortrait(width, height) ? opening.portrait : opening.anchor) - baseAnchor) * lineup;
      const low = shot === 'ice_level';
      const { yaw, turn, gate } = broadcastAngle(geom, player.sAlongOval, player.distanceM);
      const yawSign = low ? B.lowYaw : yaw + (1 - yaw) * this.finishBlend;
      const lift = low ? 0 : turn * (1 - this.finishBlend) * (1 - lineup);
      const full = buildSideCamera(
        width,
        height,
        geom,
        player.sAlongOval,
        player.lateralOffsetM,
        1,
        anchorX,
        yawSign,
        low,
        lineup,
        lift
      );
      const zoomCap = finishShot ? SIDE_VIEW.finishZoom : 1 + B.speedZoom * this.speedBlend;
      const target = computeAutoZoom(
        full,
        state,
        player,
        width,
        height,
        low ? B.lowZoom : zoomCap + gate * (SIDE_VIEW.gateZoom - zoomCap),
        // The ice-level view follows technique even when a rival drops out of frame.
        low
          ? B.lowZoomMin
          : isPortrait(width, height)
            ? SIDE_VIEW.portraitZoomMin
            : SIDE_VIEW.zoomMin
      );
      this.zoom = this.approachZoom(target, safeDt);
      rig = buildSideCamera(
        width,
        height,
        geom,
        player.sAlongOval,
        player.lateralOffsetM,
        this.zoom,
        anchorX,
        yawSign,
        low,
        lineup,
        lift
      );
    }
    const anchor = projectOvalPosition(geom, player.sAlongOval, player.lateralOffsetM);
    this.heading = dampHeading(
      rig,
      anchor,
      cut ? null : this.heading,
      1 - Math.exp(-CAMERA_DAMPING.heading * safeDt)
    );
    // Keep the entire stroke above the right thumb controls and the replay timeline.
    if (isPortrait(width, height)) {
      const feet = options.replay
        ? height - B.replayClearancePx
        : clamp(height - B.thumbDeckPx, height * B.portraitFeetMin, height * B.portraitFeetMax);
      // A trailing blade projects lower than the athlete's anchor in the rear view.
      const reach =
        shot === 'chase_cam' && !options.replay ? CHASE_VIEW.rearReachM * rig.pxPerM : 0;
      const lift = Math.max(0, project(rig.cam, anchor.x, anchor.y).y + reach - feet);
      rig.cam.oy -= lift;
      rig.horizonY -= lift;
      rig.farBoardsY -= lift;
    }
    const cam = rig.cam;

    for (const sk of state.skaters) {
      const replayPose = options.replay?.poses.get(sk.id);
      const pose =
        replayPose ??
        this.animation.advance(
          sk,
          state.phase,
          projectOvalPosition(geom, sk.sAlongOval, sk.lateralOffsetM).isCurve ||
            (sk.isPlayer && state.control?.turn === 'locked'),
          this.renderClockSec,
          sk.isPlayer && this.pushed,
          sk.isPlayer ? normalRhythmPhase(state) : undefined,
          geom.innerCurveRadiusM + sk.lateralOffsetM,
          state.distanceId,
          sk.isPlayer ? state.control?.powerPct : undefined,
          sk.fallRemaining ?? (sk.isPlayer ? state.control?.fallRemaining : 0)
        );
      this.motion.set(sk.id, {
        ...pose,
        fixedBlade: sk.isPlayer && options.fixedBlade,
        ice: shot === 'ice_level',
        women: state.category === 'women',
        coast,
        won: sk.isPlayer && options.won,
      });
    }

    const motion = this.motion.get(player.id);
    if (options.followBody && motion && shot !== 'head-on' && shot !== 'photofinish') {
      const offset = bodyFollowOffset(
        motion,
        player.distanceM,
        player.targetDistanceM - player.distanceM,
        Boolean(this.models) && ctx.canvas?.dataset?.skaterRenderer !== 'canvas',
        width / rig.pxPerM
      );
      // Move the entire rig across the track so ice, props and rivals share parallax.
      const track = sampleTrack(geom, player.sAlongOval);
      cam.ex -= track.ox * offset;
      cam.ey -= track.oy * offset;
    }

    // The grandstand slides against the camera's own travel, far slower than the ice.
    if (!cut) {
      const travelX = cam.ex - this.lastCamX;
      const travelY = cam.ey - this.lastCamY;
      this.panoScrollPx += (cam.focal * (travelX * cam.rx + travelY * cam.ry)) / FAR_STANDS_DEPTH_M;
    }
    this.lastCamX = cam.ex;
    this.lastCamY = cam.ey;

    /* Scene --------------------------------------------------------------------------------- */
    ctx.clearRect(0, 0, width, height);
    const blur =
      options.replay || shot === 'head-on' || state.phase === 'finished' ? 0 : this.speedBlend;

    const view: SkaterView = shot === 'chase_cam' ? 'chase' : shot === 'head-on' ? 'front' : 'side';
    const tracked = this.trackSkaters(cam, state, view, shot, width, height, options, lineup);
    const playerItem = tracked.find((item) => item.skater === player) ?? null;
    const skaterOpacities = new Map<string, number>();
    for (const item of tracked) {
      const opacity =
        playerItem &&
        view === 'side' &&
        !item.skater.isGhost &&
        state.skaters.length <= B.detailedFieldSize
          ? foregroundOpacity(playerItem, item)
          : 1;
      skaterOpacities.set(item.skater.id, opacity);
    }

    const skaterFrame = {
      skaters: tracked,
      poses: this.motion,
      cam,
      shot,
      pixelRatio: ctx.canvas.width / width,
      fieldSize: state.skaters.length,
      bootTier: options.bootTier,
      equipment: options.equipment,
      fixedBlade: options.fixedBlade,
    };

    const worldFrame = this.world?.render(
      cam,
      width,
      height,
      state,
      stadium,
      panorama,
      shot,
      this.models ? { frame: skaterFrame, opacities: skaterOpacities } : undefined
    );
    const unifiedSkaters = worldFrame?.skaters;
    if (this.world && ctx.canvas?.dataset) {
      const worldBackend = worldFrame ? 'webgl3d' : 'canvas';
      if (ctx.canvas.dataset.worldRenderer !== worldBackend) {
        ctx.canvas.dataset.worldRenderer = worldBackend;
      }
    }
    let gate: TrackSample | undefined;
    if (worldFrame) {
      // Zero-copy on live race: mounted WebGL canvas sits behind ctx.canvas in GPU compositor.
      // Only copy in replay modal (FinishViewer) where FinishViewer owns its own 2D canvas.
      if (!worldFrame.direct || options.replay) {
        ctx.drawImage(worldFrame.canvas, 0, 0, width, height);
      }
      const range = sampleTrackRange(shot, geom, player.sAlongOval);
      ctx.save();
      ctx.beginPath();
      const horizon = Math.max(0, rig.horizonY);
      ctx.rect(0, horizon, width, height - horizon);
      ctx.clip();
      paintIdealLine(ctx, cam, state, range);
      paintCrossoverCorridor(ctx, cam, state, range);
      ctx.restore();
      gate = paintProps(ctx, cam, state, range, { skipCurveBlocks: true });
    } else {
      paintBackdrop(ctx, rig, width, height, panorama, this.panoScrollPx, blur, stadium.id);
      gate = paintTrack(ctx, rig, width, height, state, stadium, panorama, shot);
    }
    this.trails.paint(ctx, cam, this.renderClockSec, width, height);
    const ghostDeltaSec = options.ghostRun
      ? computeGhostDeltaSec(options.ghostRun, player.distanceM, state.raceClockSec, player.speedMs)
      : null;

    // Only touch the legacy offscreen skaterAtlas when unified WebGL3D did not draw the skaters.
    const layer =
      unifiedSkaters || this.world?.contextLost ? undefined : this.models?.render(skaterFrame);
    if (this.models && ctx.canvas.dataset) {
      const backend = unifiedSkaters || layer ? 'webgl' : 'canvas';
      if (ctx.canvas.dataset.skaterRenderer !== backend)
        ctx.canvas.dataset.skaterRenderer = backend;
    }
    this.drawSlipstreams(ctx, tracked, state);

    // Far skaters, then the dial on the ice, then everyone nearer than the player.
    let dialDrawn = Boolean(options.replay);
    for (const item of tracked) {
      if (!dialDrawn && playerItem && item.depth <= playerItem.depth) {
        this.drawDial(ctx, cam, state, player, playerItem, options.nextFoot);
        dialDrawn = true;
      }
      const opacity = skaterOpacities.get(item.skater.id) ?? 1;
      const unifiedBlade = unifiedSkaters?.blades.get(item.skater.id);
      if (unifiedBlade) {
        this.motion.get(item.skater.id)!.supportSide = unifiedBlade.side;
        if (item.skater.isGhost) {
          ctx.save();
          ctx.translate(item.x, item.y);
          drawGhostPin(ctx, item.skater.name, item.heightPx, ghostDeltaSec);
          ctx.restore();
        } else if (!options.replay && item.skater.isRemoteHuman) {
          ctx.save();
          ctx.translate(item.x, item.y);
          drawLiveRivalPin(ctx, item.skater.name, item.heightPx);
          ctx.restore();
        }
        item.blade = unifiedBlade;
      } else {
        if (opacity < 1) {
          ctx.save();
          ctx.globalAlpha *= opacity;
        }
        const modelBlade = layer?.draw(ctx, item);
        if (modelBlade) this.motion.get(item.skater.id)!.supportSide = modelBlade.side;
        if (modelBlade && item.skater.isGhost) {
          ctx.save();
          ctx.translate(item.x, item.y);
          drawGhostPin(ctx, item.skater.name, item.heightPx, ghostDeltaSec);
          ctx.restore();
        } else if (modelBlade && !options.replay && item.skater.isRemoteHuman) {
          ctx.save();
          ctx.translate(item.x, item.y);
          drawLiveRivalPin(ctx, item.skater.name, item.heightPx);
          ctx.restore();
        }
        item.blade =
          modelBlade ??
          drawSkater(ctx, {
            skater: item.skater,
            animation: this.motion.get(item.skater.id),
            simplifyTrim: tracked.length > B.detailedFieldSize && !item.skater.isPlayer,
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
            skin: item.skin,
            view,
            heightPx: item.heightPx,
            distanceToFinishM: item.skater.targetDistanceM - item.skater.distanceM,
            won: options.won === true,
          });
        if (opacity < 1) ctx.restore();
      }
      if (item.blade && state.phase !== 'finished')
        this.trails.add(this.renderClockSec, geom, item.skater, item.blade);
    }

    if (gate) paintFinishGantry(ctx, cam, gate, geom.laneWidthM, playerItem);
    if (
      !options.replay &&
      (state.distanceId === 'mass_start' || state.distanceId === 'team_pursuit')
    ) {
      const hm = unifiedSkaters?.headMarkers.get(player.id);
      if (hm) {
        const size = Math.max(
          RACE_MODEL.marker.minPx,
          Math.min(RACE_MODEL.marker.maxPx, hm.scale * RACE_MODEL.marker.scale)
        );
        ctx.save();
        ctx.translate(hm.x, hm.y);
        ctx.scale(size, size);
        ctx.beginPath();
        ctx.moveTo(-1, -0.8);
        ctx.lineTo(0, -0.52);
        ctx.lineTo(1, -0.8);
        ctx.lineTo(0, 0.15);
        ctx.closePath();
        ctx.lineJoin = 'round';
        ctx.lineWidth = 0.35;
        ctx.strokeStyle = '#073754';
        ctx.stroke();
        ctx.lineWidth = 0.14;
        ctx.strokeStyle = '#fff';
        ctx.stroke();
        ctx.fillStyle = '#31ffff';
        ctx.fill();
        ctx.restore();
      } else {
        layer?.markPlayer(ctx, player.id);
      }
    }
    this.drawSpray(ctx, tracked, state, safeDt, view);
    const outdoor = isOutdoorsPanorama(panorama);
    const storm = outdoor && options.weather?.isSnowstorm === true;
    const flashAlpha =
      shot === 'head-on' ? 0.85 * Math.exp((-7 * this.finishAgeSec) / FINISH_FLASH_SEC) : 0;
    paintAtmosphere(ctx, width, height, this.flakes, safeDt, {
      snowCount: storm ? 110 : outdoor ? 22 : 0,
      windPxPerSec: storm ? 150 : outdoor ? 26 : 0,
      stormAlpha: storm ? 1 : 0,
      flashAlpha,
    });

    this.transition.paint(ctx, safeDt, width, height);
    if (state.phase === 'running' && state.raceClockSec < RUN_UP.flashSec && !options.replay) {
      ctx.save();
      ctx.fillStyle = '#d4faff';
      ctx.globalAlpha = 0.24 * (1 - state.raceClockSec / RUN_UP.flashSec) ** 2;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
    return mode;
  }

  /**
   * Photo finish is two beats: the head-on camera freezes the throw at the line for
   * a moment, then the broadcast camera takes the celebration.
   */
  private resolveShot(mode: ActiveCameraMode, state: RaceSimulationState): Shot {
    if (mode !== 'photofinish') return mode;
    return state.phase === 'finished' && this.finishAgeSec < FINISH_VIEW.holdSec
      ? 'head-on'
      : 'photofinish';
  }

  /** Widen quickly so a rival never pops into frame, tighten slowly. */
  private approachZoom(target: number, dtSec: number): number {
    if (this.zoom === null) return target;
    const rate = target < this.zoom ? CAMERA_DAMPING.widen : CAMERA_DAMPING.tighten;
    return this.zoom + (target - this.zoom) * (1 - Math.exp(-rate * dtSec));
  }

  /** Projects every skater the shot can see, far to near. */
  private trackSkaters(
    cam: SceneCamera,
    state: RaceSimulationState,
    view: SkaterView,
    shot: Shot,
    width: number,
    height: number,
    options: OvalRenderOptions,
    lineup: number
  ): TrackedSkater[] {
    const geom = state.geometry;
    // The head-on and photo-finish cameras are fixed on the line: skaters anywhere
    // along the straight stay in the list (the test relies on a far rival drawn
    // mirrored). The tracking shots may drop whoever has left the frame.
    const wide = shot === 'head-on' || shot === 'photofinish';
    const cullDepth = view === 'front' ? 1.7 : MIN_DEPTH_M;
    const tracked: TrackedSkater[] = [];
    let rivalCounter = 0;
    // Once the race is over, rivals who have finished glide on into the warm-up lane
    // instead of piling onto the line where the simulation parks them.
    let coolDownSlot = 0;

    for (const skater of state.skaters) {
      const coolingDown =
        state.phase === 'finished' &&
        !skater.isPlayer &&
        !skater.isGhost &&
        skater.finishTimeSec !== null;
      const drawS = coolingDown ? skater.sAlongOval + 6 + coolDownSlot * 3 : skater.sAlongOval;
      if (coolingDown) coolDownSlot += 1;
      const pos = projectOvalPosition(geom, drawS, coolingDown ? -3.4 : skater.lateralOffsetM);
      const pt = project(cam, pos.x, pos.y);
      if (pt.depth <= cullDepth) continue;
      const heightPx = SKATER_HEIGHT_M * pt.pxPerM * (1 - lineup * (1 - B.packOpening.scale));
      if (!wide && (pt.x < -heightPx || pt.x > width + heightPx)) continue;
      if (pt.y - heightPx > height + 8) continue;

      const packIndex = skater.id.startsWith('rival_') ? rivalCounter++ : 0;
      const onPlayerSide = skater.isPlayer || skater.teamId === 'player';
      tracked.push({
        heading: pos.headingRad,
        skater,
        x: pt.x,
        y: pt.y,
        depth: pt.depth,
        heightPx,
        scale: heightPx / 46,
        facingRight:
          view !== 'side' ? true : screenMotionSign(cam, pos.x, pos.y, pos.headingRad) === 1,
        isCurve: pos.isCurve,
        packIndex,
        // Ghosts use a dedicated translucent palette in both renderers.
        skin: skater.isGhost
          ? undefined
          : onPlayerSide
            ? options.playerSkin
            : options.rivalSkins?.[skater.id],
      });
    }

    tracked.sort((a, b) => b.depth - a.depth);
    return tracked;
  }

  /** Aerodynamic ribbons from each leader to the skater drafting right behind. */
  private drawSlipstreams(
    ctx: CanvasRenderingContext2D,
    tracked: TrackedSkater[],
    state: RaceSimulationState
  ): void {
    const geom = state.geometry;
    const hasCrossovers = DISTANCES_CONFIG[state.distanceId].hasCrossovers;
    const isLive = (item: TrackedSkater): boolean =>
      !item.skater.isGhost &&
      item.skater.disqualReason === null &&
      item.skater.finishTimeSec === null;

    for (const item of tracked) {
      if (!item.skater.inDraft || !isLive(item)) continue;
      let leader: TrackedSkater | undefined;
      let bestGap = Number.POSITIVE_INFINITY;
      for (const other of tracked) {
        if (other === item || !isLive(other)) continue;
        const gapM = forwardSDistance(
          item.skater.sAlongOval,
          other.skater.sAlongOval,
          geom.lapLengthM
        );
        if (gapM < SLIPSTREAM_MIN_GAP_M - 1e-9 || gapM > SLIPSTREAM_MAX_GAP_M + 1e-9) continue;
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
          clamp(item.scale / RIBBON_SCALE_REF, 0.6, 2.4),
          this.renderClockSec
        );
      }
    }
  }

  /** Ice spray kicked up by the skates through the turns, in the final sprint and at the line. */
  private drawSpray(
    ctx: CanvasRenderingContext2D,
    tracked: TrackedSkater[],
    state: RaceSimulationState,
    dtSec: number,
    view: SkaterView
  ): void {
    const racing = state.phase === 'running' || state.phase === 'photofinish';
    this.sprayBudget += dtSec * SPRAY.rate;
    const drops = Math.floor(this.sprayBudget);
    this.sprayBudget -= drops;
    let alive = 0;
    for (const p of this.particles) {
      p.x += p.vx * dtSec;
      p.y += p.vy * dtSec;
      p.vy += SPRAY.gravity * dtSec;
      p.life -= dtSec;
      if (p.life > 0) this.particles[alive++] = p;
    }
    this.particles.length = alive;

    if (racing) {
      for (const item of tracked) {
        const skater = item.skater;
        const blade = item.blade;
        if (skater.isGhost || !blade) continue;
        const pushed = skater.isPlayer && this.pushed;
        const slidingFall = (skater.fallRemaining ?? 0) > TURN.riseSec && skater.speedMs > 2.5;
        const spraying =
          skater.speedMs > SPRAY.minSpeed &&
          (item.isCurve ||
            skater.paceMode === 'spurt' ||
            skater.boosting ||
            state.phase === 'photofinish');
        const launching = skater.distanceM > 0 && skater.distanceM < RUN_UP.length;
        const count = slidingFall
          ? Math.max(2, drops * 4)
          : pushed
            ? SPRAY.pushCount
            : launching && blade.drive > 0.38
              ? drops * RUN_UP.spray
              : skater.boosting && blade.drive > 0.18
                ? Math.max(1, drops * 2)
                : spraying && blade.drive > 0.25
                  ? drops
                  : 0;
        for (let n = 0; n < count && this.particles.length < MAX_SPRAY_PARTICLES; n++) {
          const weight =
            (item.heightPx / SPRAY.referenceHeight) *
            (slidingFall ? 1.35 : 0.55 + 0.45 * blade.drive);
          const direction = view === 'chase' ? blade.side : item.facingRight ? -1 : 1;
          this.particles.push({
            x: blade.x + (slidingFall ? (Math.random() - 0.5) * 14 : 0),
            y: blade.y,
            vx:
              direction *
              (SPRAY.speed * (slidingFall ? 1.55 : 1) + Math.random() * SPRAY.spread) *
              weight,
            vy:
              -(SPRAY.lift * (slidingFall ? 1.35 : 1) + Math.random() * SPRAY.spread) * weight,
            life: SPRAY.lifeSec * (slidingFall ? 1.3 : 1) - Math.random() * SPRAY.lifeJitter,
            maxLife: SPRAY.lifeSec * (slidingFall ? 1.3 : 1),
            size: Math.max(1, Math.min(6, (slidingFall ? 3.1 : 2.2) * weight)),
          });
        }
      }
    }

    drawIceSpray(ctx, this.particles);
  }

  /** The rhythm dial lying on the ice under the player's skates. */
  private drawDial(
    ctx: CanvasRenderingContext2D,
    cam: SceneCamera,
    state: RaceSimulationState,
    player: RaceSkaterState,
    item: TrackedSkater,
    nextFoot?: FootSide
  ): void {
    if (state.phase !== 'running' && state.phase !== 'photofinish') return;
    const geom = state.geometry;
    if (state.control) return;
    const dialS = player.sAlongOval + RING_LEAD_M;
    const centre = projectSample(cam, sampleTrack(geom, dialS), player.lateralOffsetM);
    const anchor = projectOvalPosition(geom, dialS, player.lateralOffsetM);
    // The dial is a circle on the ice, so it flattens with the camera's elevation.
    const groundDist = Math.max(0.5, Math.hypot(anchor.x - cam.ex, anchor.y - cam.ey));
    const tanElevation = cam.hz / groundDist;
    const squash = clamp(tanElevation / Math.sqrt(1 + tanElevation * tanElevation), 0.2, 0.45);
    drawRhythmRing(
      ctx,
      centre.x,
      centre.y,
      (RING_RADIUS_M * item.heightPx) / SKATER_HEIGHT_M,
      squash,
      state.rhythmCursor,
      state.rhythmWindow.center,
      state.rhythmWindow.halfWidth,
      Math.abs(state.rhythmCursor - state.rhythmWindow.center) <= state.rhythmWindow.halfWidth,
      item.facingRight ? 1 : -1,
      this.ringFlash,
      nextFoot
    );
  }

  /** Remembers the player's latest push so the dial can flash its verdict. */
  private updateRingFlash(
    state: RaceSimulationState,
    player: RaceSkaterState,
    dtSec: number
  ): void {
    this.pushed = false;
    if (this.ringFlash) {
      this.ringFlash.ageSec += dtSec;
      if (this.ringFlash.ageSec >= FLASH_SEC) this.ringFlash = null;
    }
    const events = state.events;
    for (let i = this.processedEvents; i < events.length; i++) {
      const event = events[i];
      if (event.skaterId !== player.id || !event.type.startsWith('push_')) continue;
      this.pushed = event.type !== 'push_miss';
      const color = pushFlashColor(event.type);
      this.ringFlash = color ? { color, ageSec: 0 } : null;
    }
    this.processedEvents = events.length;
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

export { resolveEffectiveCameraMode } from './sceneCamera';
export type { CameraPreference };
