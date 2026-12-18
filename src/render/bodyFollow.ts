import { BROADCAST, LUNGE_DISTANCE_M, SKATING_POSE } from '../config/animation';
import { RUN_UP } from '../config/raceControl';
import { smooth, straightPelvis, torsoTransfer } from '../studio/straight';
import type { StridePose } from './skaterAnimation';

const follow = BROADCAST.bodyFollow;

/** Signed metres towards the left skate. Sample the live phase, never a camera timer. */
export function bodyFollowOffset(
  pose: StridePose,
  metres: number,
  remaining: number,
  model: boolean,
  viewportMetres: number
) {
  const fade = smooth(metres / RUN_UP.length) *
    smooth((remaining - LUNGE_DISTANCE_M) / follow.leadOutM) *
    (1 - pose.turn) * (1 - (pose.fall ?? 0)) * (1 - (pose.coast ?? 0));
  if (!fade || viewportMetres <= 0) return 0;
  const hips = model
    ? straightPelvis(pose.cycle, Math.min(1, pose.effort)).x
    : Math.cos(2 * Math.PI * pose.cycle - 0.46) * SKATING_POSE.transfer;
  const shoulders = model ? torsoTransfer(pose.cycle) : Math.cos(2 * Math.PI * pose.cycle);
  const reach = (hips + shoulders * follow.shoulderTravelM) * follow.gain;
  const limit = viewportMetres * follow.maxWidth;
  return fade * limit * Math.tanh(reach / limit);
}
