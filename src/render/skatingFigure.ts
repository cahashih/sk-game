import { SKATING_POSE as P } from '../config/animation';
import type { Kit } from '../config/skatingKits';
import { KITS } from '../config/skatingKits';
import type { SkaterSkinId } from '../types/domain';
import type { StridePose } from './skaterAnimation';
import { skatingPose, type Joint, type SkateArm, type SkateLeg } from './skatingPose';

interface Point {
  x: number;
  y: number;
}
const ink = '#192438';
const lerp = (a: Point, b: Point, t: number) => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

/** Render connected, tapered limbs in the athlete's own camera frame.
 * The helmet/visor is a rigid crop from the matching team sheet. */
export function drawSkatingFigure(
  ctx: CanvasRenderingContext2D,
  sheet: HTMLImageElement | null,
  skin: SkaterSkinId | Kit,
  chase: boolean,
  height: number,
  m: StridePose,
  distance: number,
  remaining: number
) {
  const kit = typeof skin === 'string' ? KITS[skin] : skin,
    pose = skatingPose(m, distance, remaining);
  const scale = height / (chase ? P.chaseScale : P.readyScale);
  const azimuth = chase ? 0 : 1.98 + 0.33 * m.turn;
  const fx = Math.sin(azimuth),
    fy = Math.cos(azimuth);
  const project = ({ x, y, z }: Joint): Point => ({
    x: x * fx + y * fy,
    y: -(chase ? 0.86 : 0.97) * z + (chase ? 0.46 : 0.21) * (y * fx - x * fy),
  });
  ctx.save();
  ctx.scale(scale, scale);
  ctx.lineCap = ctx.lineJoin = 'round';
  function stroke(a: Point, b: Point, width: number, color: string) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  function oval(p: Point, rx: number, ry: number, color: string, angle = 0) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, rx, ry, angle, 0, Math.PI * 2);
    ctx.fill();
  }
  // A rounded silhouette from two joint radii, with the highlight following the muscle.
  function segment(
    a: Point,
    b: Point,
    r: number,
    s: number,
    color: string,
    highlight: string,
    shadow: string,
    joint = false
  ) {
    const dx = b.x - a.x,
      dy = b.y - a.y,
      len = Math.hypot(dx, dy);
    ctx.save();
    ctx.translate(a.x, a.y);
    ctx.rotate(Math.atan2(dy, dx));
    // Move the highlight continuously through vertical, even at full extension.
    const light = (-0.82 * dx) / Math.max(0.06, len);
    ctx.beginPath();
    ctx.arc(0, 0, r, Math.PI / 2, 1.5 * Math.PI);
    ctx.bezierCurveTo(len * 0.32, -r * 1.22, len * 0.76, -s * 0.93, len, -s);
    ctx.arc(len, 0, s, -Math.PI / 2, Math.PI / 2);
    ctx.bezierCurveTo(len * 0.68, s * 0.88, len * 0.4, r * 1.05, 0, r);
    ctx.closePath();
    const radius = Math.max(r, s);
    ctx.save();
    ctx.scale(1 + len / (2 * radius), 1);
    const shaded = ctx.createRadialGradient(
      radius * 0.5,
      radius * light,
      0,
      radius * 0.5,
      radius * light,
      radius * 2
    );

    shaded.addColorStop(0, highlight);
    shaded.addColorStop(0.52, color);
    shaded.addColorStop(1, shadow);
    ctx.fillStyle = shaded;
    ctx.fill();
    ctx.restore();
    if (joint) {
      // Only outline the outer edges of a limb at the flexion point.
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.bezierCurveTo(len * 0.32, -r * 1.22, len * 0.76, -s * 0.93, len, -s);
      ctx.moveTo(len, s);
      ctx.bezierCurveTo(len * 0.68, s * 0.88, len * 0.4, r * 1.05, 0, r);
    }
    ctx.strokeStyle = ink;
    ctx.lineWidth = 0.005;
    ctx.stroke();
    if (len > 0.2 && !joint) {
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.83);
      ctx.quadraticCurveTo(len * 0.28, -r, len * 0.75, -s * 0.85);
      ctx.strokeStyle = '#ffffff55';
      ctx.lineWidth = 0.008;
      ctx.stroke();
    }
    ctx.restore();
  }
  const left = pose.left,
    right = pose.right;
  // During double support the outgoing blade is still doing the work.
  const support = left.contact && (!right.contact || m.cycle >= 0.5) ? left : right;
  let bladeX = 0;
  let bladeY = 0;
  // Contact shadows stay on the ice even when the returning ankle lifts.
  oval({ x: 0, y: 0.025 }, 0.48, 0.067, 'rgba(12,48,80,0.13)');
  for (const leg of [left, right]) {
    const foot = project({ ...leg.ankle, z: 0 });
    if (leg === support) {
      bladeX = foot.x * scale;
      bladeY = foot.y * scale;
    }
    oval(
      foot,
      chase ? 0.073 : 0.216,
      0.028,
      leg.contact ? 'rgba(13,40,67,0.28)' : 'rgba(13,40,67,0.09)'
    );
  }
  function lower(leg: SkateLeg) {
    const hip = project(leg.hip),
      knee = project(leg.knee),
      ankle = project(leg.ankle);
    const pitchSin = Math.sin(leg.pitch);
    const pitchCos = Math.cos(leg.pitch);
    const boot = (along: number, z: number) => {
      // Rotate the blade, struts and toe together about the ankle.
      const forward = along * pitchCos + (z - P.ankle) * pitchSin;
      return project({
        x: leg.ankle.x + forward * Math.cos(leg.yaw),
        y: leg.ankle.y + forward * Math.sin(leg.yaw),
        z: leg.ankle.z + (z - P.ankle) * pitchCos - along * pitchSin,
      });
    };
    const back = boot(-P.blade * 0.43, 0),
      tip = boot(P.blade * 0.57, 0);
    stroke(back, tip, 0.022, ink);
    stroke(back, tip, 0.009, '#d7f6ff');
    for (const x of [-0.046, 0.125]) stroke(boot(x, 0.01), boot(x, 0.057), 0.019, '#45546a');
    oval(knee, 0.076, 0.076, ink);
    segment(knee, ankle, 0.072, 0.042, kit.suit, kit.shine, kit.shade, true);
    segment(hip, knee, 0.114, 0.072, kit.suit, kit.shine, kit.shade, true);
    stroke(lerp(hip, knee, 0.12), lerp(hip, knee, 0.32), 0.032, kit.trim);
    const normal = Math.atan2(knee.x - hip.x, hip.y - knee.y);
    const mid = lerp(hip, knee, 0.42);
    oval(mid, 0.094, 0.012, kit.shade, normal);
    oval(lerp(hip, knee, 0.47), 0.093, 0.006, kit.shine, normal);
    stroke(lerp(knee, ankle, 0.76), lerp(knee, ankle, 0.9), 0.078, kit.trim);
    stroke(lerp(knee, ankle, 0.71), lerp(knee, ankle, 0.79), 0.09, kit.yoke);
    segment(ankle, boot(0.145, 0.078), 0.058, 0.036, kit.boot, '#fbfeff', '#63798f');
    stroke(boot(-0.049, 0.046), boot(0.16, 0.046), 0.016, ink);
    stroke(ankle, boot(0.07, 0.108), 0.011, '#82909d');
  }
  function arm({ shoulder, elbow, hand }: SkateArm) {
    const a = project(shoulder),
      b = project(elbow),
      c = project(hand);
    oval(b, 0.052, 0.052, ink);
    segment(a, b, 0.068, 0.048, kit.suit, kit.shine, kit.shade, true);
    segment(a, lerp(a, b, 0.41), 0.071, 0.061, kit.yoke, '#ffffff', '#828da6');
    stroke(lerp(a, b, 0.45), lerp(a, b, 0.53), 0.115, kit.trim);
    segment(b, c, 0.048, 0.032, kit.suit, kit.shine, kit.shade, true);
    segment(lerp(b, c, 0.92), lerp(b, c, 1.16), 0.039, 0.035, kit.boot, '#ffffff', '#63798f');
  }
  const hip = project(pose.hip),
    chest = project(pose.chest),
    head = project(pose.head);
  const l = project(pose.leftArm.shoulder),
    r = project(pose.rightArm.shoulder);
  const behind = (a: SkateArm) => a.hand.x > pose.chest.x || a.hand.z < pose.hip.z;
  if (!chase || behind(pose.leftArm)) arm(pose.leftArm);
  if (chase && behind(pose.rightArm)) arm(pose.rightArm);
  if (chase) {
    lower(right);
    lower(left);
  } else {
    lower(left);
    lower(right);
  }
  const neck = lerp(chest, head, 0.72);
  stroke(chest, neck, 0.156, kit.shade);
  segment(hip, chest, chase ? 0.178 : 0.125, chase ? 0.19 : 0.149, kit.suit, kit.shine, kit.shade);
  if (chase) {
    segment(l, r, 0.079, 0.079, kit.yoke, '#ffffffbc', '#33415530');
    const centre = lerp(chest, hip, 0.28);
    stroke(l, centre, 0.037, kit.trim);
    stroke(centre, r, 0.037, kit.trim);
    stroke(hip, lerp(hip, chest, 0.64), 0.007, kit.shade);
    if (!behind(pose.leftArm)) arm(pose.leftArm);
    if (!behind(pose.rightArm)) arm(pose.rightArm);
  } else {
    const seam = lerp(hip, chest, 0.55);
    ctx.beginPath();
    ctx.moveTo(hip.x, hip.y + 0.07);
    ctx.quadraticCurveTo(seam.x, seam.y + 0.03, chest.x, chest.y + 0.075);
    ctx.strokeStyle = kit.shade;
    ctx.lineWidth = 0.015;
    ctx.stroke();
    for (const t of [0.26, 0.32, 0.39]) {
      const crease = lerp(hip, chest, t);
      stroke(crease, { x: crease.x + 0.02, y: crease.y + 0.052 }, 0.009, '#15193142');
    }
    stroke(lerp(chest, hip, 0.26), r, 0.076, kit.yoke);
    stroke(lerp(chest, hip, 0.37), lerp(r, hip, 0.1), 0.027, kit.trim);
    arm(pose.rightArm);
  }

  ctx.save();
  ctx.translate(head.x, head.y);
  ctx.rotate(chase ? m.lean * 0.75 : m.lean * 0.14);
  ctx.beginPath();
  ctx.ellipse(0, 0, 0.121, 0.14, 0, 0, Math.PI * 2);
  ctx.clip();
  if (!sheet) {
    oval({ x: 0, y: 0 }, 0.12, 0.14, kit.suit);
    if (!chase) oval({ x: 0.055, y: 0.014 }, 0.094, 0.031, ink);
  } else if (chase) ctx.drawImage(sheet, 165, 10, 46, 36, -0.121, -0.14, 0.242, 0.247);
  else ctx.drawImage(sheet, 184, 8, 51, 61, -0.121, -0.14, 0.242, 0.28);
  ctx.restore();
  ctx.restore();
  return { x: bladeX, y: bladeY, side: support === left ? -1 : 1 };
}
