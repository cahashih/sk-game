import { PACE_MODE_CONFIG, RHYTHM_MISS_LACTATE_PENALTY } from '../config/balance';
import { POWER, TURN } from '../config/raceControl';
import type {
  PaceMode,
  RaceSimulationState,
  RaceSkaterState,
  TrackGeometry,
} from '../types/domain';
import { roundToCentisecond, type RaceStep, type SkaterRuntimeMeta } from './raceRuntime';
import { getOvalSegmentAtS } from './trackGeometry';

export function normalizePower(pct: number) {
  return Number.isFinite(pct) ? Math.min(POWER.spurt, Math.max(POWER.min, pct)) : POWER.cruise;
}

// The recovery button already selects 45%. Keep four distinct shortcuts even
// when the recommended output drops below cruise during exhaustion.
export function cruisePreset(steady?: number) {
  return steady && steady > POWER.eco && steady < POWER.spurt ? steady : POWER.cruise;
}

export function powerMode(pct: number): PaceMode {
  if (pct < (POWER.eco + POWER.cruise) / 2) return 'eco';
  return pct < (POWER.cruise + POWER.spurt) / 2 ? 'cruise' : 'spurt';
}

/** Keep speed, heart rate and fatigue continuous even when crossing a preset. */
export function powerOutput(pct: number) {
  const p = normalizePower(pct);
  const { eco, cruise, spurt } = PACE_MODE_CONFIG;
  const low = p <= POWER.eco;
  const high = p > POWER.cruise;
  const a = low ? POWER.low : high ? cruise : eco;
  const b = low ? eco : high ? spurt : cruise;
  const min = low ? POWER.min : high ? POWER.cruise : POWER.eco;
  const max = low ? POWER.eco : high ? POWER.spurt : POWER.cruise;
  const t = (p - min) / (max - min);
  const mix = (x: number, y: number) => x + (y - x) * t;
  return {
    powerMult: mix(a.powerMult, b.powerMult),
    lactateRatePerSec: mix(a.lactateRatePerSec, high ? POWER.maxLactateRate : b.lactateRatePerSec),
    targetHrBpm: mix(a.targetHrBpm, b.targetHrBpm),
  };
}

// A straight ends at half a lap or at the seam. Use canonical metres, including
// the outer stagger, so crossing the finish can never score a missed turn.
function runway(geometry: TrackGeometry, s: number, rt: SkaterRuntimeMeta) {
  const segment = getOvalSegmentAtS(geometry, s);
  if (segment !== 'home_straight' && segment !== 'crossover_straight') return Infinity;
  const gap = (segment === 'home_straight' ? geometry.lapLengthM : geometry.lapLengthM / 2) - s;
  if (
    rt.canonicalTotalS - rt.coveredCanonicalS <= gap + 1e-5 ||
    rt.coveredCanonicalS + gap < TURN.minRunwayM
  )
    return Infinity;
  return gap;
}

export function turnETA(geometry: TrackGeometry, sk: RaceSkaterState, rt: SkaterRuntimeMeta) {
  return runway(geometry, sk.sAlongOval, rt) / Math.max(TURN.minSpeed, sk.speedMs);
}

export function readControl(
  geometry: TrackGeometry,
  sk: RaceSkaterState,
  rt: SkaterRuntimeMeta,
  clock: number,
  bonus: number,
  powerPct: number
): NonNullable<RaceSimulationState['control']> {
  const starting = clock < POWER.launchSec && rt.launchTaps < POWER.launchTaps;
  const seconds = turnETA(geometry, sk, rt);
  const turn =
    rt.fallRemaining > 0
      ? 'fall'
      : rt.turnLocked
        ? 'locked'
        : starting || seconds > TURN.previewSec
          ? 'idle'
          : seconds <= TURN.enterSec + TURN.coachTimeScale * bonus
            ? 'open'
            : 'approach';
  return {
    powerPct,
    starting,
    taps: rt.launchTaps,
    turn,
    seconds: Number.isFinite(seconds) ? seconds : 0,
    fallRemaining: rt.fallRemaining,
    boosting: rt.boosting,
    boostHeat: rt.boostHeat,
  };
}

/** Consume an edge once, against the gate actually shown on the previous frame. */
export function pressAction(step: RaceStep, sk: RaceSkaterState): number {
  const rt = step.runtime[sk.id];
  const control = step.state.control;
  const timeSec = roundToCentisecond(step.exactClockSec);
  const emit = (type: 'push_miss' | 'push_good' | 'push_perfect' | 'turn_enter') =>
    step.events.push({ type, skaterId: sk.id, timeSec });

  if (control?.starting) {
    const gap = step.exactClockSec - rt.lastPushClockSec;
    if (rt.launchTaps > 0 && gap < POWER.tapIntervalSec) {
      emit('push_miss');
      return RHYTHM_MISS_LACTATE_PENALTY;
    }
    rt.lastPushClockSec = step.exactClockSec;
    rt.launchTaps++;
    sk.speedMs += POWER.tapGainMs;
    emit(rt.launchTaps === POWER.launchTaps ? 'push_perfect' : 'push_good');
  } else if (control && !rt.turnLocked && rt.fallRemaining <= 0) {
    // Holding a key or hammering the action ahead of a bend cannot pre-book the turn.
    const gap = step.exactClockSec - rt.lastPushClockSec;
    rt.lastPushClockSec = step.exactClockSec;
    const early = control.turn === 'approach' && control.seconds <= TURN.earlySec;
    if ((control.turn === 'open' || early) && gap >= TURN.retrySec) {
      rt.turnLocked = true;
      sk.turnLine = early ? 'cut' : control.seconds < TURN.lateSec ? 'wide' : 'clean';
      sk.turnFeedbackSec = control.seconds + TURN.feedbackSec;
      emit('turn_enter');
    } else if (control.turn === 'approach' || gap < TURN.retrySec) {
      emit('push_miss');
      if (gap < TURN.retrySec && step.exactClockSec > POWER.launchSec)
        return RHYTHM_MISS_LACTATE_PENALTY;
    }
  }
  return 0;
}

export function triggerEpicFall(
  step: RaceStep,
  sk: RaceSkaterState,
  rt: SkaterRuntimeMeta,
  cause: 'trip' | 'knockdown',
  inheritedSpeedMs = 0
) {
  rt.fallRemaining = TURN.fallSec;
  rt.fallCause = cause;
  rt.boosting = false;
  rt.boostHeat = 0;
  rt.turnLocked = false;
  rt.missedTurn = false;
  sk.speedMs = Math.max(sk.speedMs * TURN.retainedSpeed, inheritedSpeedMs);
  sk.stumbleTimerSec = Math.max(sk.stumbleTimerSec, TURN.tripSec);
  sk.fallRemaining = rt.fallRemaining;
  sk.fallCause = cause;
  sk.boosting = false;
  sk.boostHeat = 0;
  step.events.push({
    type: cause === 'knockdown' ? 'skater_knockdown' : 'turn_fall',
    skaterId: sk.id,
    timeSec: roundToCentisecond(step.exactClockSec),
    detail: cause,
  });
}

export function crossTurn(step: RaceStep, sk: RaceSkaterState, nextS: number) {
  const rt = step.runtime[sk.id];
  const geometry = step.state.geometry;
  if (!Number.isFinite(runway(geometry, sk.sAlongOval, rt))) return;
  const next = getOvalSegmentAtS(geometry, nextS);
  if (next !== 'curve1' && next !== 'curve2') return;
  if (!rt.turnLocked) {
    // Missing the turn gate no longer causes an automatic fall: the athlete carries
    // momentum wide onto a longer outer arc and loses a touch of entry speed.
    sk.turnLine = 'wide';
    rt.missedTurn = true;
    sk.speedMs *= TURN.missedWideSpeed;
    sk.turnFeedbackSec = TURN.feedbackSec * 1.5;
    step.events.push({
      type: 'push_miss',
      skaterId: sk.id,
      timeSec: roundToCentisecond(step.exactClockSec),
      detail: 'wide_turn',
    });
  } else if (sk.turnLine === 'cut') {
    // Correcting a cut costs speed even though the path was shorter.
    sk.speedMs *= TURN.cutSpeed;
    sk.stumbleTimerSec = Math.max(sk.stumbleTimerSec, TURN.cutDuration);
  }
  rt.turnLocked = false;
}
