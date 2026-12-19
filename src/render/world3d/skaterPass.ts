import {
  CanvasTexture,
  CustomBlending,
  DoubleSide,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  NoToneMapping,
  OneFactor,
  OneMinusSrcAlphaFactor,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  UnsignedByteType,
  WebGLRenderTarget,
  type Vector3,
  type WebGLRenderer,
} from 'three';
import { RACE_MODEL as M } from '../../config/raceModel';
import { KITS } from '../../config/skatingKits';
import { TECHNIQUES } from '../../config/skatingMotion';
import { athlete } from '../../studio/athlete';
import { studioLighting } from '../../studio/lighting';
import type { TrackedSkater } from '../OvalRenderer';
import type { ModelFrame } from '../raceModels';
import { raceStride } from '../raceStride';
import { reflectionMask } from '../skaterReflection';
import type { BladeContact } from '../SkaterPainter';

const ghostKit = { ...KITS.rival_iceblue, suit: '#35cdef', shade: '#147cbd' };
const half = M.tileMetres / 2;

export interface UnifiedSkaterResult {
  blades: ReadonlyMap<string, BladeContact>;
  headMarkers: ReadonlyMap<string, { x: number; y: number; scale: number }>;
}

export interface UnifiedSkaterPass {
  render(
    frame: ModelFrame,
    cssW: number,
    cssH: number,
    opacities: ReadonlyMap<string, number>
  ): UnifiedSkaterResult | undefined;
  dispose(): void;
}

function viewAngles(item: TrackedSkater, { cam, shot }: ModelFrame) {
  const x = Math.cos(item.heading);
  const y = Math.sin(item.heading);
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
  const up = Math.sin(elevation);
  const flat = Math.cos(elevation);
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

function createShadowTexture(): CanvasTexture {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(9, 39, 71, 1)');
  grad.addColorStop(1, 'rgba(9, 39, 71, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

/**
 * Renders all visible 3D skaters, boot contact shadows, and ice reflections directly onto
 * the single RaceWorldScene WebGL2 canvas — eliminating a second WebGL context and all
 * WebGL -> Canvas2D drawImage GPU readbacks.
 */
export function createUnifiedSkaterPass(
  renderer: WebGLRenderer,
  suitData: ArrayBuffer,
  isMobile: boolean
): UnifiedSkaterPass {
  const model = athlete(suitData);
  const skaterScene = new Scene();
  skaterScene.add(model.root, ...studioLighting());
  const mask = reflectionMask();

  // Reusable VRAM multisampled render target for reflection fade & translucent skaters (ghosts/foreground fade)
  const rtSize = isMobile ? 384 : 512;
  const rt = new WebGLRenderTarget(rtSize, rtSize, {
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    type: UnsignedByteType,
    depthBuffer: true,
    stencilBuffer: false,
    samples: isMobile ? 2 : 4,
  });

  const tileCam = new OrthographicCamera(
    -half,
    half,
    half + M.tileCentre,
    -half + M.tileCentre,
    0.1,
    14
  );
  const screenCam = new OrthographicCamera(-1, 1, 1, -1, 0.1, 14);

  // Screen-space pixel overlay scene for blitting GPU shadow quads & RT reflection quads
  const quadCam = new OrthographicCamera(0, 1, 0, 1, -1, 1);
  const quadScene = new Scene();
  const unitGeo = new PlaneGeometry(2, 2);

  const shadowTex = createShadowTexture();
  const shadowMat = new MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: DoubleSide,
  });
  const shadowQuad = new Mesh(unitGeo, shadowMat);
  shadowQuad.frustumCulled = false;

  const blitMat = new ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: DoubleSide,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    uniforms: {
      tMap: { value: rt.texture },
      uOpacity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tMap;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        gl_FragColor = texture2D(tMap, vUv) * uOpacity;
      }
    `,
  });
  const blitQuad = new Mesh(unitGeo, blitMat);
  blitQuad.frustumCulled = false;
  quadScene.add(shadowQuad, blitQuad);

  const blades = new Map<string, BladeContact>();
  const headMarkers = new Map<string, { x: number; y: number; scale: number }>();

  const render = (
    frame: ModelFrame,
    cssW: number,
    cssH: number,
    opacities: ReadonlyMap<string, number>
  ): UnifiedSkaterResult | undefined => {
    blades.clear();
    headMarkers.clear();
    const visible = frame.skaters.filter(
      (item) => item.heightPx > 0 && frame.poses.has(item.skater.id)
    );
    if (!visible.length || visible.length > M.maxActors) return undefined;

    const prevToneMapping = renderer.toneMapping;
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.toneMapping = NoToneMapping;

    // Screen-pixel camera (y-down matches CSS coordinates directly: left=0, right=cssW, top=0, bottom=cssH)
    quadCam.left = 0;
    quadCam.right = cssW;
    quadCam.top = 0;
    quadCam.bottom = cssH;
    quadCam.updateProjectionMatrix();

    for (const item of visible) {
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
      model.appearance(
        !!motion.women,
        motion.faceId,
        motion.stayer,
        motion.won ? 1 : -(motion.fatigue ?? 0) - (1 - (motion.settle ?? 1)) * 0.2
      );
      const height = frame.shot === 'chase_cam' ? M.rearHeight : M.sideHeight;
      const scale =
        (item.heightPx * style.height) / (height + (motion.coast ?? 0) * M.riseOnCoast);
      model.root.scale.set(width, 1, 1);
      model.update(pose);
      model.dress(
        sk.isGhost ? ghostKit : KITS[item.skin ?? (sk.isPlayer ? 'player' : 'rival')],
        sk.isPlayer ? frame.bootTier : 0,
        fixedBlade,
        sk.isPlayer ? frame.equipment : undefined
      );

      const lens = viewAngles(item, frame);
      const itemOpacity = sk.isGhost ? 0.52 : (opacities.get(sk.id) ?? 1);
      const span = scale * M.tileMetres;
      const cx = item.x;
      const cy = item.y - scale * M.tileCentre;

      // 1. Boot contact shadows directly on the main GPU canvas (0 Canvas2D allocations)
      if (!sk.isGhost) {
        renderer.setRenderTarget(null);
        renderer.setViewport(0, 0, cssW, cssH);
        renderer.setScissorTest(false);
        blitQuad.visible = false;
        shadowQuad.visible = true;
        for (const boot of [pose.left, pose.right]) {
          const p = boot.origin.clone();
          p.x *= width;
          p.y = 0;
          const ground = lens.project(p);
          const axis = lens.project(p.set(0, 0, 1).applyQuaternion(boot.q));
          const sx = item.x + ground.x * scale;
          const sy = item.y + ground.y * scale;
          const angle = Math.atan2(axis.y, axis.x);
          const len = Math.max(M.shadow.minSpan, Math.hypot(axis.x, axis.y));
          shadowMat.opacity =
            M.shadow.opacity * Math.exp(-boot.origin.y / M.shadow.falloff) * itemOpacity;
          shadowQuad.position.set(sx, sy, 0);
          shadowQuad.rotation.set(0, 0, angle);
          shadowQuad.scale.set(M.shadow.length * scale * len, M.shadow.width * scale, 1);
          renderer.render(quadScene, quadCam);
        }
      }

      // 2. Reflection pass (via small GPU VRAM render target so reflectionMask fades cleanly with zero limb overlap)
      const needsReflect = !sk.isGhost && item.heightPx >= M.reflection.minPixels;
      const needsSunShadow =
        needsReflect && item.heightPx >= M.sun.minPixels && frame.fieldSize <= 3;

      if (needsReflect || itemOpacity < 0.995) {
        tileCam.position.set(lens.sin * lens.flat, lens.up, lens.cos * lens.flat).multiplyScalar(5);
        tileCam.lookAt(0, 0, 0);
        renderer.setRenderTarget(rt);
        renderer.setClearColor(0x000000, 0);
        renderer.clear(true, true, false);

        if (needsReflect) {
          model.root.scale.y = -1;
          renderer.render(skaterScene, tileCam);
          renderer.render(mask, tileCam);
          renderer.clearDepth();
          model.root.scale.y = 1;
        }
        if (needsSunShadow) {
          const cs = Math.cos(item.heading);
          const sn = Math.sin(item.heading);
          const cast = model.body.material.uniforms.sunOffset.value;
          cast.set(M.sun.y * cs - M.sun.x * sn, M.sun.x * cs + M.sun.y * sn);
          model.root.updateMatrixWorld();
          renderer.render(model.body, tileCam);
          renderer.clearDepth();
          cast.set(0, 0);
        }
        if (itemOpacity < 0.995) {
          // Render translucent ghost or foreground-faded skater into RT for clean single-layer opacity
          renderer.render(skaterScene, tileCam);
        }

        // Composite RT quad straight onto main WebGL canvas (100% GPU VRAM -> GPU framebuffer)
        renderer.setRenderTarget(null);
        renderer.setViewport(0, 0, cssW, cssH);
        renderer.setScissorTest(false);
        shadowQuad.visible = false;
        blitQuad.visible = true;
        blitMat.uniforms.uOpacity.value = itemOpacity;
        // PlaneGeometry(2, 2) with quadCam (top=0, bottom=cssH) flips Y relative to standard UV, so scale.y = -span/2
        blitQuad.position.set(cx, cy, 0);
        blitQuad.rotation.set(0, 0, 0);
        blitQuad.scale.set(span * 0.5, -span * 0.5, 1);
        renderer.render(quadScene, quadCam);
      }

      // 3. Direct full-resolution opaque skater body straight onto main WebGL canvas
      if (itemOpacity >= 0.995) {
        renderer.setRenderTarget(null);
        renderer.setViewport(0, 0, cssW, cssH);
        renderer.setScissorTest(false);
        screenCam.left = -item.x / scale;
        screenCam.right = (cssW - item.x) / scale;
        screenCam.top = item.y / scale;
        screenCam.bottom = (item.y - cssH) / scale;
        screenCam.position.set(lens.sin * lens.flat, lens.up, lens.cos * lens.flat).multiplyScalar(5);
        screenCam.lookAt(0, 0, 0);
        screenCam.updateProjectionMatrix();

        renderer.clearDepth();
        renderer.render(skaterScene, screenCam);
      }

      // 4. Report exact support blade & head marker for trails, spray, audio, and mass-start pin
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
      const cam = frame.cam;
      if (blade.y > cam.oy + 1) {
        const depth = (cam.focal * cam.hz) / (blade.y - cam.oy);
        const right = ((blade.x - cam.ox) * depth) / cam.focal;
        blade.ice = {
          x: cam.ex + cam.fx * depth + cam.rx * right,
          y: cam.ey + cam.fy * depth + cam.ry * right,
        };
      }
      blades.set(sk.id, blade);

      const head = pose.bones.head.origin.clone();
      head.x *= width;
      const hm = lens.project(head);
      headMarkers.set(sk.id, {
        x: item.x + hm.x * scale,
        y: item.y + (hm.y - M.marker.lift) * scale,
        scale,
      });
    }

    renderer.setRenderTarget(null);
    renderer.setViewport(0, 0, cssW, cssH);
    renderer.setScissorTest(false);
    renderer.toneMapping = prevToneMapping;
    renderer.autoClear = prevAutoClear;
    return { blades, headMarkers };
  };

  const dispose = () => {
    blades.clear();
    headMarkers.clear();
    rt.dispose();
    unitGeo.dispose();
    shadowTex.dispose();
    shadowMat.dispose();
    blitMat.dispose();
    mask.geometry.dispose();
    mask.material.dispose();
    model.dispose();
  };

  return { render, dispose };
}
