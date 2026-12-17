import { laneEdges, TRACK_SCENE as T } from '../config/trackScene';
import { MIN_DEPTH_M, project, type SceneCamera, type TrackSample } from './sceneCamera';

// Local coordinates are across the track, along the track and above the ice.
type Point = [number, number, number];
type Surface = { depth: number; corners: Point[]; color: string };

export function finishSupports(laneWidth: number) {
  const { inner, outer } = laneEdges(laneWidth);
  return [inner - T.gateInset, outer + T.gateInset] as const;
}

/** Project actual solids through the race lens, including the underside of the beam. */
export function paintFinishGantry(
  ctx: CanvasRenderingContext2D,
  cam: SceneCamera,
  t: TrackSample,
  laneWidth: number,
  foreground?: { x: number; heightPx: number } | null
) {
  const [left, right] = finishSupports(laneWidth);
  const dx = cam.ex - t.x,
    dy = cam.ey - t.y;
  const eye = dx * t.ox + dy * t.oy;
  const along = dx * t.hx + dy * t.hy;
  const height = T.gateHeight,
    top = height + T.gateHeader;
  const depth = T.gateDepth / 2;
  const faces: Surface[] = [];
  function point([x, y, z]: Point) {
    return project(cam, t.x + x * t.ox + y * t.hx, t.y + x * t.oy + y * t.hy, z);
  }
  if (Math.max(point([left, 0, 0]).depth, point([right, 0, 0]).depth) < MIN_DEPTH_M - depth) return;

  function panel(color: string, ...corners: Point[]) {
    let sum = 0;
    for (const v of corners) sum += point(v).depth;
    faces.push({ depth: sum / corners.length, color, corners });
  }
  function box(
    a: number,
    b: number,
    d: number,
    lo: number,
    hi: number,
    color: string,
    side: string
  ) {
    const f = Math.sign(along) * d,
      x = eye < a ? a : b;
    if (Math.abs(along) > d) panel(color, [a, f, lo], [b, f, lo], [b, f, hi], [a, f, hi]);
    if (eye < a || eye > b) panel(side, [x, -d, lo], [x, d, lo], [x, d, hi], [x, -d, hi]);
    const z = cam.hz > hi ? hi : lo;
    if (cam.hz > hi || cam.hz < lo) {
      panel(z === hi ? '#b7dbed' : '#102942', [a, -d, z], [a, d, z], [b, d, z], [b, -d, z]);
    }
  }
  function paint() {
    for (const face of faces.sort((a, b) => b.depth - a.depth)) {
      // Clip in world space before dividing by depth when crossing the gate.
      const vertices = face.corners;
      ctx.beginPath();
      let a = vertices[vertices.length - 1];
      let pa = point(a);
      for (const b of vertices) {
        const pb = point(b);
        if (pa.depth >= MIN_DEPTH_M !== pb.depth >= MIN_DEPTH_M) {
          const k = (MIN_DEPTH_M - pa.depth) / (pb.depth - pa.depth);
          const p = point([
            a[0] + (b[0] - a[0]) * k,
            a[1] + (b[1] - a[1]) * k,
            a[2] + (b[2] - a[2]) * k,
          ]);
          ctx.lineTo(p.x, p.y);
        }
        if (pb.depth >= MIN_DEPTH_M) ctx.lineTo(pb.x, pb.y);
        a = b;
        pa = pb;
      }
      ctx.closePath();
      ctx.fillStyle = face.color;
      ctx.fill();
    }
    faces.length = 0;
  }
  const shadow = T.gateShadow;
  if (foreground === undefined) {
    panel(
      'rgba(34,75,118,.12)',
      [left, shadow, 0],
      [right, shadow, 0],
      [right, shadow + T.gateDepth, 0],
      [left, shadow + T.gateDepth, 0]
    );
    for (const x of [left, right]) {
      panel(
        'rgba(34,75,118,.14)',
        [x - depth, 0, 0],
        [x + depth, 0, 0],
        [x + depth, shadow, 0],
        [x - depth, shadow, 0]
      );
    }
    paint();
  }
  for (const x of [left, right]) {
    // The camera-side column passes in front of the racers. Do not mask a
    // close finish completely when the column crosses the athlete.
    const near = x === left ? eye < left : eye > right;
    if ((foreground !== undefined) !== near) continue;
    const post = T.gatePost / 2,
      foot = T.gateFoot / 2;
    box(x - foot, x + foot, foot, 0, T.gatePad, '#195398', '#143870');
    box(x - foot, x + foot, foot, T.gatePad - 0.13, T.gatePad - 0.09, '#e6f4ff', '#92bcde');
    box(x - post, x + post, depth, T.gatePad, height, '#e3eff4', '#7294ab');
    const face = eye < x ? x - post : x + post;
    for (const edge of [-1, 1]) {
      const y = edge * depth;
      panel(
        '#b5cddc',
        [face, y, T.gatePad],
        [face, y * 0.81, T.gatePad],
        [face, y * 0.81, height - 0.46],
        [face, y, height - 0.46]
      );
    }
    box(x - post, x + post, depth, height - 0.46, height, '#1c609d', '#1b4773');
    // Paired optical timing sensors face each other across the painted line.
    const innerFace = x === left ? x + foot : x - foot;
    box(innerFace - 0.038, innerFace + 0.038, 0.08, 0.42, 0.55, '#1a2e40', '#091829');
    box(innerFace - 0.04, innerFace + 0.04, 0.034, 0.46, 0.51, '#ff453d', '#ff6343');
  }
  if (foreground !== undefined) {
    ctx.save();
    if (foreground) {
      const post = point([eye < left ? left : right, 0, 0]);
      const gap = Math.abs(post.x - foreground.x) / Math.max(1, foreground.heightPx);
      const u = Math.min(1, Math.max(0, (gap - 0.19) / 0.51));
      ctx.globalAlpha *= 0.14 + 0.86 * u * u * (3 - 2 * u);
    }
    paint();
    ctx.restore();
    return;
  }
  paint();
  const a = left - T.gatePost / 2,
    b = right + T.gatePost / 2;
  box(a, b, depth, height, top, '#133a65', '#0b2548');
  paint();
  if (Math.abs(along) <= depth) return;
  const y = Math.sign(along) * depth;
  function stripe(x0: number, x1: number, z0: number, z1: number, color: string) {
    panel(color, [x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]);
  }
  stripe(a, b, height, height + 0.038, '#48dcff');
  stripe(a, b, top - 0.036, top, '#c7e9f8');
  const size = (T.gateHeader - 0.1) / 2;
  const cells = Math.floor((b - a) / size);
  const start = (a + b - cells * size) / 2;
  for (let i = 0; i < cells; i++) {
    const z = height + 0.05 + (i % 2) * size;
    stripe(start + i * size, start + (i + 1) * size, z, z + size, '#f1f8ff');
  }
  paint();
}
