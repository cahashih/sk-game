import { BROADCAST as B } from '../config/animation';
import { projectOvalPosition } from '../engine/trackGeometry';
import type { RaceSkaterState, TrackGeometry } from '../types/domain';
import { project, type SceneCamera } from './sceneCamera';
import type { BladeContact } from './SkaterPainter';

interface Cut {
  x: number;
  y: number;
  side: number;
  time: number;
  drive: number;
}

/** Store metres, not screen coordinates. The marks stay on the rink through lens changes. */
export class IceTrails {
  private readonly lines = new Map<string, Cut[]>();
  reset() {
    this.lines.clear();
  }
  add(time: number, g: TrackGeometry, racer: RaceSkaterState, blade: BladeContact) {
    if (racer.isGhost || racer.speedMs < 1) return;
    let line = this.lines.get(racer.id);
    if (!line) {
      line = [];
      this.lines.set(racer.id, line);
    }
    const prev = line.at(-1);
    if (prev && time - prev.time < B.trailPeriodSec && prev.side === blade.side) return;
    const { x, y } =
      blade.ice ??
      projectOvalPosition(g, racer.sAlongOval + blade.forward, racer.lateralOffsetM + blade.lateral);
    line.push({ x, y, side: blade.side, time, drive: blade.drive });
  }
  paint(ctx: CanvasRenderingContext2D, cam: SceneCamera, time: number, width: number, height: number) {
    // Batch trail segments into 3 opacity buckets so Canvas2D issues <= 6 strokes/frame instead of 200+.
    const buckets: [number, number, number, number][][] = [[], [], []];
    const maxGapSq = B.maxTrailGapM * B.maxTrailGapM;
    let maxWidth = 1.2;

    for (const line of this.lines.values()) {
      while (line.length && time - line[0].time > B.trailLifeSec) line.shift();
      if (line.length < 2) continue;
      let a = project(cam, line[0].x, line[0].y);
      for (let i = 1; i < line.length; i++) {
        const prev = line[i - 1],
          cur = line[i];
        const b = project(cam, cur.x, cur.y);
        if (
          cur.side === prev.side &&
          b.depth > 1 &&
          a.depth > 1 &&
          b.y < height + 40 &&
          b.x > -80 &&
          b.x < width + 80 &&
          (cur.x - prev.x) ** 2 + (cur.y - prev.y) ** 2 < maxGapSq
        ) {
          const alpha = (1 - (time - cur.time) / B.trailLifeSec) * (0.29 + 0.27 * cur.drive);
          const idx = alpha > 0.34 ? 2 : alpha > 0.16 ? 1 : 0;
          buckets[idx].push([a.x, a.y, b.x, b.y]);
          const lw = Math.min(3, Math.max(0.75, b.pxPerM * 0.014));
          if (lw > maxWidth) maxWidth = lw;
        }
        a = b;
      }
    }

    if (!buckets[0].length && !buckets[1].length && !buckets[2].length) return;
    const bucketAlphas = [0.1, 0.24, 0.42];
    ctx.save();
    ctx.lineCap = 'round';
    for (let bIdx = 0; bIdx < 3; bIdx++) {
      const segs = buckets[bIdx];
      if (!segs.length) continue;
      ctx.globalAlpha = bucketAlphas[bIdx];
      ctx.strokeStyle = '#5195bb';
      ctx.lineWidth = maxWidth;
      ctx.beginPath();
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        ctx.moveTo(s[0], s[1]);
        ctx.lineTo(s[2], s[3]);
      }
      ctx.stroke();

      ctx.strokeStyle = '#fff';
      ctx.lineWidth = maxWidth * 0.78;
      ctx.beginPath();
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        ctx.moveTo(s[0], s[1] + 1.4);
        ctx.lineTo(s[2], s[3] + 1.4);
      }
      ctx.stroke();
    }
    ctx.restore();
  }
}

// Short optical dissolve for actual cuts only. Never allocate surfaces in the frame loop.
export class LensTransition {
  private previous?: HTMLCanvasElement;
  private age = B.changeSec as number;
  reset() {
    this.age = B.changeSec;
    this.previous = undefined;
  }
  capture(ctx: CanvasRenderingContext2D) {
    if (typeof document === 'undefined' || !ctx.canvas?.width) return;
    const hold = (this.previous ??= document.createElement('canvas'));
    hold.width = Math.min(1280, ctx.canvas.width);
    hold.height = Math.round((hold.width * ctx.canvas.height) / ctx.canvas.width);
    hold.getContext('2d')?.drawImage(ctx.canvas, 0, 0, hold.width, hold.height);
    this.age = 0;
  }
  paint(ctx: CanvasRenderingContext2D, dt: number, width: number, height: number) {
    if (!this.previous || this.age >= B.changeSec) return;
    this.age += dt;
    const mix = Math.min(1, this.age / B.changeSec);
    ctx.save();
    ctx.globalAlpha = 1 - mix * mix * (3 - 2 * mix);
    ctx.drawImage(this.previous, 0, 0, width, height);
    ctx.restore();
  }
}
