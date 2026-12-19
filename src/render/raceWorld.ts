import { VENUE_VIEWS } from '../config/raceArt';
import { WORLD3D } from '../config/world3d';
import type { RacePanoramaId, RaceSimulationState, StadiumConfig } from '../types/domain';
import { panoramaPath } from './backdrop';
import { getArtImage } from './raceAssets';
import type { ModelFrame } from './raceModels';
import type { SceneCamera, Shot } from './sceneCamera';
import { isWorldQualityDisabled, WorldQualityController } from './world3d/quality';
import type { RaceWorldLayer } from './world3d/RaceWorldScene';
import type { UnifiedSkaterResult } from './world3d/skaterPass';

export interface RaceWorldFrame {
  canvas: HTMLCanvasElement;
  direct: boolean;
  skaters?: UnifiedSkaterResult;
}

type WorldOverride = 'force_on' | 'force_off' | 'auto';

function readWorldOverride(): WorldOverride {
  if (typeof window === 'undefined') return 'auto';
  const readParam = (str: string): string | null => {
    const clean = str.startsWith('?') ? str.slice(1) : str;
    return clean ? new URLSearchParams(clean).get('world3d') : null;
  };
  let raw = readParam(window.location?.search ?? '');
  if (raw === null) {
    const hash = window.location?.hash ?? '';
    const qIdx = hash.indexOf('?');
    if (qIdx >= 0) raw = readParam(hash.slice(qIdx + 1));
  }
  if (raw === '1') return 'force_on';
  if (raw === '0') return 'force_off';
  return 'auto';
}

let cachedModule: Promise<typeof import('./world3d/RaceWorldScene') | null> | undefined;

export function warmWorld(override: WorldOverride = readWorldOverride()) {
  if (
    typeof WebGL2RenderingContext === 'undefined' ||
    !WORLD3D.enabled ||
    override === 'force_off' ||
    (override !== 'force_on' && isWorldQualityDisabled())
  ) {
    return Promise.resolve(null);
  }
  return (cachedModule ??= import('./world3d/RaceWorldScene').catch(() => {
    cachedModule = undefined;
    return null;
  }));
}

function collectVenueImages(stadiumId: string, panorama: RacePanoramaId): HTMLImageElement[] {
  const sources = VENUE_VIEWS[stadiumId] ?? [panoramaPath(panorama)];
  const loaded = sources
    .map((src) => getArtImage(src))
    .filter((img): img is HTMLImageElement => Boolean(img));
  if (loaded.length > 0) return loaded;
  const fallback = getArtImage(panoramaPath(panorama));
  return fallback ? [fallback] : [];
}

/** Lazy WebGL 3D world layer with automatic quality step-down and 2D fallback. */
export class RaceWorld {
  private layer?: RaceWorldLayer;
  private canvas: HTMLCanvasElement | null = null;
  private directCanvas = false;
  private pendingSuitData: ArrayBuffer | null = null;
  private readonly quality = new WorldQualityController(true);
  private readonly override: WorldOverride = readWorldOverride();
  private generation = 0;

  private isEnabled(): boolean {
    if (!WORLD3D.enabled || this.override === 'force_off') return false;
    if (this.override === 'force_on') return true;
    return !this.quality.isDisabled();
  }

  setSkaterMesh(data: ArrayBuffer | undefined): void {
    if (!data) return;
    this.pendingSuitData = data;
    this.layer?.setSkaterMesh(data);
  }

  isDirectCanvas(): boolean {
    return this.directCanvas && Boolean(this.layer && this.canvas && !this.contextLost && this.isEnabled());
  }

  async prepare(
    state: RaceSimulationState,
    stadium: StadiumConfig,
    panorama: RacePanoramaId,
    targetCanvas?: HTMLCanvasElement | null
  ): Promise<void> {
    if (this.layer || !this.isEnabled() || typeof document === 'undefined') {
      if (targetCanvas) targetCanvas.style.visibility = 'hidden';
      return;
    }
    const generation = ++this.generation;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const mod = await Promise.race([
        warmWorld(this.override),
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), WORLD3D.waitMs);
        }),
      ]);
      if (!mod || generation !== this.generation || !this.isEnabled()) {
        if (targetCanvas) targetCanvas.style.visibility = 'hidden';
        return;
      }

      const canvas = targetCanvas ?? document.createElement('canvas');
      const tier =
        this.override === 'force_on' ? WORLD3D.quality.tiers[0] : this.quality.getTier();
      const layer = mod.createRaceWorld(canvas, tier);
      if (!layer) {
        if (targetCanvas) targetCanvas.style.visibility = 'hidden';
        return;
      }
      this.canvas = canvas;
      this.directCanvas = Boolean(targetCanvas);
      if (this.directCanvas) canvas.style.visibility = 'visible';
      this.layer = layer;
      if (this.pendingSuitData) layer.setSkaterMesh(this.pendingSuitData);
      layer.build(state, stadium, panorama, collectVenueImages(stadium.id, panorama));
    } catch {
      if (targetCanvas) targetCanvas.style.visibility = 'hidden';
      this.dispose();
    } finally {
      clearTimeout(timer);
    }
  }

  get contextLost(): boolean {
    return this.layer?.contextLost ?? false;
  }

  render(
    cam: SceneCamera,
    cssW: number,
    cssH: number,
    state: RaceSimulationState,
    stadium: StadiumConfig,
    panorama: RacePanoramaId,
    shot: Shot,
    skaterRender?: { frame: ModelFrame; opacities: ReadonlyMap<string, number> }
  ): RaceWorldFrame | undefined {
    if (!this.isEnabled() || !this.layer || !this.canvas || this.contextLost) {
      return undefined;
    }
    try {
      this.layer.build(state, stadium, panorama, collectVenueImages(stadium.id, panorama));
      const res = this.layer.render(cam, cssW, cssH, state, shot, skaterRender);
      if (!res.ok) {
        if (!this.contextLost) this.dispose();
        return undefined;
      }
      return { canvas: this.canvas, direct: this.directCanvas, skaters: res.skaters };
    } catch {
      this.dispose();
      return undefined;
    }
  }

  noteFrame(dtSec: number): void {
    if (this.override !== 'auto' || this.contextLost) return;
    const res = this.quality.noteFrame(dtSec);
    if (res.disabled) {
      this.dispose();
    } else if (res.tierChanged && this.layer) {
      this.layer.setTier(this.quality.getTier());
    }
  }

  dispose(): void {
    this.generation += 1;
    if (this.directCanvas && this.canvas) {
      this.canvas.style.visibility = 'hidden';
    }
    this.layer?.dispose();
    this.layer = undefined;
    this.canvas = null;
    this.directCanvas = false;
  }
}
