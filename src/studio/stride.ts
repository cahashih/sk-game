import { Euler, Quaternion, Vector3 } from 'three';
import { RACE_MODEL as M } from '../config/raceModel';
import { RUN_UP, TURN } from '../config/raceControl';
import { STUDIO as C } from '../config/studioMotion';
import { bankAngle, turnArmSwing } from '../render/skaterAnimation';
import rig from './mesh/suit.json';
import { smooth, straightFoot, straightPelvis, torsoTransfer } from './straight';

// Local axes: +X to the athlete's left, +Y up, +Z down the straight.
export type Joint = keyof typeof rig.anchors;
export const bind = Object.fromEntries(
  Object.entries(rig.anchors).map(([k, p]) => [k, new Vector3(...p)])
) as Record<Joint, Vector3>;
const vec = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const rotation = (x = 0, y = 0, z = 0) => new Quaternion().setFromEuler(new Euler(x, y, z, 'ZYX'));
const offset = (a: Joint, b: Joint) => bind[b].clone().sub(bind[a]);
const legLength = {
  L: offset('thighL', 'shinL').length() + offset('shinL', 'ankleL').length(),
  R: offset('thighR', 'shinR').length() + offset('shinR', 'ankleR').length(),
};
const unit = (v: Vector3) => v.clone().normalize();
const tau = Math.PI * 2;
const { sin, cos } = Math;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export interface Transform {
  origin: Vector3;
  q: Quaternion;
}
export interface Boot extends Transform {
  clap: number;
  contact: boolean;
  ankle: Vector3;
}
export interface Frame {
  bones: Record<string, Transform>;
  left: Boot;
  right: Boot;
  cameraX: number;
}
type Side = 'L' | 'R';

export interface RaceStance {
  run?: number;
  arms?: number;
  fall?: number;
  trip?: number;
  fixedBlade?: boolean;
  bank: number;
  start: number;
  line: number;
  coast: number;
  ready: number;
  celebrate: boolean;
  fatigue?: number;
  load: number;
}

function foot(
  side: Side,
  cycle: number,
  bend: number,
  sprint: number,
  pelvis: ReturnType<typeof straightPelvis>,
  stance?: RaceStance
) {
  const sign = side === 'L' ? 1 : -1;
  const phase = (cycle + (side === 'L' ? 0 : 0.5)) % 1;
  const start = C.glideEnd - 0.08 * sprint;
  const drive = smooth((phase - start) / (C.contactEnd - start));
  const recovery = Math.max(0, (phase - C.contactEnd) / (1 - C.contactEnd));
  const extend = drive * (1 - smooth(recovery));
  const swing = sin(Math.PI * recovery) ** 2;
  const still = stance ? stance.start + stance.line + stance.coast : 0;
  const contact = phase <= C.contactEnd || still === 1;
  const release =
    (1 - still) *
    C.clapAngle *
    smooth((phase - C.heelRelease) / (C.contactEnd - C.heelRelease)) *
    (1 - smooth((recovery - C.springStart) / (C.springEnd - C.springStart)));
  const straight = straightFoot(phase, sign, pelvis, sprint, recovery);
  // The inside blade drives out under the hips. The returning outside foot
  // passes in front, above the inside blade, before the next double support.
  const corner =
    side === 'L' ? 0.098 - 0.318 * extend - 0.078 * swing : 0.238 - 0.817 * extend + 0.115 * swing;
  const travel = (side === 'L' ? 0.05 : 0.197) - (0.45 + 0.088 * sprint) * extend - 0.23 * swing;
  const origin = vec(
    mix(straight.x, corner, bend),
    mix(straight.y, (C.recoveryHeight + 0.018 * sprint) * swing, bend),
    mix(straight.z, travel, bend)
  );
  const curveYaw =
    sign * (0.032 + (0.16 + 0.064 * sprint) * Math.sin(Math.PI * drive) + 0.22 * swing) - 0.055;
  let yaw = mix(straight.yaw, curveYaw, bend);
  let edge = mix(straight.edge, -0.33 + sign * 0.26 * extend, bend);
  let pitch = mix(straight.pitch, C.recoveryPitch * swing, bend);
  let kneeAim = mix(straight.knee, sign * 0.14 + 0.24, bend);
  const run = stance?.run ?? 0;
  if (run > 0) {
    // Quick V steps. Bring the recovering knee forward before setting down under the hip.
    origin.x = mix(origin.x, sign * (0.105 + 0.16 * extend), run);
    origin.z = mix(origin.z, 0.115 - 0.49 * extend + 0.12 * swing, run);
    origin.y += RUN_UP.kneeLift * swing * run;
    yaw = mix(yaw, sign * RUN_UP.toeOut, run);
    kneeAim = mix(kneeAim, sign * 0.28, run);
  }
  if (stance && still > 0) {
    const { start, line, coast } = stance;
    const blend = (key: 'width' | 'lead' | 'back' | 'toe') =>
      M.start[key] * start + M.line[key] * line + M.brake[key] * coast;
    origin.x = origin.x * (1 - still) + sign * blend('width');
    origin.z = origin.z * (1 - still) + blend(sign > 0 ? 'lead' : 'back');
    yaw = yaw * (1 - still) + sign * blend('toe') * (sign > 0 ? 0.32 : 1);
    edge *= 1 - still;
    kneeAim = kneeAim * (1 - still) + sign * 0.22 * start;
    // Blend toe clearance separately. A linear blend of ankle heights can
    // push the toe below the ice while its pitch is changing.
    const clearance = origin.y - C.bladeFront * sin(pitch);
    pitch *= 1 - still;
    origin.y = C.bladeFront * sin(pitch) + Math.max(0, clearance) * (1 - still);
  }
  // With a rigid frame the boot and runner leave together. Pivot around
  // the toe and preserve clearance as the recovering leg swings through.
  const fall = stance?.fall ?? 0;
  const trip = stance?.trip ?? 0;
  if (trip > 0) {
    // Leg-clip ("нога за ногу"): outside skate hooks behind inside ankle as knees buckle.
    origin.lerp(vec(sign > 0 ? -0.14 : 0.16, sign > 0 ? 0.06 : 0.19, sign > 0 ? 0.12 : -0.16), trip);
    yaw = mix(yaw, sign > 0 ? -0.68 : 0.72, trip);
    edge = mix(edge, sign > 0 ? -0.75 : 0.65, trip);
    pitch = mix(pitch, sign > 0 ? 0.35 : 0.78, trip);
    kneeAim = mix(kneeAim, -sign * 0.65, trip);
  }
  if (fall > 0) {
    // Inside leg folds under the pelvis, outside skate slides away.
    origin.lerp(vec(sign > 0 ? 0.02 : -0.49, 0.045, sign > 0 ? -0.58 : -0.18), fall);
    edge = mix(edge, -TURN.maxRoll, fall);
    yaw = mix(yaw, sign > 0 ? 0.06 : 0.45, fall);
    pitch *= 1 - fall;
    kneeAim = mix(kneeAim, sign > 0 ? 1 : -0.3, fall);
  }
  const clap = stance?.fixedBlade ? 0 : release * (1 - fall);
  const axis = rotation(0, yaw).multiply(rotation(0, 0, edge));
  if (stance?.fixedBlade && release > 0) {
    const toePitch = Math.asin((C.hinge / C.bladeFront) * sin(release * (1 - fall)));
    const delta = vec(0, sin(pitch + toePitch) - sin(pitch), cos(pitch) - cos(pitch + toePitch));
    origin.addScaledVector(delta.applyQuaternion(axis), C.bladeFront);
    pitch += toePitch;
  }
  // Roll about the blade's own longitudinal axis. World-space roll after
  // yaw would drive one end of the steel through the ice.
  const q = axis.multiply(rotation(pitch));
  const boot = vec(0, C.ankleHeight - C.hingeHeight, -C.hinge).applyQuaternion(rotation(clap));
  const ankle = boot
    .add(vec(0, C.hingeHeight, C.hinge))
    .applyQuaternion(q)
    .add(origin);
  return { boot: { origin, q, clap, contact, ankle }, kneeAim };
}

function hinge(hip: Vector3, end: Vector3, aim: Vector3, upper: number, lower: number) {
  const axis = end.clone().sub(hip),
    d = axis.length();
  axis.normalize();
  const along = (upper ** 2 - lower ** 2 + d * d) / (2 * d);
  const bend = aim.addScaledVector(axis, -axis.dot(aim)).normalize();
  return hip
    .clone()
    .addScaledVector(axis, along)
    .addScaledVector(bend, Math.sqrt(Math.max(0, upper ** 2 - along ** 2)));
}

/** Absolute bind-to-pose rotations. No accumulation between frames or seeks. */
export function sampleStride(
  cycle: number,
  bend: number,
  sprint: number,
  stance?: RaceStance
): Frame {
  const { start = 0, line = 0, coast = 0, ready = 1, load = 0 } = stance ?? {};
  const moving = 1 - start - line - coast;
  const wait = start * (1 - ready);
  const phase = tau * cycle;
  const bones: Record<string, Transform> = {};
  const fall = stance?.fall ?? 0;
  const trip = stance?.trip ?? 0;
  const tilt = mix(
    stance?.bank ?? bankAngle(C.speed.bend, C.turnRadius) * bend,
    TURN.maxRoll,
    fall
  );
  const sway = sin(phase + 0.54);
  const roll = cos(phase - 0.22) * moving + 0.52 * start;
  const pelvis = straightPelvis(cycle, sprint);
  const cornerX = 0.145 * sway * 0.37 * bend + 0.43 * sin(tilt);
  const cameraX = pelvis.x * (1 - bend) * C.straight.follow + cornerX * 0.52;
  const hip = vec(
    (pelvis.x * (1 - bend) + cornerX) * moving,
    (mix(pelvis.y, 0.59 + 0.018 * cos(phase * 2 + 0.16), bend) + 0.016 * sprint) * moving +
      M.start.hips * start +
      M.start.stand * wait +
      M.line.hips * line +
      M.brake.hips * coast +
      load,
    -0.084 + 0.058 * coast + 0.043 * line
  );
  if (trip > 0) hip.lerp(vec(0.06, 0.44, 0.14), trip * 0.65);
  if (fall > 0) hip.lerp(vec(0.18, 0.205, -0.07), fall);
  function pivot(name: Joint, origin: Vector3, q: Quaternion) {
    bones[name] = { origin, q };
  }
  function child(parent: Joint, name: Joint) {
    const t = bones[parent];
    return offset(parent, name).applyQuaternion(t.q).add(t.origin);
  }
  function align(name: Joint, tip: Joint, a: Vector3, b: Vector3) {
    const q = new Quaternion().setFromUnitVectors(unit(offset(name, tip)), unit(b.clone().sub(a)));
    pivot(name, a, q);
  }
  const run = stance?.run ?? 0;
  hip.y += RUN_UP.rise * run * (0.75 - 0.25 * cos(2 * phase));
  hip.x *= 1 - 0.56 * run;
  const pitch =
    (stance?.fatigue ?? 0) +
    0.057 * sprint +
    0.74 * wait +
    0.92 * coast -
    0.15 * line +
    0.18 * run -
    0.46 * trip;
  pivot('hips', hip, rotation(0.71 - 0.64 * pitch, -0.106 * roll, -0.56 * tilt + 0.046 * roll));
  const feet = {
    L: foot('L', cycle, bend, sprint, pelvis, stance),
    R: foot('R', cycle, bend, sprint, pelvis, stance),
  };
  if (stance) {
    // At high speed the true turn bank can exceed the studio preset. Soften
    // the knees before full extension without stretching a link or moving the edge.
    for (const side of ['L', 'R'] as const) {
      const ankle = feet[side].boot.ankle;
      const thigh = child('hips', `thigh${side}`);
      const reach = legLength[side] - M.reachReserve;
      const h = Math.sqrt(
        Math.max(0, reach ** 2 - (thigh.x - ankle.x) ** 2 - (thigh.z - ankle.z) ** 2)
      );
      const heightLeft = ankle.y + h - thigh.y;
      if (heightLeft < M.kneeEase) {
        hip.y -=
          heightLeft < -M.kneeEase
            ? -heightLeft
            : (M.kneeEase - heightLeft) ** 2 / (4 * M.kneeEase);
      }
    }
  }
  // Loading once per push, with shoulder rotation trailing the pelvis. Sample
  // the delayed phases analytically so replay and scrubbing never need history.
  const body = C.upperBody;
  const transfer = torsoTransfer(cycle) * moving * (1 - bend) * (1 - run) * (1 - fall);
  const shoulders = cos(phase - 0.22 - body.shoulderLag) * moving + 0.52 * start;
  const dip = body.spineFlex * moving * (1 + sprint) * sin(2 * phase - body.shoulderLag);
  const nod = body.spineFlex * moving * sin(2 * phase - body.neckDelay);
  pivot(
    'waist',
    child('hips', 'waist'),
    rotation(1.125 - pitch + dip * 0.42, 0.039 * roll + body.waistSway * transfer, -tilt + 0.05 * roll)
  );
  pivot(
    'chest',
    child('waist', 'chest'),
    rotation(
      1.32 - pitch + dip,
      (0.18 + body.chestTurn * sprint) * shoulders + 0.13 * bend + body.chestSway * transfer,
      -tilt - 0.086 * shoulders - body.shoulderDrop * transfer
    )
  );
  // Draw the base of the neck into the shoulder girdle in the racing tuck.
  // All offsets follow the banked chest, including on the finish reach.
  const tuckLoad = smooth(1 - pitch);
  const chestAxis = vec(0, tuckLoad, 0).applyQuaternion(bones.chest.q);
  const neckBase = child('chest', 'neck').addScaledVector(chestAxis, -body.neckRetraction);
  pivot(
    'neck',
    neckBase,
    rotation(
      body.neckFlex * (1 - pitch) + nod * body.neckNod,
      0.16 * bend + 0.055 * shoulders,
      -0.79 * tilt
    )
  );
  pivot(
    'head',
    child('neck', 'head'),
    rotation(
      body.headFlex * (1 - pitch) + nod * body.headNod,
      0.32 * bend - 0.019 * shoulders,
      -0.34 * tilt + 0.018 * shoulders
    )
  );

  function leg(side: Side) {
    const { boot, kneeAim } = feet[side];
    const a = `thigh${side}` as const,
      b = `shin${side}` as const,
      c = `ankle${side}` as const;
    const start = child('hips', a);
    const joint = hinge(
      start,
      boot.ankle,
      vec(kneeAim, 0, 1),
      offset(a, b).length(),
      offset(b, c).length()
    );
    align(a, b, start, joint);
    align(b, c, joint, boot.ankle);
    return boot;
  }
  function arm(side: Side) {
    const sign = side === 'L' ? 1 : -1;
    const a = `arm${side}` as const,
      b = `forearm${side}` as const,
      c = `hand${side}` as const;
    const shoulder = child('chest', a).addScaledVector(chestAxis, body.shoulderLift);
    const cue = C.sprintArm;
    const forward =
      (0.5 - 0.5 * sign * cos(phase - cue.phaseLag)) * moving +
      (sign < 0 ? start * 0.74 + line * 0.97 : line * 0.05);
    const straightDrive =
      stance?.arms === undefined
        ? sprint
        : Math.min(1, Math.max(0, stance.arms - (side === 'L' ? 1 : 0)));
    const drive = turnArmSwing(straightDrive, side === 'L', bend);
    const tuck = (1 - drive) * moving;
    // At the two reversals the hand follows the elbow instead of rotating
    // the whole arm as one rigid lever. Preserve the exact brow contact.
    const recoil = sign * sin(phase - cue.phaseLag) * moving * (1 - tuck);
    const upper =
      body.elbowLead * recoil +
      mix(mix(-1.85 - 0.24 * sprint, 0.36 + 0.17 * sprint, forward), -1.82, tuck);
    const lower =
      -body.wristLag * recoil + mix(-1.42 - 0.27 * sprint, 2.18 + 0.16 * sprint, forward);
    const upperLength = offset(a, b).length(),
      lowerLength = offset(b, c).length();
    const elbow = shoulder
      .clone()
      .addScaledVector(
        unit(vec(sign * (0.36 + 0.12 * sprint), -cos(upper), sin(upper))),
        upperLength
      );
    const reach = vec(-sign * 0.38 * forward, -cos(lower), sin(lower)).normalize();
    // The wrist follows the waist as the torso banks and the pelvis shifts.
    const rest = vec(sign * 0.056, 0.124, -0.151 + sign * 0.017)
      .applyQuaternion(bones.waist.q)
      .add(hip);
    const folded = hinge(shoulder, rest, vec(sign, 0.42, -0.33), upperLength, lowerLength);
    const swing = elbow
      .clone()
      .sub(shoulder)
      .normalize()
      .lerp(folded.clone().sub(shoulder).normalize(), tuck)
      .normalize();
    elbow.copy(shoulder).addScaledVector(swing, upperLength);
    reach.lerp(rest.sub(folded).normalize(), tuck).normalize();
    // The driving palm passes the centre of the brow at the apex. Solve
    // the two links to the wrist, then blend directions, never bone lengths.
    const u = Math.max(0, (forward - cue.gatherAt) / (1 - cue.gatherAt));
    const gather = drive * (1 - fall) * u * u * (2 - u);
    const palmAxis = vec(...cue.handAxis);
    palmAxis.x *= sign;
    palmAxis.normalize();
    if (gather > 0) {
      const target = vec(0, cue.browHeight, cue.browLead)
        .add(bones.head.origin)
        .addScaledVector(palmAxis, -cue.palm);
      const pole = vec(...cue.elbowPole);
      pole.x *= sign;
      const leadElbow = hinge(shoulder, target, pole, upperLength, lowerLength);
      const raising = swing.lerp(unit(leadElbow.clone().sub(shoulder)), gather).normalize();
      elbow.copy(shoulder).addScaledVector(raising, upperLength);
      reach.lerp(unit(target.sub(leadElbow)), gather).normalize();
    }
    if (trip > 0 && fall < 0.75) {
      // Arms throw wide and forward during the stumble right before hitting the ice.
      const flail = trip * (1 - fall);
      const target = vec(sign * 0.54, 0.48, 0.56);
      const joint = hinge(shoulder, target, vec(sign, 0.35, -0.45), upperLength, lowerLength);
      swing.lerp(unit(joint.clone().sub(shoulder)), flail).normalize();
      elbow.copy(shoulder).addScaledVector(swing, upperLength);
      reach.lerp(unit(target.sub(joint)), flail).normalize();
    }
    if (fall > 0) {
      // Brace on the inside glove and keep the free arm clear of the skating line.
      const target = side === 'L' ? vec(0.62, 0.055, 0.62) : vec(0.04, 0.2, 0.55);
      const joint = hinge(shoulder, target, vec(sign, 0.1, -0.65), upperLength, lowerLength);
      swing.lerp(unit(joint.clone().sub(shoulder)), fall).normalize();
      elbow.copy(shoulder).addScaledVector(swing, upperLength);
      reach.lerp(unit(target.sub(joint)), fall).normalize();
    }
    if (wait + coast > 0) {
      const cheer = stance?.celebrate && side === 'R';
      const upperDir = unit(vec(sign * 0.26, -1, 0.15));
      const lowerDir = unit(vec(sign * 0.12, -0.95, 0.32));
      if (cheer) {
        upperDir.lerp(unit(vec(sign * 0.83, 0.56, 0.12)), coast).normalize();
        lowerDir.lerp(unit(vec(0.02, 1, 0.25)), coast).normalize();
      }
      swing.lerp(upperDir, wait + coast).normalize();
      elbow.copy(shoulder).addScaledVector(swing, upperLength);
      reach.lerp(lowerDir, wait + coast).normalize();
    }
    const wrist = elbow.clone().addScaledVector(reach, lowerLength);
    // Resolve the swing in the sagittal plane, avoiding quaternion flips when
    // the forward hand is raised past the shoulder.
    const orient = (name: Joint, tip: Joint, pos: Vector3, dir: Vector3, angle: number) => {
      const down = vec(0, -1, 0);
      const q0 = new Quaternion().setFromUnitVectors(unit(offset(name, tip)), down);
      const turn = rotation(-angle);
      const q = new Quaternion().setFromUnitVectors(down.applyQuaternion(turn), dir);
      pivot(name, pos, q.multiply(turn).multiply(q0));
    };
    orient(a, b, shoulder, unit(elbow.clone().sub(shoulder)), upper);
    const elbowAngle = mix(
      mix(lower, 0.45, tuck),
      stance?.celebrate && side === 'R' ? 2.8 : 0.3,
      coast
    );
    orient(b, c, elbow, reach, elbowAngle);
    const handDir = reach
      .clone()
      .lerp(vec(-sign * 0.21, 0.19, 1), 0.26 * (1 - tuck) * forward)
      .lerp(vec(-sign * 0.95, -0.16, -0.25), tuck * 0.65)
      .normalize();
    handDir.applyAxisAngle(vec(1, 0, 0), body.handFlex * recoil);
    handDir.lerp(palmAxis, gather).normalize();
    if (fall > 0) handDir.lerp(vec(0, 0, 1), fall).normalize();
    orient(c, `finger${side}`, wrist, handDir, elbowAngle);
  }
  arm('L');
  arm('R');
  return { bones, left: leg('L'), right: leg('R'), cameraX };
}
