import {
  CanvasTexture,
  Color,
  HemisphereLight,
  MirroredRepeatWrapping,
  PMREMGenerator,
  RepeatWrapping,
  SRGBColorSpace,
  Scene,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { WORLD3D } from '../../config/world3d';

function pseudoNoise(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Generates crisp skate-scored ice diffuse + roughness maps in a single pass.
 * Longitudinal scratches along U reinforce forward speed without moire shimmering.
 */
export function createIceTextures(): { colorMap: Texture; roughnessMap: Texture } {
  const w = 512;
  const h = 256;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;
  const cCtx = colorCanvas.getContext('2d')!;
  cCtx.fillStyle = '#f5fbff';
  cCtx.fillRect(0, 0, w, h);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = w;
  roughCanvas.height = h;
  const rCtx = roughCanvas.getContext('2d')!;
  rCtx.fillStyle = 'rgb(26, 26, 26)';
  rCtx.fillRect(0, 0, w, h);

  // Subtle frost bands + crisp skate blade etchings
  for (let i = 0; i < 420; i += 1) {
    const x = pseudoNoise(i * 3.17) * w;
    const y = pseudoNoise(i * 7.91) * h;
    const len = 28 + pseudoNoise(i * 11.4) * 140;
    const bright = i % 3 !== 0;

    cCtx.strokeStyle = bright ? 'rgba(255, 255, 255, 0.18)' : 'rgba(130, 178, 214, 0.14)';
    cCtx.lineWidth = 0.7 + pseudoNoise(i * 5.2) * 1.1;
    cCtx.beginPath();
    cCtx.moveTo(x, y);
    cCtx.lineTo(x + len, y + (pseudoNoise(i * 2.3) - 0.5) * 4);
    cCtx.stroke();
    if (x + len > w) {
      cCtx.beginPath();
      cCtx.moveTo(x - w, y);
      cCtx.lineTo(x + len - w, y + (pseudoNoise(i * 2.3) - 0.5) * 4);
      cCtx.stroke();
    }

    rCtx.strokeStyle = bright ? 'rgba(145, 145, 145, 0.38)' : 'rgba(75, 75, 75, 0.25)';
    rCtx.lineWidth = 1.2;
    rCtx.beginPath();
    rCtx.moveTo(x, y);
    rCtx.lineTo(x + len, y);
    rCtx.stroke();
  }

  for (let i = 0; i < 240; i += 1) {
    const x = pseudoNoise(i * 13.7 + 9) * w;
    const y = pseudoNoise(i * 17.3 + 2) * h;
    cCtx.fillStyle = 'rgba(255, 255, 255, 0.18)';
    cCtx.fillRect(x, y, 2, 1.5);
  }

  const colorMap = new CanvasTexture(colorCanvas);
  colorMap.colorSpace = SRGBColorSpace;
  colorMap.wrapS = RepeatWrapping;
  colorMap.wrapT = RepeatWrapping;
  colorMap.anisotropy = 4;

  const roughnessMap = new CanvasTexture(roughCanvas);
  roughnessMap.wrapS = RepeatWrapping;
  roughnessMap.wrapT = RepeatWrapping;
  roughnessMap.anisotropy = 4;

  return { colorMap, roughnessMap };
}

/** Crisp snowfield micro-texture for outdoor infield and apron. */
export function createSnowTexture(): Texture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#c9d5e0';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 600; i += 1) {
    const x = pseudoNoise(i * 4.1) * size;
    const y = pseudoNoise(i * 6.7) * size;
    const r = 1 + pseudoNoise(i * 9.3) * 4;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(178, 194, 209, 0.34)' : 'rgba(138, 158, 178, 0.22)';
    ctx.beginPath();
    ctx.ellipse(x, y, r * 2.2, r * 0.7, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.repeat.set(6, 6);
  return tex;
}

/** Royal-blue padded cushion mat texture matching outdoor rink safety barriers (Vologda style). */
export function createMatTexture(): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, WORLD3D.outdoor.mats.capColor);
  grad.addColorStop(0.18, WORLD3D.outdoor.mats.color);
  grad.addColorStop(0.86, WORLD3D.outdoor.mats.seamColor);
  grad.addColorStop(1, '#102d73');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 128);

  // Subtle stitched cushion panel seam
  ctx.fillStyle = 'rgba(7, 20, 61, 0.55)';
  ctx.fillRect(0, 0, 6, 128);
  ctx.fillRect(250, 0, 6, 128);
  ctx.fillStyle = 'rgba(147, 197, 253, 0.25)';
  ctx.fillRect(8, 2, 240, 5);

  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  return tex;
}

/** Generic ISU-style indoor dasher boards (no third-party brand logos). */
export function createBoardAdTexture(): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = WORLD3D.indoor.boards.baseColor;
  ctx.fillRect(0, 0, 512, 128);

  // Cap rail
  ctx.fillStyle = WORLD3D.indoor.boards.railColor;
  ctx.fillRect(0, 0, 512, 12);

  // Blue wave accent stripe
  const stripe = ctx.createLinearGradient(0, 32, 512, 88);
  stripe.addColorStop(0, '#1e40af');
  stripe.addColorStop(0.5, '#0284c7');
  stripe.addColorStop(1, '#1d4ed8');
  ctx.fillStyle = stripe;
  ctx.fillRect(0, 30, 512, 52);

  // Graphic diagonal chevrons + generic event lettering
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.beginPath();
  ctx.moveTo(0, 82);
  ctx.lineTo(110, 30);
  ctx.lineTo(165, 30);
  ctx.lineTo(55, 82);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 22px Montserrat, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SPEED SKATING PRO', 280, 57);

  // Kick plate along bottom ice contact
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(0, 114, 512, 14);

  // Panel joint
  ctx.fillStyle = 'rgba(100, 116, 139, 0.45)';
  ctx.fillRect(0, 0, 3, 128);

  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = MirroredRepeatWrapping;
  tex.wrapT = RepeatWrapping;
  return tex;
}

/** Lightweight procedural environment reflection map for subtle ice sheen. */
export function createIceEnvTexture(
  renderer: WebGLRenderer,
  indoor: boolean,
  skyHex: string
): Texture {
  const pmrem = new PMREMGenerator(renderer);
  const envScene = new Scene();
  const topColor = indoor ? '#dceeff' : skyHex;
  const bottomColor = indoor ? '#5c7596' : '#e6f0f8';
  envScene.background = new Color(topColor);
  const hemi = new HemisphereLight(topColor, bottomColor, indoor ? 2.1 : 2.3);
  hemi.position.set(0, 0, 1);
  envScene.add(hemi);
  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  return rt.texture;
}
