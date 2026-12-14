import { SKATING_POSE as P, STRIDE } from '../config/animation';
import type { StridePose } from './skaterAnimation';

// Athlete coordinates in metres: x forward, y right, z above the ice.
export interface Joint {
  x: number;
  y: number;
  z: number;
}
export interface SkateLeg {
  hip: Joint;
  knee: Joint;
  ankle: Joint;
  yaw: number;
  pitch: number;
  contact: boolean;
}
export interface SkateArm {
  shoulder: Joint;
  elbow: Joint;
  hand: Joint;
}
export interface SkatingPose {
  hip: Joint;
  chest: Joint;
  head: Joint;
  left: SkateLeg;
  right: SkateLeg;
  leftArm: SkateArm;
  rightArm: SkateArm;
}
const tau = 2 * Math.PI;
function smooth(u: number) {
  const x = Math.max(0, Math.min(1, u));
  return x * x * (3 - 2 * x);
}
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Two-link inverse kinematics. Project the bend direction onto the plane
 * perpendicular to hip–ankle so the knee follows the blade even on crossovers. */
function kneeBetween(hip: Joint, ankle: Joint, yaw: number): Joint {
  const dx = ankle.x - hip.x,
    dy = ankle.y - hip.y,
    dz = ankle.z - hip.z;
  const d = Math.hypot(dx, dy, dz);
  const u = dx / d,
    v = dy / d,
    w = dz / d;
  const along = (P.thigh ** 2 - P.shin ** 2 + d * d) / (2 * d);
  const height = Math.sqrt(Math.max(0, P.thigh ** 2 - along ** 2));
  const forward = Math.cos(yaw),
    side = Math.sin(yaw);
  const dot = forward * u + side * v;
  const scale = height / Math.sqrt(Math.max(0.001, 1 - dot * dot));
  return {
    x: hip.x + along * u + scale * (forward - u * dot),
    y: hip.y + along * v + scale * (side - v * dot),
    z: hip.z + along * w - scale * w * dot,
  };
}

export function skatingPose(m: StridePose, distanceM: number, remainingM: number): SkatingPose {
  const phase = tau * m.cycle;
  const release = smooth(distanceM / STRIDE.releaseDistance);
  const launch = 1 - smooth(distanceM / STRIDE.launchDistance);
  const finish = 1 - smooth(remainingM / P.finishReachM);
  const power = Math.min(1, launch + m.effort + 0.35 * m.impulse);
  const tilt = Math.sin(m.lean);
  const transfer = -release * Math.cos(phase) * P.transfer * (1 - m.turn * 0.52) * (1 - finish);
  const bob = release * 0.024 * Math.cos(2 * phase);
  const hip = {
    x: -0.17,
    y: transfer + tilt * 0.62,
    z: 0.66 + bob + 0.04 * launch - 0.09 * finish - 0.035 * m.tuck,
  };
  const chest = {
    x: hip.x + mix(0.365, 0.49, release) + 0.045 * m.tuck,
    y: transfer + tilt * 1.1 + 0.045 * Math.sin(phase),
    z: hip.z + 0.225 + 0.09 * launch - 0.055 * m.tuck - 0.055 * finish,
  };
  const head = { x: chest.x + 0.19, y: chest.y + tilt * 0.18, z: chest.z + 0.105 };

  function leg(side: -1 | 1): SkateLeg {
    const p = (m.cycle + (side === 1 ? 0.5 : 0)) % 1;
    const drive = smooth((p - P.glide) / (P.contact - P.glide));
    const recovery = Math.max(0, (p - P.contact) / (1 - P.contact));
    const fold = smooth(recovery);
    const swing = Math.sin(Math.PI * recovery) ** 2;
    const extension = drive * (1 - fold);
    // Glide on one blade before extending laterally. The returning right blade
    // passes in front of the left; the left pushes underneath the body.
    const inside = side === -1;
    const crossing = inside ? P.turnCross * extension : -P.turnCross * (1 - extension);
    const under = inside ? m.turn * extension : 0;
    const base = { ...hip, y: hip.y + side * P.hipHalfWidth };
    const ankle = {
      x:
        hip.x +
        mix(0.105, -0.425 - 0.08 * power, extension) -
        0.125 * swing +
        (inside ? -0.06 : 0.1) * m.turn * (1 - extension),
      y: side * (0.14 + 0.225 * extension - 0.095 * swing) + m.turn * crossing + under * 0.17,
      z: P.ankle + P.recoveryLift * swing * (1 + 0.32 * power),
    };
    // Unfold from the crouch in the painted start pose, both blades initially grounded.
    ankle.x = mix(inside ? 0.045 : -0.115, ankle.x, release);
    ankle.y = mix(side * 0.18, ankle.y, release);
    ankle.z = mix(P.ankle, ankle.z, release);
    ankle.x = mix(ankle.x, hip.x + (inside ? 0.62 : -0.6), finish);
    ankle.y = mix(ankle.y, side * 0.1, finish);
    ankle.z = mix(ankle.z, P.ankle, finish);
    // Constrain the reach in the ice plane, keeping the support blade grounded.
    const maxPlanar = Math.sqrt((P.thigh + P.shin - 0.012) ** 2 - (base.z - ankle.z) ** 2);
    const reach = Math.hypot(ankle.x - base.x, ankle.y - base.y);
    if (reach > maxPlanar) {
      ankle.x = base.x + ((ankle.x - base.x) * maxPlanar) / reach;
      ankle.y = base.y + ((ankle.y - base.y) * maxPlanar) / reach;
    }
    const yaw = (side * (0.06 + extension * (0.32 + launch * 0.25)) - 0.12 * m.turn) * (1 - finish);
    return {
      hip: base,
      knee: kneeBetween(base, ankle, yaw),
      ankle,
      yaw,
      pitch: 0.55 * swing * release * (1 - finish),
      contact: release === 0 || p <= P.contact || finish === 1,
    };
  }
  function arm(side: -1 | 1): SkateArm {
    const stroke = side * mix(-1, Math.cos(phase - 0.32), release);
    const reach = 0.5 + 0.5 * stroke;
    const tucked = Math.max(m.tuck, side === -1 ? m.turn : 0) * (1 - 0.9 * power);
    const shoulder = {
      x: chest.x + 0.056 * stroke,
      y: chest.y + side * P.shoulderHalfWidth,
      z: chest.z + side * 0.055 * Math.sin(phase),
    };
    const swing = 1 - tucked;
    const angle = mix(-3.2, -1.16, reach * swing);
    const elbow = {
      x: shoulder.x + 0.31 * Math.cos(angle),
      y: shoulder.y + side * (0.045 + 0.106 * swing),
      z: shoulder.z + 0.31 * Math.sin(angle) + 0.085 * tucked,
    };
    const forearm = mix(side === -1 ? -1.35 : -2.72, mix(-2.72, 0.77 + power * 0.14, reach), release);
    const hand = {
      x: mix(elbow.x + 0.305 * Math.cos(forearm), hip.x + 0.08, tucked),
      y: mix(elbow.y - side * 0.18 * reach, hip.y + side * 0.02, tucked),
      z: mix(elbow.z + 0.305 * Math.sin(forearm), hip.z + 0.19, tucked),
    };
    return { shoulder, elbow, hand };
  }
  return { hip, chest, head, left: leg(-1), right: leg(1), leftArm: arm(-1), rightArm: arm(1) };
}
