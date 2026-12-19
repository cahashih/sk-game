import meshUrl from '../studio/mesh/suit.bin?url';
import { RACE_MODEL } from '../config/raceModel';
import type { TrackedSkater } from './OvalRenderer';
import type { SceneCamera, Shot } from './sceneCamera';
import type { StridePose } from './skaterAnimation';
import type { BladeContact } from './SkaterPainter';

export interface ModelFrame {
  skaters: readonly TrackedSkater[];
  poses: ReadonlyMap<string, StridePose>;
  cam: SceneCamera;
  shot: Shot;
  pixelRatio: number;
  fieldSize: number;
  bootTier?: number;
  equipment?: import('../config/equipmentLook').EquipmentLook;
  fixedBlade?: boolean;
}
export interface ModelLayer {
  render(frame: ModelFrame): boolean;
  draw(ctx: CanvasRenderingContext2D, item: TrackedSkater): BladeContact | undefined;
  markPlayer(ctx: CanvasRenderingContext2D, id: string): void;
  dispose(): void;
}

async function assets() {
  const [module, data] = await Promise.all([
    import('./skaterAtlas'),
    fetch(meshUrl).then((response) => {
      if (!response.ok) throw new Error('Skater mesh unavailable');
      return response.arrayBuffer();
    }),
  ]);
  return { create: module.createAtlas, data };
}

// Only immutable source data is cached. Context, mesh pose and materials are session-owned.
let cached: Promise<Awaited<ReturnType<typeof assets>> | null> | undefined;
export function warmModels() {
  if (typeof WebGL2RenderingContext === 'undefined') return Promise.resolve(null);
  return (cached ??= assets().catch(() => {
    cached = undefined;
    return null;
  }));
}

/** One context shared by the race and its finish viewer. No second animation loop. */
export class RaceModels {
  private layer?: ModelLayer;
  private meshData?: ArrayBuffer;
  private createFn?: (data: ArrayBuffer) => ModelLayer | undefined;
  private generation = 0;

  async prepare(deferAtlas = false) {
    if (this.layer || (deferAtlas && this.meshData)) return;
    const generation = ++this.generation;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const source = await Promise.race([
        warmModels(),
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), RACE_MODEL.waitMs);
        }),
      ]);
      if (source && generation === this.generation) {
        this.meshData = source.data;
        this.createFn = source.create;
        if (!deferAtlas) this.layer = source.create(source.data);
      }
    } catch {
      // WebGL can be unavailable in embedded browsers. The canvas path is always ready.
    } finally {
      clearTimeout(timer);
    }
  }

  getMeshData(): ArrayBuffer | undefined {
    return this.meshData;
  }

  render(frame: ModelFrame) {
    try {
      if (!this.layer && this.createFn && this.meshData) {
        this.layer = this.createFn(this.meshData);
      }
      if (this.layer?.render(frame)) return this.layer;
    } catch {
      this.dispose();
    }
    return undefined;
  }

  dispose() {
    this.generation++;
    this.layer?.dispose();
    this.layer = undefined;
    this.meshData = undefined;
    this.createFn = undefined;
  }
}
