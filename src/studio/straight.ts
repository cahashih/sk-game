import { STUDIO as C } from '../config/studioMotion';

const S = C.straight;
const turn = 2 * Math.PI;
type Path = readonly (readonly [number, number, number])[];

// Cubic Hermite interpolation in phase space. A tangent is part of the
// choreography: the foot must not stop at each key or snap at touchdown.
function sample(path: Path, phase: number) {
  let i = 1;
  while (i < path.length - 1 && path[i][0] < phase) i++;
  const [a, x, dx] = path[i - 1];
  const [b, y, dy] = path[i];
  const width = b - a;
  const u = (phase - a) / width;
  const m = (y - x) / width;
  const c = 3 * m - 2 * dx - dy;
  const d = dx + dy - 2 * m;
  return { value: x + width * u * (dx + u * (c + u * d)), slope: dx + u * (2 * c + 3 * u * d) };
}

export function smooth(t: number) {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

/** Positive towards the left skate, slightly behind the pelvis. */
export function torsoTransfer(cycle: number) {
  return Math.sin(turn * (cycle + S.swayLead - C.upperBody.transferLag));
}

export function straightPelvis(cycle: number, sprint: number) {
  const phase = turn * (cycle + S.swayLead);
  const amplitude = S.sway + (S.sprintSway - S.sway) * sprint;
  return {
    x: amplitude * Math.sin(phase),
    dx: turn * amplitude * Math.cos(phase),
    y: S.rideHeight + S.lift * Math.cos(2 * turn * (cycle - S.highPoint)),
  };
}

export function straightFoot(
  phase: number,
  sign: number,
  pelvis: ReturnType<typeof straightPelvis>,
  sprint: number,
  recovery: number
) {
  const lateral = sample(S.offset, phase);
  const longitudinal = sample(S.foreAft, phase);
  const width = 1 - S.sprintNarrowing * sprint;
  const length = 1 + S.sprintReach * sprint;
  const drive = smooth((phase - C.glideEnd) / (C.contactEnd - C.glideEnd));
  const folded =
    recovery < S.returnPeak
      ? smooth(recovery / S.returnPeak)
      : smooth((1 - recovery) / (1 - S.returnPeak));
  const pitch = S.toeDown * folded;

  // Aim along the ice path during stance. During recovery the blade can
  // turn freely, then matches the tangent again as it takes the load.
  const forward = C.speed.glide + sprint * (C.speed.sprint - C.speed.glide);
  const rate = C.rates.glide + sprint * (C.rates.sprint - C.rates.glide);
  const tangent = Math.atan2(
    pelvis.dx + sign * width * lateral.slope,
    forward / rate + length * longitudinal.slope
  );
  const yaw = tangent + (sign * S.freeYaw - tangent) * folded;
  const onEdge = S.outerEdge + (S.innerEdge - S.outerEdge) * drive;
  const edge = sign * (onEdge + (S.outerEdge - onEdge) * smooth(recovery));
  const knee = S.kneeGlide + (S.kneeDrive - S.kneeGlide) * drive * (1 - smooth(recovery));
  return {
    // At touchdown offset is zero. The new skate is already underneath
    // the pelvis while the old skate completes the last part of the push.
    x: pelvis.x + sign * width * lateral.value,
    y: C.bladeFront * Math.sin(pitch) + S.toeGap * folded,
    z: longitudinal.value * length,
    yaw,
    edge,
    pitch,
    knee: sign * (knee + (S.kneeReturn - knee) * folded),
  };
}
