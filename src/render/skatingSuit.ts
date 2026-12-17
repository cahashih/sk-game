import type { Kit } from '../config/skatingKits';
import { ink, type Point, type Surface } from './skatingGear';

/** Tailored trunk seen from the right or from behind. Local x follows the spine. */
export function paintSuit(
  ctx: CanvasRenderingContext2D,
  s: Surface,
  hip: Point,
  chest: Point,
  kit: Kit,
  chase: boolean,
  build: number,
  fine: boolean
) {
  const dx = chest.x - hip.x,
    dy = chest.y - hip.y;
  const length = Math.hypot(dx, dy);
  const pelvis = (chase ? 0.178 : 0.135) * build;
  const shoulder = (chase ? 0.207 : 0.145) * build;
  const middle = pelvis * (chase ? 0.76 : 0.79);
  const p = (u: number, v: number) => ({ x: length * u, y: shoulder * v });
  ctx.save();
  ctx.translate(hip.x, hip.y);
  ctx.rotate(Math.atan2(dy, dx));
  ctx.beginPath();
  ctx.moveTo(-0.11, 0);
  ctx.bezierCurveTo(-0.11, -pelvis, 0.025, -pelvis * 1.14, length * 0.28, -middle * 1.14);
  ctx.bezierCurveTo(length * 0.51, -middle, length * 0.82, -shoulder * 1.29, length, -shoulder);
  ctx.bezierCurveTo(
    length + 0.132,
    -shoulder * 0.84,
    length + 0.108,
    shoulder * 0.83,
    length,
    shoulder
  );
  ctx.bezierCurveTo(length * 0.68, shoulder, length * 0.62, middle * 0.79, length * 0.36, middle);
  ctx.bezierCurveTo(length * 0.21, middle, -0.11, pelvis * 1.63, -0.11, 0);
  ctx.closePath();
  ctx.save();
  ctx.scale(length / 0.35, 1);
  ctx.fillStyle = s.shade(0.145, -shoulder * 0.85, shoulder * 2.15, kit.shine, kit.suit, kit.shade);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 0.005;
  ctx.stroke();
  ctx.clip();
  const seam = (a: Point, b: Point, c: Point, color: string, w: number) => {
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(b.x, b.y, c.x, c.y);
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.stroke();
  };
  // Stretch panels, shoulder yoke, piped seams and reflected ice light.
  s.fill([p(-0.36, -1), p(0.15, -0.91), p(0.38, -0.58), p(0.09, -0.54), p(-0.33, 0.75)], '#ffffff21');
  if (chase) {
    s.fill([p(0.65, -1), p(1.32, -1), p(1.32, 1), p(0.65, 1), p(0.46, 0)], kit.yoke);
    s.fill([p(0.77, -1), p(1.28, -1), p(1.28, 1), p(0.77, 1), p(0.62, 0)], kit.trim);
    s.fill([p(0.89, -1), p(1.37, -1), p(1.37, 1), p(0.89, 1), p(0.77, 0)], kit.shade);
    s.stroke(p(-0.22, 0), p(0.47, 0), 0.005, '#00000066');
    for (const sign of [-1, 1]) {
      seam(p(0.57, 0.91 * sign), p(0.31, 0.43 * sign), p(-0.24, 0.78 * sign), kit.shade, 0.028);
      seam(p(0.54, 0.87 * sign), p(0.28, 0.39 * sign), p(-0.24, 0.75 * sign), kit.shine, 0.007);
    }
    if (fine) {
      for (let i = 0; i < 2; i++) {
        const u = 0.36 - i * 0.073;
        s.fill(
          [
            p(u, -0.19),
            p(u + 0.055, 0),
            p(u, 0.19),
            p(u - 0.035, 0.19),
            p(u + 0.012, 0),
            p(u - 0.035, -0.19),
          ],
          kit.yoke
        );
      }
    }
  } else {
    s.fill(
      [p(-0.25, 0.84), p(0.28, 0.42), p(0.68, 0.21), p(1.15, 0.42), p(1.18, 1.36), p(-0.31, 1.13)],
      kit.shade
    );
    s.fill([p(0.32, 0.43), p(0.88, 0.09), p(1.15, 0.53), p(0.84, 0.36)], kit.trim);
    seam(p(-0.23, 0.87), p(0.43, 0.18), p(1.17, 0.29), kit.yoke, 0.01);
    s.fill([p(0.58, -1.2), p(1.25, -1.3), p(1.15, 0.21), p(0.78, -0.19)], kit.yoke);
    s.fill([p(0.52, -1.2), p(0.62, -1.2), p(0.86, -0.18), p(0.76, -0.22)], kit.trim);
    seam(p(0.06, -0.93), p(0.26, -0.64), p(0.63, -0.82), '#ffffff96', 0.009);
    if (fine) {
      for (const u of [0.22, 0.29, 0.34]) {
        seam(p(u, -0.16), p(u + 0.033, 0.15), p(u + 0.04, 0.3), '#33142a55', 0.01);
        seam(p(u + 0.019, -0.14), p(u + 0.054, 0.12), p(u + 0.06, 0.28), '#ffffff50', 0.006);
      }
      for (let i = 0; i < 2; i++)
        s.stroke(p(0.444 + 0.042 * i, -0.126), p(0.497 + 0.042 * i, -0.36), 0.012, kit.yoke);
    }
  }
  ctx.restore();
}
