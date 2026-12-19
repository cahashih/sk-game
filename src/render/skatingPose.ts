import { RUN_UP } from '../config/raceControl';
import { BROADCAST, SKATING_POSE as P, STRIDE } from '../config/animation';
import { MOTION, TECHNIQUES } from '../config/skatingMotion';
import { turnArmSwing, type StridePose } from './skaterAnimation';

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
  edge: number;
  clap: number;
  drive: number;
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
  const style = TECHNIQUES[m.style ?? 'allround'];
  const coast = smooth(m.coast ?? 0);
  const release = smooth(distanceM / STRIDE.releaseDistance);
  const launch = 1 - smooth(distanceM / STRIDE.launchDistance);
  const sprint = 1 - smooth(distanceM / MOTION.startStepsM);
  const finish = (1 - smooth(remainingM / P.finishReachM)) * (1 - coast);
  const power = Math.min(1, launch + m.effort + 0.28 * m.impulse) * (1 - coast);
  const fatigue = smooth(m.fatigue ?? 0);
  const breathe = (m.breath ?? 0) * (0.004 + 0.014 * fatigue + coast * 0.009);
  const waiting = (1 - release) * (1 - (m.settle ?? 1));
  const tilt = Math.sin(m.lean) * (1 - coast);
  const tuck = m.tuck * (1 - power) * (1 - coast);
  const amplitude = release * (1 - finish) * (1 - coast);
  // Load the supporting knee before driving. The hips lead, shoulders counter-rotate.
  const roll = Math.sin(phase - 0.22) * amplitude;
  const transfer =
    -Math.cos(phase - 0.46) * amplitude * P.transfer * (1 - m.turn * 0.58) * (1 + 0.18 * fatigue);
  const bob = amplitude * (0.021 + 0.009 * power) * Math.cos(2 * phase + 0.54);
  const hip = {
    x: -0.15 - 0.03 * tuck + 0.066 * coast,
    y: transfer + tilt * 0.51 + waiting * breathe * 4,
    z:
      0.658 +
      bob +
      0.05 * launch -
      0.075 * finish -
      0.036 * tuck -
      0.086 * tilt * tilt +
      0.038 * fatigue +
      0.18 * coast +
      0.036 * waiting,
  };
  const sway = -Math.cos(phase) * BROADCAST.bodyFollow.shoulderTravelM *
    amplitude * (1 - m.turn) * smooth(distanceM / RUN_UP.length);
  const chest = {
    x: hip.x + mix(0.373, 0.493, release) + 0.04 * tuck - 0.25 * coast - 0.024 * fatigue,
    y: transfer + sway + tilt * 0.965 + roll * (0.028 + 0.058 * fatigue) * style.sweep,
    z:
      hip.z +
      0.216 +
      0.087 * launch -
      0.068 * tuck -
      0.082 * finish -
      style.drop +
      breathe +
      0.082 * fatigue +
      0.244 * coast +
      0.04 * waiting,
  };
  const head = {
    x: chest.x + 0.159 - 0.042 * coast,
    y: mix(chest.y, transfer + tilt * 0.965, 0.43) + tilt * 0.176 - m.turn * 0.035,
    z: chest.z + 0.064 - 0.45 * bob - 0.55 * breathe + 0.116 * coast + 0.04 * waiting,
  };

  function leg(side: -1 | 1): SkateLeg {
    const p = (m.cycle + (side === 1 ? 0.5 : 0)) % 1;
    const start = MOTION.driveStart + 0.052 * tuck - 0.104 * sprint;
    const u = (p - start) / (P.contact - start);
    const drive = smooth(u);
    const recovery = Math.max(0, (p - P.contact) / (1 - P.contact));
    const fold = smooth(recovery);
    const swing = Math.sin(Math.PI * recovery) ** 2;
    const extension = drive * (1 - fold);
    const inside = side === -1;
    const base = {
      x: hip.x - side * 0.043 * roll,
      y: hip.y + side * P.hipHalfWidth * (m.women ? 1.06 : 1),
      z: hip.z + side * roll * 0.012,
    };
    // On the bend the outside skate returns across the inside skate. The
    // inside pushes under the hips while the outside sets down further ahead.
    const length = style.stride * (1 - 0.18 * fatigue);
    const run = 1 - smooth(distanceM / RUN_UP.length);
    const span = (1 - 0.46 * run) * (0.252 + 0.052 * power) * length;
    const back = (0.478 + 0.119 * sprint + 0.046 * power) * length;
    const cross = (inside ? P.turnCross + 0.167 : P.turnCross) * m.turn;
    const spread = side * span + cross;
    const ankle = {
      x:
        hip.x +
        0.106 -
        back * extension -
        0.157 * swing +
        (inside ? -0.066 : 0.111) * m.turn * (1 - extension),
      y:
        side * (0.137 - (0.092 + 0.034 * tuck) * swing) +
        spread * extension -
        (inside ? 0 : cross) +
        m.turn * (inside ? 0.061 : -0.097) * swing,
      z:
        P.ankle +
        (P.recoveryLift + run * RUN_UP.kneeLift) * swing * (0.84 + 0.4 * power - 0.21 * tuck),
    };
    ankle.x = mix(inside ? 0.045 : -0.115, ankle.x, release);
    ankle.y = mix(side * 0.18, ankle.y, release);
    ankle.z = mix(P.ankle, ankle.z, release);
    ankle.x = mix(ankle.x, hip.x + (inside ? 0.624 : -0.61), finish);
    ankle.y = mix(ankle.y, side * 0.1, finish);
    ankle.z = mix(ankle.z, P.ankle, finish);
    ankle.x = mix(ankle.x, inside ? 0.14 : -0.127, coast);
    ankle.y = mix(ankle.y, side * 0.163, coast);
    ankle.z = mix(ankle.z, P.ankle, coast);
    const maxPlanar = Math.sqrt((P.thigh + P.shin - 0.012) ** 2 - (base.z - ankle.z) ** 2);
    const reach = Math.hypot(ankle.x - base.x, ankle.y - base.y);
    if (reach > maxPlanar) {
      ankle.x = base.x + ((ankle.x - base.x) * maxPlanar) / reach;
      ankle.y = base.y + ((ankle.y - base.y) * maxPlanar) / reach;
    }
    // Align the cutting edge with the tangent of the drive path. On recovery
    // the blade is free to rotate back beneath the centre of mass.
    const velocity =
      u > 0 && u < 1 ? (6 * u * (1 - u) * (m.frequency ?? 1)) / (P.contact - start) : 0;
    const tangent = Math.atan2(velocity * spread, Math.max(1.7, (m.speed ?? 13) - velocity * back));
    const yaw =
      (tangent + side * (0.033 + 0.21 * sprint + 0.19 * swing) - 0.061 * m.turn) *
      (1 - finish) *
      (1 - coast);
    const clapOpen =
      smooth((p - MOTION.toeRelease) / (P.contact - MOTION.toeRelease)) *
      (1 - smooth(recovery / MOTION.springEnd));
    return {
      hip: base,
      knee: kneeBetween(base, ankle, yaw + side * (0.09 + 0.18 * power) * extension + tilt * 0.21),
      ankle,
      yaw,
      pitch: 0.47 * swing * amplitude,
      contact: release === 0 || p <= P.contact || finish === 1 || coast === 1,
      edge:
        Math.min(
          MOTION.edgeLimit,
          Math.max(-MOTION.edgeLimit, tilt * 0.81 - side * extension * 0.36)
        ) * amplitude,
      clap: m.fixedBlade ? 0 : MOTION.clapAngle * clapOpen * amplitude,
      drive: drive * (1 - fold) * amplitude,
    };
  }
  function arm(side: -1 | 1): SkateArm {
    const stroke = side * mix(-1, Math.cos(phase - 0.32), release);
    const reach = 0.5 + 0.5 * stroke;
    const straightDrive =
      m.arms === undefined
        ? 1 - tuck
        : Math.max(0, Math.min(1, m.arms - (side === -1 ? 1 : 0)));
    const tucked = (1 - turnArmSwing(straightDrive, side === -1, m.turn)) * amplitude;
    const shoulder = {
      x: chest.x + 0.067 * stroke + 0.033 * side * roll,
      y: chest.y + side * P.shoulderHalfWidth * (m.women ? 0.9 : 1) * style.build,
      z: chest.z + side * (0.04 * roll - 0.117 * tilt),
    };
    const pendulum = style.sweep * (1 - 0.18 * fatigue);
    const angle = mix(-3.06, -1.16, reach) * pendulum + (1 - pendulum) * -2.1;
    const behind = side === -1;
    const open = behind && m.won;
    // Unwind the near arm downwards and lift the far arm behind the shoulder.
    const upper = mix(mix(angle, -3.38, tucked), open ? 1.15 - tau : -1.98, coast);
    const elbow = {
      x: shoulder.x + 0.303 * Math.cos(upper),
      y: shoulder.y + side * (0.086 + 0.079 * power - 0.041 * tucked),
      z: shoulder.z + 0.303 * Math.sin(upper),
    };
    const forearm = mix(behind ? -1.35 : -2.72, mix(-2.81, 0.73 + 0.17 * power, reach), release);
    const follow = mix(forearm, open ? 1.35 : -1.17, coast);
    const hand = {
      x: mix(elbow.x + 0.3 * Math.cos(follow), hip.x + 0.094, tucked),
      y: mix(elbow.y - side * 0.197 * reach, hip.y + side * 0.029, tucked),
      z: mix(elbow.z + 0.3 * Math.sin(follow), hip.z + 0.191 + side * 0.03, tucked),
    };
    // Keep the forearm at constant length even when the wrist folds onto the back.
    const d = Math.hypot(hand.x - elbow.x, hand.y - elbow.y, hand.z - elbow.z);
    const scale = 0.313 / Math.max(0.001, d);
    for (const axis of ['x', 'y', 'z'] as const)
      hand[axis] = elbow[axis] + (hand[axis] - elbow[axis]) * scale;
    return { shoulder, elbow, hand };
  }
  const pose = {
    hip,
    chest,
    head,
    left: leg(-1),
    right: leg(1),
    leftArm: arm(-1),
    rightArm: arm(1),
  };
  if (m.trip) {
    const trip = m.trip;
    const nudge = (point: Joint, x: number, y: number, z: number) => {
      point.x = mix(point.x, x, trip);
      point.y = mix(point.y, y, trip);
      point.z = mix(point.z, z, trip);
    };
    nudge(chest, chest.x + 0.22, chest.y, chest.z - 0.18);
    nudge(head, head.x + 0.26, head.y, head.z - 0.22);
    // Cross the ankles sharply ("нога за ногу") and fling arms out.
    nudge(pose.left.ankle, hip.x + 0.08, 0.12, 0.12);
    nudge(pose.right.ankle, hip.x - 0.12, -0.14, 0.22);
    nudge(pose.leftArm.hand, chest.x + 0.48, -0.52, chest.z - 0.12);
    nudge(pose.rightArm.hand, chest.x + 0.44, 0.52, chest.z - 0.08);
  }
  if (m.fall) {
    const slide = (point: Joint, x: number, y: number, z: number) => {
      point.x = mix(point.x, x, m.fall!);
      point.y = mix(point.y, y, m.fall!);
      point.z = mix(point.z, z, m.fall!);
    };
    slide(hip, -0.08, -0.18, 0.2);
    slide(chest, 0.35, -0.39, 0.31);
    slide(head, 0.56, -0.46, 0.43);
    for (const sign of [-1, 1]) {
      const limb = sign < 0 ? pose.left : pose.right;
      const arm = sign < 0 ? pose.leftArm : pose.rightArm;
      slide(limb.hip, -0.08, -0.18, 0.2 + 0.09 * sign);
      slide(limb.knee, -0.11, 0.22, 0.18 + 0.09 * sign);
      slide(limb.ankle, -0.4 + 0.23 * sign, 0.25 + 0.16 * sign, 0.11);
      slide(arm.shoulder, 0.33, -0.39, 0.32 + 0.16 * sign);
      slide(arm.elbow, 0.31, -0.47 + 0.17 * sign, 0.21 + 0.12 * sign);
      slide(arm.hand, 0.58, -0.45 + 0.16 * sign, 0.1 + 0.05 * sign);
    }
  }
  return pose;
}
