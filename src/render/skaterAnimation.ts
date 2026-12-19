import { BOOST_BURST_SEC, SKATING_POSE, STRIDE } from '../config/animation';
import { ENDURANCE } from '../config/endurance';
import { MOTION, PACK_STYLES, TECHNIQUES, type Technique } from '../config/skatingMotion';
import { POWER, RUN_UP, TURN } from '../config/raceControl';
import type { DistanceId, RacePhase, RaceSkaterState } from '../types/domain';

function ramp(t: number) {
  const u = Math.min(1, Math.max(0, t));
  return u * u * (3 - 2 * u);
}

/** Power demand before cornering. 0 = back, 1 = right arm, 2 = both. */
export function armDrive(distance: DistanceId, metres: number, power: number, bend: number) {
  if (distance === '500m') return 2;
  const launch = 1 - ramp(metres / POWER.launchArmsM);
  const inside = ramp((power - POWER.armRelease) / (POWER.bothArms - POWER.armRelease));
  const outside =
    distance === '1000m'
      ? 1
      : Math.max(bend, ramp((power - POWER.eco) / (POWER.outsideArm - POWER.eco)));
  return Math.max(2 * launch, outside + inside, distance === '1000m' ? 1 + launch : 0);
}

/** Use the already smoothed bank transition, including replay and AI poses.
 * The left wrist settles before the apex and the right arm stays free. */
export function turnArmSwing(drive: number, left: boolean, turn: number) {
  const blend = ramp(turn / MOTION.armSettleTurn);
  return drive + (Number(!left) - drive) * blend;
}

export function fallPose(remaining: number) {
  return ramp((TURN.fallSec - remaining) / TURN.dropSec) * ramp(remaining / TURN.riseSec);
}

/** Brief "blade-clip / leg tangle" spike during the opening fraction of a fall. */
export function tripPose(remaining: number) {
  if (remaining <= 0 || remaining >= TURN.fallSec) return 0;
  const elapsed = TURN.fallSec - remaining;
  const peak = TURN.tripSec * 0.45;
  const end = TURN.tripSec + 0.16;
  if (elapsed >= end) return 0;
  if (elapsed <= peak) return ramp(elapsed / Math.max(0.05, peak));
  return 1 - ramp((elapsed - peak) / Math.max(0.05, end - peak));
}

export function isPreStart(phase: RacePhase): boolean {
  return phase === 'countdown' || phase === 'marks' || phase === 'ready' || phase === 'hold';
}

export function strideRate(skater: RaceSkaterState): number {
  const launch = Math.max(0, 1 - skater.distanceM / STRIDE.launchDistance);
  const cruising = Math.max(
    STRIDE.minHz,
    skater.cadenceRpm / 60 + skater.speedMs * STRIDE.speedGain
  );
  return Math.min(STRIDE.maxHz, cruising + launch * (STRIDE.launchHz - cruising));
}

export function bankAngle(speedMs: number, radiusM: number) {
  return Math.min(MOTION.maxBank, Math.atan2(speedMs ** 2, MOTION.gravity * Math.max(1, radiusM)));
}

export function ridingStyle(skater: RaceSkaterState): Technique {
  if (skater.isPlayer || skater.isGhost) return 'allround';
  const slot = Number(skater.id.split('_').at(-1)) || 1;
  return PACK_STYLES[slot % PACK_STYLES.length];
}

export interface StridePose {
  fixedBlade?: boolean;
  arms?: number;
  fall?: number;
  trip?: number;
  boosting?: boolean;
  supportSide?: number;
  style?: Technique;
  fatigue?: number;
  breath?: number;
  speed?: number;
  frequency?: number;
  settle?: number;
  coast?: number;
  won?: boolean;
  women?: boolean;
  faceId?: number;
  stayer?: boolean;
  ice?: boolean;
  cycle: number;
  burst: boolean;
  lean: number;
  turn: number;
  tuck: number;
  effort: number;
  impulse: number;
}

interface Motion {
  arms: number;
  fatigue: number;
  bank: number;
  breathing: number;
  style: Technique;
  settle: number;
  time: number;
  cycle: number;
  pace: RaceSkaterState['paceMode'];
  since: number;
  turn: number;
  tuck: number;
  rate: number;
  effort: number;
  impulse: number;
}

/** Integrate cadence instead of multiplying the entire elapsed time by a changing rate. */
export class SkaterAnimation {
  private readonly motion = new Map<string, Motion>();

  reset(): void {
    this.motion.clear();
  }

  advance(
    skater: RaceSkaterState,
    phase: RacePhase,
    curve: boolean,
    now: number,
    pushed = false,
    rhythmPhase?: number,
    radiusM = 25,
    distance?: DistanceId,
    power: number = POWER[skater.paceMode],
    fallRemaining = 0
  ): StridePose {
    const long = skater.deliveredPower !== undefined;
    power = skater.deliveredPower ?? power;
    // Both arms rest on the back at steady distance pace.
    const steady = skater.steadyPower ?? POWER.cruise;
    const action = long ? POWER.eco + (POWER.spurt - POWER.eco) * ramp(
      (power - steady) / Math.max(ENDURANCE.driveSpan, POWER.spurt - steady)) : power;
    let m = this.motion.get(skater.id);
    if (!m || now < m.time) {
      const style = ridingStyle(skater);
      m = {
        arms: distance ? armDrive(distance, skater.distanceM, action, Number(curve)) : 2,
        style,
        fatigue: 0,
        breathing: 0,
        bank: 0,
        settle: 0,
        time: now,
        cycle:
          rhythmPhase === undefined
            ? PACK_STYLES.indexOf(style) * 0.193
            : (rhythmPhase + STRIDE.pushOffset) % 1,
        pace: skater.paceMode,
        since: now,
        turn: 0,
        tuck: 0,
        rate: strideRate(skater),
        effort: 0,
        impulse: 0,
      };
      this.motion.set(skater.id, m);
    }
    const dt = now - m.time;
    m.time = now;
    if (m.pace !== skater.paceMode) {
      m.pace = skater.paceMode;
      m.since = now;
    }
    if (isPreStart(phase)) {
      m.since = now;
      m.impulse = 0;
      m.turn = 0;
      if (rhythmPhase !== undefined) m.cycle = (rhythmPhase + STRIDE.pushOffset) % 1;
    }
    const follow = 1 - Math.exp(-STRIDE.leanRate * dt);
    m.rate += (strideRate(skater) - m.rate) * follow;
    const racing = phase === 'running' || phase === 'photofinish';
    const strain = Math.max(1 - (skater.staminaPct ?? 100) / 100, Math.min(1, (skater.lactatePct - 24) / 76));
    m.fatigue += (strain - m.fatigue) * (1 - Math.exp(-MOTION.fatigueResponse * dt));
    m.breathing =
      (m.breathing + dt * (0.34 + 0.42 * m.fatigue + Math.max(0, skater.heartRateBpm - 95) / 310)) %
      1;
    m.settle +=
      (Number(phase === 'ready' || phase === 'hold' || racing) - m.settle) *
      (1 - Math.exp((-4 * dt) / MOTION.settlingSec));
    let hz = m.rate * TECHNIQUES[m.style].cadence;
    if (racing && skater.speedMs > 0 && fallRemaining <= 0) {
      if (rhythmPhase !== undefined && dt > 0) {
        // Phase lock with a rate limit: no reversal or jump on rhythm/pace changes.
        const target = rhythmPhase + STRIDE.pushOffset;
        const cadence = skater.cadenceRpm / 60;
        const delta = target - m.cycle - cadence * dt;
        const correction = (delta - Math.round(delta)) * STRIDE.syncGain;
        hz =
          cadence + Math.max(-STRIDE.maxCorrectionHz, Math.min(STRIDE.maxCorrectionHz, correction));
      }
      hz = Math.min(STRIDE.maxHz, Math.max(STRIDE.minHz, hz));
      if (distance) hz += (RUN_UP.hz - hz) * (1 - ramp(skater.distanceM / RUN_UP.length));
      m.cycle = (m.cycle + dt * hz) % 1;
    }
    m.turn += (Number(curve && racing) - m.turn) * follow;
    m.bank +=
      (bankAngle(skater.speedMs, radiusM) - m.bank) * (1 - Math.exp(-MOTION.bankResponse * dt));
    if (distance) {
      const target = armDrive(distance, skater.distanceM, action, m.turn);
      m.arms += (target - m.arms) * (1 - Math.exp(-POWER.armResponse * dt));
    }
    const tuck = distance ? m.arms < 1 : m.pace !== 'spurt' && (skater.inDraft || m.pace === 'eco');
    m.tuck += (Number(tuck) - m.tuck) * (1 - Math.exp(-MOTION.maxTuckRate * dt));
    m.effort += ((long ? ramp((action - ENDURANCE.fullSwing) / (POWER.spurt - ENDURANCE.fullSwing)) : Number(m.pace === 'spurt')) - m.effort) * follow;
    m.impulse = pushed ? 1 : m.impulse * Math.exp(-SKATING_POSE.pushDecay * dt);
    return {
      stayer: long,
      faceId: skater.faceId,
      arms: distance ? m.arms : undefined,
      fall: fallPose(fallRemaining),
      trip: tripPose(fallRemaining),
      boosting: Boolean(skater.boosting),
      cycle: m.cycle,
      settle: m.settle,
      style: m.style,
      speed: skater.speedMs,
      frequency: hz,
      breath: Math.sin(m.breathing * Math.PI * 2),
      fatigue: m.fatigue,
      burst:
        Boolean(skater.boosting) ||
        ((!long || action >= POWER.bothArms) && m.pace === 'spurt' && now - m.since < BOOST_BURST_SEC),
      lean: -m.turn * (m.bank * (1 + STRIDE.rollRad * Math.sin(m.cycle * Math.PI * 2))),
      turn: m.turn,
      tuck: m.tuck,
      impulse: m.impulse,
      effort:
        m.effort +
        (skater.boosting ? 0.55 : 0) +
        (!long && m.pace === 'spurt' ? Math.exp(-(now - m.since) * SKATING_POSE.burstDecay) : 0),
    };
  }
}
