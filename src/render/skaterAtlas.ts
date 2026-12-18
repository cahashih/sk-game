import { OrthographicCamera, Scene, WebGLRenderer, type Vector3 } from 'three';
import { RACE_MODEL as M } from '../config/raceModel';
import { KITS } from '../config/skatingKits';
import { TECHNIQUES } from '../config/skatingMotion';
import { athlete } from '../studio/athlete';
import { studioLighting } from '../studio/lighting';
import type { TrackedSkater } from './OvalRenderer';
import type { ModelFrame, ModelLayer } from './raceModels';
import { reflectionMask } from './skaterReflection';
import { raceStride } from './raceStride';
import type { BladeContact } from './SkaterPainter';

const ghost = { ...KITS.rival_iceblue, suit: '#35cdef', shade: '#147cbd' };
const half = M.tileMetres / 2;

interface Tile {
  sx: number;
  sy: number;
  span: number;
  scale: number;
  blade: BladeContact;
  headMarker: { x: number; y: number };
  shadows: { x: number; y: number; angle: number; length: number; opacity: number }[];
}

function view(item: TrackedSkater, { cam, shot }: ModelFrame) {
  const x = Math.cos(item.heading),
    y = Math.sin(item.heading);
  // Dot the track tangent with the real camera axes, including its damped heading.
  const sin = -(cam.rx * x + cam.ry * y);
  const cos = -(cam.fx * x + cam.fy * y);
  const elevation =
    shot === 'chase_cam'
      ? M.rearElevation
      : shot === 'ice_level'
        ? M.iceElevation
        : shot === 'head-on'
          ? M.frontElevation
          : Math.atan2(cam.hz, item.depth);
  const up = Math.sin(elevation),
    flat = Math.cos(elevation);
  return {
    sin,
    cos,
    up,
    flat,
    project: (p: Vector3) => ({
      x: p.x * cos - p.z * sin,
      y: (p.x * sin + p.z * cos) * up - p.y * flat,
    }),
  };
}

/** Render the visible athletes into independent tiles using a single skeleton.
 * The 2D compositor can then interleave the dial, ghost, spray and the field in depth order. */
export function createAtlas(data: ArrayBuffer): ModelLayer | undefined {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
  });
  if (!context) return undefined;
  const model = athlete(data);
  const scene = new Scene();
  const mask = reflectionMask();
  const camera = new OrthographicCamera(
    -half,
    half,
    half + M.tileCentre,
    -half + M.tileCentre,
    0.1,
    14
  );
  const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  renderer.setClearColor(0, 0);
  renderer.autoClear = false;
  scene.add(model.root, ...studioLighting());
  const slots = new Map<string, Tile>();
  let tile = 0,
    columns = 0,
    rows = 0;
  let failed = false;
  renderer.debug.onShaderError = () => {
    failed = true;
  };
  function layout(count: number, requested: number) {
    // Grow once for the largest shot. Avoid reallocating the drawing buffer as rivals pass.
    const cap = count > 2 ? M.maxPackTile : M.maxTile;
    const size = Math.min(
      cap,
      Math.max(M.minTile, Math.ceil(requested / M.resolutionStep) * M.resolutionStep)
    );
    const cols = Math.min(3, count);
    const lines = Math.ceil(count / cols);
    if (columns && cols <= columns && lines <= rows && size <= tile) return;
    tile = size;
    columns = cols;
    rows = lines;
    renderer.setSize(columns * tile, rows * tile, false);
  }

  return {
    render(frame) {
      slots.clear();
      if (failed || context.isContextLost()) return false;
      const visible = frame.skaters.filter(
        (item) => item.heightPx > 0 && frame.poses.has(item.skater.id)
      );
      if (!visible.length || visible.length > M.maxActors) return false;
      const target = visible.find((item) => item.skater.isPlayer) ?? visible[0];
      layout(
        frame.fieldSize,
        ((target.heightPx * M.tileMetres) / M.sideHeight) *
          Math.min(frame.pixelRatio, M.maxPixelRatio)
      );
      renderer.setScissorTest(false);
      renderer.clear();
      renderer.setScissorTest(true);
      for (let i = 0; i < visible.length; i++) {
        const item = visible[i];
        const sk = item.skater;
        const motion = frame.poses.get(sk.id)!;
        const fixedBlade = sk.isPlayer && frame.fixedBlade;
        const {
          frame: pose,
          support,
          side,
          drive,
        } = raceStride(motion, sk.distanceM, sk.targetDistanceM - sk.distanceM, fixedBlade);
        const style = TECHNIQUES[motion.style ?? 'allround'];
        const width = style.build;
        model.appearance(!!motion.women, motion.faceId, motion.stayer,
          motion.won ? 1 : -(motion.fatigue ?? 0) - (1 - (motion.settle ?? 1)) * .2);
        const height = frame.shot === 'chase_cam' ? M.rearHeight : M.sideHeight;
        const scale =
          (item.heightPx * style.height) / (height + (motion.coast ?? 0) * M.riseOnCoast);
        model.root.scale.x = width;
        model.update(pose);
        model.dress(
          sk.isGhost ? ghost : KITS[item.skin ?? (sk.isPlayer ? 'player' : 'rival')],
          sk.isPlayer ? frame.bootTier : 0,
          fixedBlade,
          sk.isPlayer ? frame.equipment : undefined
        );
        const lens = view(item, frame);
        camera.position.set(lens.sin * lens.flat, lens.up, lens.cos * lens.flat).multiplyScalar(5);
        camera.lookAt(0, 0, 0);
        const sx = tile * (i % columns),
          sy = tile * Math.floor(i / columns);
        const fromBottom = canvas.height - sy - tile;
        renderer.setViewport(sx, fromBottom, tile, tile);
        renderer.setScissor(sx, fromBottom, tile, tile);
        if (!sk.isGhost && item.heightPx >= M.reflection.minPixels) {
          model.root.scale.y = -1;
          renderer.render(scene, camera);
          renderer.render(mask, camera);
          renderer.clearDepth();
          model.root.scale.y = 1;
          if (item.heightPx >= M.sun.minPixels && frame.fieldSize <= 3) {
            // Same skinned vertices as the athlete. The sun stays fixed to
            // the oval, including when the lens orbits through the turn.
            const cs = Math.cos(item.heading),
              sn = Math.sin(item.heading);
            const cast = model.body.material.uniforms.sunOffset.value;
            cast.set(M.sun.y * cs - M.sun.x * sn, M.sun.x * cs + M.sun.y * sn);
            model.root.updateMatrixWorld();
            renderer.render(model.body, camera);
            renderer.clearDepth();
            cast.set(0, 0);
          }
        }
        renderer.render(scene, camera);

        const anchor = support.origin.clone();
        anchor.x *= width;
        const foot = lens.project(anchor);
        const blade: BladeContact = {
          x: item.x + foot.x * scale,
          y: item.y + foot.y * scale,
          side,
          drive,
          forward: anchor.z,
          lateral: -anchor.x,
        };
        // Unproject the actual on-screen blade. The art scale is exaggerated
        // for readability, so the physical ankle alone would leave a detached trail.
        const cam = frame.cam;
        if (blade.y > cam.oy + 1) {
          const depth = (cam.focal * cam.hz) / (blade.y - cam.oy);
          const right = ((blade.x - cam.ox) * depth) / cam.focal;
          blade.ice = {
            x: cam.ex + cam.fx * depth + cam.rx * right,
            y: cam.ey + cam.fy * depth + cam.ry * right,
          };
        }
        const shadows = [pose.left, pose.right].map((boot) => {
          const p = boot.origin.clone();
          p.x *= width;
          p.y = 0;
          const ground = lens.project(p);
          const axis = lens.project(p.set(0, 0, 1).applyQuaternion(boot.q));
          return {
            x: item.x + ground.x * scale,
            y: item.y + ground.y * scale,
            angle: Math.atan2(axis.y, axis.x),
            length: Math.max(M.shadow.minSpan, Math.hypot(axis.x, axis.y)),
            opacity: M.shadow.opacity * Math.exp(-boot.origin.y / M.shadow.falloff),
          };
        });
        const head = pose.bones.head.origin.clone();
        head.x *= width;
        const headMarker = lens.project(head);
        slots.set(sk.id, {
          headMarker: {
            x: item.x + headMarker.x * scale,
            y: item.y + (headMarker.y - M.marker.lift) * scale,
          },
          sx,
          sy,
          scale,
          span: scale * M.tileMetres,
          blade,
          shadows,
        });
      }
      renderer.setScissorTest(false);
      return !failed && !context.isContextLost();
    },
    draw(ctx, item) {
      const slot = slots.get(item.skater.id);
      if (!slot) return;
      paintTile(ctx, canvas, tile, item, slot);
      return slot.blade;
    },
    markPlayer(ctx, id) {
      const tile = slots.get(id);
      if (!tile) return;
      const size = Math.max(M.marker.minPx, Math.min(M.marker.maxPx, tile.scale * M.marker.scale));
      ctx.save();
      ctx.translate(tile.headMarker.x, tile.headMarker.y);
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
    },
    dispose() {
      slots.clear();
      mask.geometry.dispose();
      mask.material.dispose();
      model.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}

function paintTile(
  ctx: CanvasRenderingContext2D,
  atlas: HTMLCanvasElement,
  tile: number,
  item: TrackedSkater,
  { sx, sy, span, scale, shadows }: Tile
) {
  const x = item.x - span / 2,
    y = item.y - scale * M.tileCentre - span / 2;
  ctx.save();
  if (item.skater.isGhost) ctx.globalAlpha = 0.52;
  else
    for (const shadow of shadows) {
      ctx.save();
      ctx.translate(shadow.x, shadow.y);
      ctx.rotate(shadow.angle);
      ctx.scale(M.shadow.length * scale * shadow.length, M.shadow.width * scale);
      const shade = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      shade.addColorStop(0, 'rgba(9,39,71,' + shadow.opacity + ')');
      shade.addColorStop(1, 'rgba(9,39,71,0)');
      ctx.fillStyle = shade;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
    }
  ctx.drawImage(atlas, sx, sy, tile, tile, x, y, span, span);
  ctx.restore();
}
