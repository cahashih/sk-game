import { ENDURANCE } from '../config/endurance';
import { SKATING_POSE, STRIDE } from '../config/animation';
import { RACE_MODEL as M } from '../config/raceModel';
import { RUN_UP } from '../config/raceControl';
import { STUDIO } from '../config/studioMotion';
import { smooth } from '../studio/straight';
import { sampleStride } from '../studio/stride';
import type { StridePose } from './skaterAnimation';

/** No separate time source. Replays seek directly into the same animation as live skating. */
export function raceStride(
  pose: StridePose,
  distance: number,
  remaining: number,
  fixedBlade = false
) {
  const coast = smooth(pose.coast ?? 0);
  const line = (1 - smooth(remaining / SKATING_POSE.finishReachM)) * (1 - coast);
  const start = (1 - smooth(distance / STRIDE.releaseDistance)) * (1 - coast - line);
  const moving = 1 - start - line - coast;
  const launch = 1 - smooth(distance / STRIDE.launchDistance);
  const finalSprint = pose.stayer ? 0 : 1 - smooth(remaining / M.finishSprintM);
  const power = Math.max(launch, finalSprint, Math.min(1, pose.effort));
  const bend = pose.turn * moving;
  const sprint = power * (1 - bend) * (1 - coast);
  const frame = sampleStride(pose.cycle, bend, sprint, {
    run: moving * (1 - smooth(distance / RUN_UP.length)),
    arms: pose.arms,
    fall: pose.fall,
    trip: pose.trip,
    fixedBlade,
    bank: -pose.lean * moving,
    start,
    line,
    coast,
    ready: pose.settle ?? 1,
    celebrate: !!pose.won,
    fatigue: pose.stayer ? ENDURANCE.fatiguePitch * (pose.fatigue ?? 0) * moving : 0,
    load:
      M.breath * (pose.breath ?? 0) * (start + coast + (pose.fatigue ?? 0) * moving) -
      M.impulse * pose.impulse * moving,
  });
  // When both feet touch, it is the trailing skate that is finishing its push.
  const right = pose.cycle < STUDIO.contactEnd - 0.5 || pose.cycle >= STUDIO.contactEnd;
  const support = right ? frame.right : frame.left;
  const local = (pose.cycle + (right ? 0.5 : 0)) % 1;
  const drive =
    (1 - (pose.fall ?? 0)) *
    moving *
    smooth((local - STUDIO.glideEnd) / (STUDIO.contactEnd - STUDIO.glideEnd));
  return { frame, support, side: right ? 1 : -1, drive };
}
