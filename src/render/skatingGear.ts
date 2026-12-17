import { SKATING_POSE as P } from '../config/animation';
import type { Kit } from '../config/skatingKits';
import type { Joint, SkateLeg } from './skatingPose';

export interface Point {
  x: number;
  y: number;
}
export const ink = '#112239';
export const mixPoint = (a: Point, b: Point, t: number) => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

export function paintSurface(ctx: CanvasRenderingContext2D) {
  function stroke(a: Point, b: Point, width: number, color: string) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  function oval(p: Point, rx: number, ry: number, color: string | CanvasGradient, angle = 0) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, rx, ry, angle, 0, Math.PI * 2);
    ctx.fill();
  }
  function fill(points: Point[], color: string | CanvasGradient, outline = false) {
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    if (outline) {
      ctx.strokeStyle = ink;
      ctx.lineWidth = 0.004;
      ctx.stroke();
    }
  }
  function shade(x: number, y: number, r: number, light: string, body: string, dark: string) {
    const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, light);
    grad.addColorStop(0.52, body);
    grad.addColorStop(1, dark);
    return grad;
  }
  return { stroke, oval, fill, shade };
}
export type Surface = ReturnType<typeof paintSurface>;

export function paintGlove(s: Surface, elbow: Point, wrist: Point, kit: Kit, fine: boolean) {
  const d = Math.max(0.04, Math.hypot(wrist.x - elbow.x, wrist.y - elbow.y));
  const dx = (wrist.x - elbow.x) / d,
    dy = (wrist.y - elbow.y) / d;
  const h = (x: number, y: number) => ({ x: wrist.x + dx * x - dy * y, y: wrist.y + dy * x + dx * y });
  const angle = Math.atan2(dy, dx);
  s.stroke(h(-0.052, 0), h(-0.035, 0), 0.067, kit.shade);
  s.oval(h(0.013, 0), 0.074, 0.042, ink, angle);
  s.oval(
    h(0.013, 0),
    0.069,
    0.037,
    s.shade(wrist.x, wrist.y - 0.028, 0.09, '#fff', kit.boot, '#607792'),
    angle
  );
  if (!fine) return;
  s.stroke(h(-0.028, -0.031), h(-0.028, 0.031), 0.009, kit.trim);
  s.stroke(h(-0.006, -0.028), h(0.03, -0.046), 0.022, ink);
  s.stroke(h(-0.006, -0.028), h(0.03, -0.046), 0.014, kit.boot);
  for (const offset of [-0.016, 0, 0.016])
    s.stroke(h(0.037, offset), h(0.073, offset * 0.76), 0.004, '#415674bc');
}

// Toe hinge and edge roll are independent: the heel can lift while
// the full length of the steel runner is still touching the ice.
export function paintSkate(
  s: Surface,
  leg: SkateLeg,
  project: (v: Joint) => Point,
  kit: Kit,
  fine: boolean,
  chase: boolean
) {
  const { ankle, yaw, pitch, edge, clap } = leg;
  const cos = Math.cos(yaw),
    sin = Math.sin(yaw);
  const pivot = 0.125;
  const local = (u: number, z: number, boot = false) => {
    const a = boot ? clap : 0;
    const along = pivot + (u - pivot) * Math.cos(a) + (z - 0.056) * Math.sin(a);
    const lift = 0.056 + (z - 0.056) * Math.cos(a) - (u - pivot) * Math.sin(a);
    const forward = along * Math.cos(pitch) + (lift - P.ankle) * Math.sin(pitch);
    const up = P.ankle + (lift - P.ankle) * Math.cos(pitch) - along * Math.sin(pitch);
    const side = Math.sin(edge) * up;
    return project({
      x: ankle.x + forward * cos - side * sin,
      y: ankle.y + forward * sin + side * cos,
      z: ankle.z - P.ankle + up * Math.cos(edge),
    });
  };
  const heel = local(-P.blade * 0.43, 0),
    tip = local(P.blade * 0.57, 0);
  s.stroke(heel, tip, 0.021, ink);
  s.stroke(heel, tip, 0.009, '#a4cedf');
  s.stroke(mixPoint(heel, tip, 0.59), mixPoint(heel, tip, 0.83), 0.007, '#fff');
  for (const x of [-0.046, pivot]) {
    s.stroke(local(x, 0.008), local(x, 0.053), 0.023, '#293952');
    s.stroke(local(x, 0.018), local(x, 0.049), 0.008, '#a3b8c5');
  }
  const at = (x: number, z: number) => local(x, z, true);
  const a = at(-0.06, 0.062),
    b = at(0.167, 0.062),
    mid = at(0.012, 0.112);
  s.stroke(a, b, 0.025, ink);
  s.oval(local(pivot, 0.052), 0.016, 0.016, '#10233a');
  s.oval(local(pivot, 0.052), 0.008, 0.008, '#ebc073');
  const material = s.shade(mid.x, mid.y - 0.04, 0.134, 'white', kit.boot, '#314361');
  if (chase) {
    s.oval(mid, 0.064, 0.071, ink, edge);
    s.oval(mid, 0.059, 0.067, material, edge);
    s.stroke(at(-0.045, 0.066), at(-0.045, 0.13), 0.034, kit.shade);
    s.oval(at(-0.04, 0.136), 0.053, 0.014, kit.trim, edge);
  } else {
    s.fill(
      [
        a,
        at(-0.066, 0.118),
        at(-0.048, 0.17),
        at(0.026, 0.161),
        at(0.075, 0.118),
        at(0.16, 0.095),
        at(0.183, 0.074),
        b,
      ],
      material,
      true
    );
    s.fill([a, at(-0.065, 0.129), at(0.019, 0.084), at(0.117, 0.079), at(0.128, 0.061)], kit.shade);
    s.stroke(at(-0.044, 0.125), at(0.012, 0.097), 0.011, kit.trim);
    if (fine) {
      for (let i = 0; i < 4; i++)
        s.stroke(
          at(0.012 + i * 0.021, 0.14 - i * 0.01),
          at(0.032 + i * 0.021, 0.117 - i * 0.008),
          0.006,
          '#637888'
        );
      s.stroke(at(-0.054, 0.155), at(0.015, 0.15), 0.012, ink);
      s.stroke(at(0.098, 0.102), at(0.15, 0.089), 0.006, '#ffffffcd');
    }
  }
}
