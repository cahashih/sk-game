import { BOOST_BURST_SEC, SKATING_POSE, STRIDE } from '../config/animation';
import type { RacePhase, RaceSkaterState } from '../types/domain';

export function isPreStart(phase: RacePhase): boolean {
  return phase === 'countdown' || phase === 'marks' || phase === 'ready' || phase === 'hold';
}

export function strideRate(skater: RaceSkaterState): number {
  const launch = Math.max(0, 1 - skater.distanceM / STRIDE.launchDistance);
  const cruising = Math.max(STRIDE.minHz, skater.cadenceRpm / 60 + skater.speedMs * STRIDE.speedGain);
  return Math.min(STRIDE.maxHz, cruising + launch * (STRIDE.launchHz - cruising));
}

export interface StridePose {
  cycle: number;
  burst: boolean;
  lean: number;
  turn: number;
  tuck: number;
  effort: number;
  impulse: number;
}

interface Motion {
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
    rhythmPhase?: number
  ): StridePose {
    let m = this.motion.get(skater.id);
    if (!m || now < m.time || isPreStart(phase)) {
      m = {
        time: now,
        cycle: rhythmPhase === undefined ? 0 : (rhythmPhase + STRIDE.pushOffset) % 1,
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
    const follow = 1 - Math.exp(-STRIDE.leanRate * dt);
    m.rate += (strideRate(skater) - m.rate) * follow;
    const racing = phase === 'running' || phase === 'photofinish';
    if (racing && skater.speedMs > 0) {
      let hz = m.rate;
      if (rhythmPhase !== undefined && dt > 0) {
        // Phase lock with a rate limit: no reversal or jump on rhythm/pace changes.
        const target = rhythmPhase + STRIDE.pushOffset;
        const cadence = skater.cadenceRpm / 60;
        const delta = target - m.cycle - cadence * dt;
        const correction = (delta - Math.round(delta)) * STRIDE.syncGain;
        hz = cadence + Math.max(-STRIDE.maxCorrectionHz, Math.min(STRIDE.maxCorrectionHz, correction));
      }
      m.cycle = (m.cycle + dt * Math.min(STRIDE.maxHz, Math.max(STRIDE.minHz, hz))) % 1;
    }
    m.turn += (Number(curve && racing) - m.turn) * follow;
    m.tuck += (Number(skater.inDraft || m.pace === 'eco') - m.tuck) * follow;
    m.effort += (Number(m.pace === 'spurt') - m.effort) * follow;
    m.impulse = pushed ? 1 : m.impulse * Math.exp(-SKATING_POSE.pushDecay * dt);
    return {
      cycle: m.cycle,
      burst: m.pace === 'spurt' && now - m.since < BOOST_BURST_SEC,
      lean: -m.turn * (SKATING_POSE.turnBank + STRIDE.rollRad * Math.sin(m.cycle * Math.PI * 2)),
      turn: m.turn,
      tuck: m.tuck,
      impulse: m.impulse,
      effort:
        m.effort + (m.pace === 'spurt' ? Math.exp(-(now - m.since) * SKATING_POSE.burstDecay) : 0),
    };
  }
}
