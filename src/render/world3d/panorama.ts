import {
  BufferGeometry,
  ClampToEdgeWrapping,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
} from 'three';
import { WORLD3D } from '../../config/world3d';
import type { TrackGeometry } from '../../types/domain';
import { buildProfileSegment } from './trackMeshes';

function drawWrappedVerticalSlice(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  sx: number,
  sw: number,
  dx: number,
  dw: number,
  h: number,
  totalW: number
): void {
  const safeSx = Math.max(0, Math.min(img.naturalWidth - 1, sx));
  const safeSw = Math.max(1, Math.min(img.naturalWidth - safeSx, sw));
  const wrappedX = ((dx % totalW) + totalW) % totalW;
  if (wrappedX + dw <= totalW) {
    ctx.drawImage(img, safeSx, 0, safeSw, img.naturalHeight, wrappedX, 0, dw, h);
  } else {
    const first = totalW - wrappedX;
    const second = dw - first;
    ctx.drawImage(img, safeSx, 0, safeSw * (first / dw), img.naturalHeight, wrappedX, 0, first, h);
    ctx.drawImage(
      img,
      safeSx + safeSw * (first / dw),
      0,
      safeSw * (second / dw),
      img.naturalHeight,
      0,
      0,
      second,
      h
    );
  }
}

function blendSeam(
  ctx: CanvasRenderingContext2D,
  imgLeft: HTMLImageElement,
  imgRight: HTMLImageElement,
  seamX: number,
  halfBlend: number,
  h: number,
  totalW: number
): void {
  const slices = 24;
  const span = (halfBlend * 2) / slices;
  const leftW = imgLeft.naturalWidth || 1440;
  const rightW = imgRight.naturalWidth || 1440;

  ctx.save();
  for (let k = 0; k < slices; k += 1) {
    const t = (k + 0.5) / slices;
    const dx = seamX - halfBlend + k * span;
    if (t < 0.5) {
      const mirrorRatio = Math.min(1, Math.max(0, (0.5 - t) * 2));
      const sx = mirrorRatio * Math.min(halfBlend, rightW - 2);
      ctx.globalAlpha = t;
      drawWrappedVerticalSlice(ctx, imgRight, sx, 2, dx, span + 0.6, h, totalW);
    } else {
      const mirrorRatio = Math.min(1, Math.max(0, (t - 0.5) * 2));
      const sx = Math.max(0, leftW - 2 - mirrorRatio * Math.min(halfBlend, leftW - 2));
      ctx.globalAlpha = 1 - t;
      drawWrappedVerticalSlice(ctx, imgLeft, sx, 2, dx, span + 0.6, h, totalW);
    }
  }
  ctx.restore();
}

/**
 * Combines 2 venue photos side by side with feathered seam cross-fades,
 * or 1 venue photo followed by its mirrored copy for seamless tiling.
 */
function buildCombinedPanoramaTexture(images: readonly HTMLImageElement[]): Texture {
  const img0 = images[0];
  const w0 = img0.naturalWidth || 1440;
  const h0 = img0.naturalHeight || 480;
  const canvas = document.createElement('canvas');

  if (images.length >= 2) {
    const img1 = images[1];
    const w1 = img1.naturalWidth || 1440;
    const h = Math.max(h0, img1.naturalHeight || 480);
    const totalW = w0 + w1;
    canvas.width = totalW;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img0, 0, 0, w0, h);
    ctx.drawImage(img1, w0, 0, w1, h);

    const halfBlend = Math.max(12, Math.round(totalW * WORLD3D.panorama.seamBlendRatio * 0.5));
    blendSeam(ctx, img0, img1, w0, halfBlend, h, totalW);
    blendSeam(ctx, img1, img0, totalW, halfBlend, h, totalW);
  } else {
    const totalW = w0 * 2;
    canvas.width = totalW;
    canvas.height = h0;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img0, 0, 0, w0, h0);
    ctx.save();
    ctx.translate(totalW, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(img0, 0, 0, w0, h0);
    ctx.restore();
  }

  const tex = new Texture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = RepeatWrapping;
  tex.wrapT = ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a closed inward-facing z-up cylindrical backdrop around `(cx, cy)`.
 * `phi = atan2(x - cx, y - cy)` anchors `u = 0` at `phi = -pi/2` (`west` centered on `+y`)
 * matching the horizontal orientation of `horizonShift()`.
 */
function buildCylinderGeometry(
  cx: number,
  cy: number,
  radiusM: number,
  baseZ: number,
  heightM: number,
  segments: number,
  vStart: number,
  uSpan: number
): BufferGeometry {
  const segs = Math.max(8, segments);
  const positions = new Float32Array((segs + 1) * 2 * 3);
  const uvs = new Float32Array((segs + 1) * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i <= segs; i += 1) {
    const frac = i / segs;
    const phi = -Math.PI * 0.5 + frac * Math.PI * 2;
    const x = cx + radiusM * Math.sin(phi);
    const y = cy + radiusM * Math.cos(phi);
    const u = frac * uSpan;

    const v0 = i * 2;
    positions[v0 * 3 + 0] = x;
    positions[v0 * 3 + 1] = y;
    positions[v0 * 3 + 2] = baseZ;

    positions[(v0 + 1) * 3 + 0] = x;
    positions[(v0 + 1) * 3 + 1] = y;
    positions[(v0 + 1) * 3 + 2] = baseZ + heightM;

    uvs[v0 * 2 + 0] = u;
    uvs[v0 * 2 + 1] = vStart;
    uvs[(v0 + 1) * 2 + 0] = u;
    uvs[(v0 + 1) * 2 + 1] = 1;

    if (i < segs) {
      const a = v0;
      const b = v0 + 1;
      const c = v0 + 2;
      const d = v0 + 3;
      indices.push(a, c, b, c, d, b);
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

export interface BuiltPanorama {
  mesh: Mesh | null;
  dispose: () => void;
}

export function resolveCropBottom(stadiumId: string): number {
  return WORLD3D.panorama.cropBottomByStadium[stadiumId] ?? WORLD3D.panorama.cropBottom;
}

/** Builds the circular far horizon cylinder for outdoor stadiums. */
export function buildPanoramaCylinder(
  cx: number,
  cy: number,
  radiusM: number,
  stadiumId: string,
  images: readonly HTMLImageElement[]
): BuiltPanorama {
  if (images.length === 0) return { mesh: null, dispose: () => {} };

  const { baseZ, heightM, segments, singleRepeats } = WORLD3D.panorama;
  const cropBottom = resolveCropBottom(stadiumId);
  const tex = buildCombinedPanoramaTexture(images);
  const uSpan = images.length >= 2 ? 1 : Math.max(1, singleRepeats / 2);
  const mat = new MeshBasicMaterial({ map: tex, fog: false });
  const geo = buildCylinderGeometry(cx, cy, radiusM, baseZ, heightM, segments, cropBottom, uSpan);
  const mesh = new Mesh(geo, mat);

  return {
    mesh,
    dispose: () => {
      tex.dispose();
      mat.dispose();
      geo.dispose();
    },
  };
}

/** Builds the oval-hugging arena grandstand wall for indoor halls. */
export function buildIndoorArenaWall(
  geom: TrackGeometry,
  wallLatM: number,
  stadiumId: string,
  images: readonly HTMLImageElement[]
): BuiltPanorama {
  if (images.length === 0) return { mesh: null, dispose: () => {} };

  const cropBottom = resolveCropBottom(stadiumId);
  const { heightM, tileM } = WORLD3D.indoor.wall;
  const tex = buildCombinedPanoramaTexture(images);
  const mat = new MeshBasicMaterial({ map: tex, fog: false });
  const wall = buildProfileSegment(
    geom,
    0,
    geom.lapLengthM,
    [
      { latOffset: wallLatM, z: -0.2, v: cropBottom },
      { latOffset: wallLatM, z: heightM, v: 1 },
    ],
    tileM * 2,
    1.5
  );
  const mesh = new Mesh(wall.geometry, mat);

  return {
    mesh,
    dispose: () => {
      tex.dispose();
      mat.dispose();
      wall.geometry.dispose();
    },
  };
}
