import { HORIZON, VENUE_VIEWS } from '../config/raceArt';
import { BROADCAST as B } from '../config/animation';
import type { RacePanoramaId, StadiumConfig } from '../types/domain';
import { getArtImage } from './raceAssets';
import { type CameraRig } from './sceneCamera';

export function panoramaPath(id: RacePanoramaId): string {
  return `./race/pano_${id}.webp`;
}

export function defaultPanorama(stadium: StadiumConfig): RacePanoramaId {
  return stadium.indoor ? 'indoor' : 'outdoor';
}

export function isOutdoorsPanorama(id: RacePanoramaId): boolean {
  return id !== 'indoor' && id !== 'world_cup';
}

/** Roof / sky colour behind the panorama, shown if the image is shorter than the band. */
export const PANORAMA_SKY: Readonly<Record<RacePanoramaId, string>> = {
  indoor: '#1b2635',
  world_cup: '#0c1727',
  arctic_aurora: '#0a1930',
  alpine_day: '#8fd3fb',
  outdoor: '#1e2a55',
  winter_day: '#a6dcf8',
  snowstorm: '#93a8bd',
  sunset: '#3a2f66',
};

/** Infield and apron between the far boards and the racing ice. */
function resolveGroundColors(panorama: RacePanoramaId): { far: string; near: string } {
  if (panorama === 'snowstorm') return { far: '#f0f4f9', near: '#dde6ef' };
  if (panorama === 'sunset') return { far: '#fdf6f6', near: '#f1e4ec' };
  if (panorama === 'indoor' || panorama === 'world_cup') return { far: '#ffffff', near: '#e3f1fa' };
  return { far: '#dee8f1', near: '#f9fbfe' };
}

/* ---------------------------------------------------------------------------------------------
   Backdrop: panorama band + ground (linear gradients 1 and 2 of 3)
   ------------------------------------------------------------------------------------------ */
const PANO_WIDTH_PX = 1376;
/** Slice of the panorama image (in source pixels) mapped onto the band above the far boards. */
const PANO_BAND_SOURCE_PX = 560;

/** Periodic image coordinate shared by live playback and the finish replay. */
export function horizonShift(cam: CameraRig['cam'], tileW: number, width: number) {
  const { fx, fy, ex, ey } = cam;
  return (
    (Math.atan2(fx, fy) / Math.PI + 0.5) * tileW -
    width / 2 +
    ((ex * fy - ey * fx) * tileW) / HORIZON.depthM
  );
}

export function paintBackdrop(
  ctx: CanvasRenderingContext2D,
  rig: CameraRig,
  width: number,
  height: number,
  panorama: RacePanoramaId,
  /** Horizontal scroll of the panorama in screen pixels. */
  panoShiftPx: number,
  speed = 0,
  stadiumId?: string
): void {
  const baseY = Math.max(1, Math.min(height - 1, rig.farBoardsY));

  // Seamless grandstand, tiled across the frame, its bottom edge (the far boards)
  // resting on the ground line; it scrolls slower than the ice for parallax.
  const venue = VENUE_VIEWS[stadiumId ?? ''];
  const primary = venue && getArtImage(venue[0]);
  const opposite = venue && venue.length > 1 && getArtImage(venue[1]);
  const img = primary || opposite || getArtImage(panoramaPath(panorama));
  if (img) {
    ctx.fillStyle = PANORAMA_SKY[panorama];
    ctx.fillRect(0, 0, width, baseY);
    const scale = Math.max(0.2, Math.min(1.25, baseY / PANO_BAND_SOURCE_PX));
    const local = primary || opposite;
    const tileW = local
      ? Math.max(width, (baseY * img.naturalWidth) / img.naturalHeight)
      : PANO_WIDTH_PX * scale;
    const tileH = local
      ? Math.max(baseY, (tileW * img.naturalHeight) / img.naturalWidth)
      : (img.naturalHeight || 742) * scale;
    // The local horizon is anchored in world coordinates, not in elapsed time.
    // Two half-turns form one complete cylinder. Both edges wrap at ±π.
    const shift = local ? horizonShift(rig.cam, tileW, width) : panoShiftPx;
    const start = -(((shift % tileW) + tileW) % tileW);
    let index = Math.floor(shift / tileW);
    // Short exposure in the moving stands only. Leave the track, athletes and UI sharp.
    const blur = Math.max(0, (speed - B.blurThreshold) / (1 - B.blurThreshold));
    const offset = B.blurReachPx * blur;
    const paintTile = (x: number, image: HTMLImageElement) => {
      ctx.drawImage(image, x, baseY - tileH, tileW, tileH);
      if (blur <= 0) return;
      ctx.save();
      ctx.globalAlpha = B.blurAlpha * blur;
      ctx.drawImage(image, x - offset, baseY - tileH, tileW, tileH);
      ctx.drawImage(image, x + offset, baseY - tileH, tileW, tileH);
      ctx.restore();
    };
    for (let x = start; x < width; x += tileW, index += 1) {
      if (index % 2 === 0) paintTile(x, img);
      else if (opposite && primary) paintTile(x, opposite);
      else {
        // Every second tile is mirrored, so the seams match by construction.
        ctx.save();
        ctx.translate(x + tileW, 0);
        ctx.scale(-1, 1);
        paintTile(0, img);
        ctx.restore();
      }
    }
    // Feather the two independent straightaway views. No full-size temporary
    // canvas, per-frame gradients or alpha jumps when a seam crosses the lens.
    if (primary && opposite) {
      const blend = tileW * HORIZON.seamRatio;
      const count = HORIZON.seamSlices;
      const span = blend / count;
      ctx.save();
      const firstIndex = Math.floor(shift / tileW);
      for (let edge = start, i = firstIndex; edge < width + blend; edge += tileW, i++) {
        if (edge < -blend) continue;
        for (let k = 0; k < count; k++) {
          const side = (k + 0.5) / count;
          ctx.globalAlpha = 0.5 * (1 - side);
          const left = i % 2 === 0 ? opposite : primary;
          const right = i % 2 === 0 ? primary : opposite;
          ctx.drawImage(
            left,
            left.naturalWidth * (1 - (HORIZON.seamRatio * (k + 1)) / count),
            0,
            (left.naturalWidth * HORIZON.seamRatio) / count,
            left.naturalHeight,
            edge + k * span,
            baseY - tileH,
            span + 0.25,
            tileH
          );
          ctx.drawImage(
            right,
            (right.naturalWidth * HORIZON.seamRatio * k) / count,
            0,
            (right.naturalWidth * HORIZON.seamRatio) / count,
            right.naturalHeight,
            edge - (k + 1) * span,
            baseY - tileH,
            span + 0.25,
            tileH
          );
        }
      }
      ctx.restore();
    }
  } else {
    paintProceduralStands(ctx, width, baseY, panorama);
  }

  // (1 of 3) Atmosphere tint over the stands, for HUD readability.
  const tint = ctx.createLinearGradient(0, 0, 0, baseY);
  tint.addColorStop(0, 'rgba(4, 10, 26, 0.34)');
  tint.addColorStop(0.7, 'rgba(4, 10, 26, 0.08)');
  tint.addColorStop(1, 'rgba(4, 10, 26, 0)');
  ctx.fillStyle = tint;
  ctx.fillRect(0, 0, width, baseY);

  // (2 of 3) Everything below the far boards: infield and apron down to the near ice.
  const ground = resolveGroundColors(panorama);
  const groundGrad = ctx.createLinearGradient(0, baseY, 0, Math.max(baseY + 1, height * 0.82));
  groundGrad.addColorStop(0, ground.far);
  groundGrad.addColorStop(1, ground.near);
  ctx.fillStyle = groundGrad;
  ctx.fillRect(0, baseY, width, height - baseY);
}

/** Fallback grandstand for environments without image support (tests, first frames). */
function paintProceduralStands(
  ctx: CanvasRenderingContext2D,
  width: number,
  baseY: number,
  panorama: RacePanoramaId
): void {
  ctx.fillStyle = PANORAMA_SKY[panorama];
  ctx.fillRect(0, 0, width, baseY);
  const standTop = baseY * 0.36;
  const boardsH = Math.max(3, baseY * 0.07);
  ctx.fillStyle = panorama === 'indoor' || panorama === 'world_cup' ? '#1a2a47' : '#2a3c58';
  ctx.fillRect(0, standTop, width, baseY - standTop - boardsH);

  const cols = Math.max(24, Math.floor(width / 26));
  const rows = 3;
  for (let r = 0; r < rows; r += 1) {
    const y = standTop + 6 + (r * (baseY - standTop - boardsH - 10)) / Math.max(1, rows - 1);
    for (let c = 0; c < cols; c += 1) {
      const x = (c + 0.5) * (width / cols) + (r % 2) * 8;
      ctx.fillStyle = (c + r) % 3 === 0 ? 'rgba(125, 211, 252, 0.5)' : 'rgba(148, 163, 184, 0.32)';
      ctx.beginPath();
      ctx.arc(x, y, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.fillStyle = '#f4f9fe';
  ctx.fillRect(0, baseY - boardsH, width, boardsH);
  ctx.fillStyle = 'rgba(37, 99, 235, 0.5)';
  ctx.fillRect(0, baseY - boardsH * 0.55, width, boardsH * 0.3);
}
