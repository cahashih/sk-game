import { SKATING_POSE as P } from '../config/animation';
import { KITS, type Kit } from '../config/skatingKits';
import { TECHNIQUES } from '../config/skatingMotion';
import type { SkaterSkinId } from '../types/domain';
import type { StridePose } from './skaterAnimation';
import { skatingPose, type Joint, type SkateArm, type SkateLeg } from './skatingPose';
import {
  ink,
  mixPoint as lerp,
  paintGlove,
  paintSkate,
  paintSurface,
  type Point,
} from './skatingGear';
import { paintSuit } from './skatingSuit';

import { paintFace } from './skatingFace';

/** Render connected, tapered limbs in the athlete's own camera frame. */
export function drawSkatingFigure(
  ctx: CanvasRenderingContext2D,
  _sheet: HTMLImageElement | null,
  skin: SkaterSkinId | Kit,
  chase: boolean,
  height: number,
  m: StridePose,
  distance: number,
  remaining: number,
  simplifyTrim = false,
  front = false
) {
  const kit = typeof skin === 'string' ? KITS[skin] : skin,
    pose = skatingPose(m, distance, remaining);
  const style = TECHNIQUES[m.style ?? 'allround'];
  const build = style.build * (m.women ? 0.941 : 1);
  // Keep the shared pose, lighting and kit colours. In a dense pack the tiny
  // stitched details and per-limb clipping are only visible on the player.
  const fine = height >= 98 && !simplifyTrim;
  const scale =
    (height * style.height) / ((chase ? P.chaseScale : P.readyScale) + 0.42 * (m.coast ?? 0));
  const azimuth = chase ? 0 : front ? Math.PI : m.ice ? 1.77 : 1.946 + 0.19 * m.turn;
  const fx = Math.sin(azimuth),
    fy = Math.cos(azimuth);
  const project = ({ x, y, z }: Joint): Point => ({
    x: x * fx + y * fy,
    y: -(chase ? 0.89 : 0.98) * z + (chase ? 0.42 : m.ice ? 0.073 : 0.21) * (y * fx - x * fy),
  });
  ctx.save();
  ctx.scale(scale, scale);
  ctx.lineCap = ctx.lineJoin = 'round';
  const surface = paintSurface(ctx);
  const { stroke, oval, shade, fill } = surface;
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
    r *= build;
    s *= build;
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
    ctx.bezierCurveTo(len * 0.37, -r * 1.27, len * 0.66, -s * 0.91, len, -s);
    ctx.arc(len, 0, s, -Math.PI / 2, Math.PI / 2);
    ctx.bezierCurveTo(len * 0.64, s * 0.72, len * 0.39, r * 1.31, 0, r);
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
    if (fine && len > 0.13) {
      ctx.save();
      ctx.clip();
      const sign = dx / Math.max(0.05, len);
      fill(
        [
          { x: -r, y: r * sign * 0.52 },
          { x: len * 0.54, y: r * sign * 0.67 },
          { x: len + s, y: s * sign * 0.13 },
          { x: len + s, y: r * 1.6 * sign },
          { x: -r, y: r * 1.6 * sign },
        ],
        'rgba(8,20,45,.17)'
      );
      ctx.beginPath();
      ctx.moveTo(-r * 0.36, -r * sign * 0.81);
      ctx.quadraticCurveTo(len * 0.19, -r * sign * 1.05, len * 0.65, -s * sign * 0.83);
      ctx.strokeStyle = '#ffffff78';
      ctx.lineWidth = 0.006;
      ctx.stroke();
      ctx.restore();
    }
    if (joint) {
      // Only outline the outer edges of a limb at the flexion point.
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.bezierCurveTo(len * 0.37, -r * 1.27, len * 0.66, -s * 0.91, len, -s);
      ctx.moveTo(len, s);
      ctx.bezierCurveTo(len * 0.64, s * 0.72, len * 0.39, r * 1.31, 0, r);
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
  // Project mirrored joints below the ice plane, fading into the frosted surface.
  if (height >= 98) {
    const reflect = (joint: Joint) => project({ ...joint, z: -joint.z * 0.52 });
    ctx.save();
    // One silhouette prevents double-dark rings where translucent joints meet.
    ctx.globalAlpha *= 0.054;
    for (const leg of [left, right]) {
      const ankle = reflect(leg.ankle),
        knee = reflect(leg.knee),
        hip = reflect(leg.hip);
      ctx.beginPath();
      ctx.moveTo(ankle.x, ankle.y);
      ctx.lineTo(knee.x, knee.y);
      ctx.lineTo(hip.x, hip.y);
      ctx.lineWidth = 0.111;
      ctx.strokeStyle = kit.shade;
      ctx.stroke();
    }
    ctx.globalAlpha *= 0.37;
    stroke(reflect(pose.hip), reflect(pose.chest), 0.26, kit.suit);
    oval(reflect(pose.head), 0.094, 0.072, '#352625');
    ctx.restore();
  }
  ctx.save();
  ctx.scale(1, 0.17);
  oval(
    { x: 0, y: 0.078 },
    0.57,
    0.57,
    shade(0, 0.078, 0.57, '#16345245', '#24528d26', '#33538c00')
  );
  ctx.restore();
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
    oval(knee, 0.076 * build, 0.076 * build, ink);
    segment(knee, ankle, 0.072, 0.042, kit.suit, kit.shine, kit.shade, true);
    segment(hip, knee, 0.114, 0.072, kit.suit, kit.shine, kit.shade, true);
    const along = lerp(hip, knee, 0.38);
    const angle = Math.atan2(knee.y - hip.y, knee.x - hip.x);
    if (Math.hypot(knee.x - hip.x, knee.y - hip.y) > 0.19) {
      ctx.save();
      ctx.translate(along.x, along.y);
      ctx.rotate(angle);
      fill(
        [
          { x: -0.064, y: -0.09 },
          { x: -0.021, y: -0.087 },
          { x: 0.037, y: 0.087 },
          { x: -0.011, y: 0.089 },
        ],
        kit.shade
      );
      stroke({ x: -0.026, y: -0.089 }, { x: 0.03, y: 0.082 }, 0.012, kit.trim);
      stroke({ x: -0.007, y: -0.088 }, { x: 0.047, y: 0.081 }, 0.008, kit.yoke);
      ctx.restore();
    }
    segment(
      lerp(knee, ankle, 0.68),
      lerp(knee, ankle, 0.91),
      0.046,
      0.046,
      kit.trim,
      kit.shine,
      kit.shade,
      true
    );
    stroke(lerp(knee, ankle, 0.68), lerp(knee, ankle, 0.73), 0.093, kit.yoke);
    paintSkate(surface, leg, project, kit, fine, chase);
  }
  function arm({ shoulder, elbow, hand }: SkateArm) {
    const a = project(shoulder),
      b = project(elbow),
      c = project(hand);
    oval(b, 0.052 * build, 0.052 * build, ink);
    segment(a, b, 0.068, 0.048, kit.suit, kit.shine, kit.shade, true);
    segment(a, lerp(a, b, 0.41), 0.071, 0.061, kit.yoke, '#ffffff', '#828da6');
    stroke(lerp(a, b, 0.45), lerp(a, b, 0.53), 0.115, kit.trim);
    segment(b, c, 0.048, 0.032, kit.suit, kit.shine, kit.shade, true);
    paintGlove(surface, b, c, kit, fine);
  }
  const hip = project(pose.hip),
    chest = project(pose.chest),
    head = project(pose.head);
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
  paintSuit(ctx, surface, hip, chest, kit, chase, build, fine);
  if (chase) {
    if (!behind(pose.leftArm)) arm(pose.leftArm);
    if (!behind(pose.rightArm)) arm(pose.rightArm);
  } else arm(pose.rightArm);

  ctx.save();
  ctx.translate(head.x, head.y);
  ctx.rotate(chase ? m.lean * 0.63 : m.lean * 0.11 - (m.coast ?? 0) * 0.38);
  paintFace(surface, chase ? 'chase' : front ? 'front' : 'side', kit.suit, m.faceId, m.women);
  ctx.restore();
  ctx.restore();
  return {
    drive: support.drive,
    forward: support.ankle.x,
    lateral: support.ankle.y,
    x: bladeX,
    y: bladeY,
    side: support === left ? -1 : 1,
  };
}
