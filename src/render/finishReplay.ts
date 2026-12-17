import { BROADCAST as B } from '../config/animation';
import type { RaceSimulationState } from '../types/domain';
import type { StridePose } from './skaterAnimation';

export type RecordedPoses = ReadonlyMap<string, StridePose>;
export interface FinishFrame {
  state: RaceSimulationState;
  poses: RecordedPoses;
}

function blendFrame(a: FinishFrame, b: FinishFrame, time: number): FinishFrame {
  const t = (time - a.state.raceClockSec) / (b.state.raceClockSec - a.state.raceClockSec);
  const mix = (x: number, y: number) => x + (y - x) * t;
  const lap = a.state.geometry.lapLengthM;
  const poses = new Map<string, StridePose>();
  const skaters = a.state.skaters.map((sk, i) => {
    const next = b.state.skaters[i];
    const p = a.poses.get(sk.id),
      q = b.poses.get(sk.id);
    if (p && q) {
      const delta = q.cycle - p.cycle;
      poses.set(sk.id, {
        ...p,
        cycle: (1 + p.cycle + (delta - Math.round(delta)) * t) % 1,
        turn: mix(p.turn, q.turn),
        lean: mix(p.lean, q.lean),
        effort: mix(p.effort, q.effort),
        tuck: mix(p.tuck, q.tuck),
        arms: p.arms !== undefined && q.arms !== undefined ? mix(p.arms, q.arms) : p.arms,
        fall: mix(p.fall ?? 0, q.fall ?? 0),
        impulse: mix(p.impulse, q.impulse),
        breath: mix(p.breath ?? 0, q.breath ?? 0),
      });
    }
    const ds = next.sAlongOval - sk.sAlongOval;
    return {
      ...sk,
      sAlongOval: (lap + sk.sAlongOval + (ds - lap * Math.round(ds / lap)) * t) % lap,
      distanceM: mix(sk.distanceM, next.distanceM),
      speedMs: mix(sk.speedMs, next.speedMs),
      lateralOffsetM: mix(sk.lateralOffsetM, next.lateralOffsetM),
    };
  });
  return { state: { ...a.state, skaters, raceClockSec: time }, poses };
}

/** Bounded, per-attempt recording of the last straight. The simulation owns
 * immutable snapshots. No inputs, events or store actions are played back. */
export class FinishReplay {
  private frames: FinishFrame[] = [];
  private sealed = false;
  get duration() {
    return this.frames.length > 1
      ? this.frames.at(-1)!.state.raceClockSec - this.frames[0].state.raceClockSec
      : 0;
  }
  /** A range input rounds its decimal value, while duration is a difference
   * of two clocks. Align the last nanosecond with the exact final frame. */
  seekTime(seconds: number): number {
    const end = this.duration;
    return seconds >= end - 1e-9 ? end : Math.max(0, seconds);
  }
  capture(state: RaceSimulationState, poses: RecordedPoses) {
    if (this.sealed || !['running', 'photofinish', 'finished'].includes(state.phase)) return;
    const player = state.skaters.find((sk) => sk.isPlayer);
    if (!player || player.targetDistanceM - player.distanceM > B.replayStartM) return;
    const last = this.frames.at(-1);
    const dt = state.raceClockSec - (last?.state.raceClockSec ?? 0);
    const final = state.phase === 'finished';
    if (last && (dt < 0 || (!final && dt < B.replayStepSec))) return;
    this.sealed = final;
    // The clock rounds to hundredths. At high refresh rates the finish may
    // share the preceding timestamp. Keep the line crossing, without a zero-length interval.
    if (last && dt === 0) this.frames.pop();
    const skaters = state.skaters.map((sk, i) => {
      const prev = last?.state.skaters[i];
      // Scoring estimates remaining finish times and parks all competitors
      // at the line. Continue their observed trajectories for this last sample.
      if (prev && !sk.isPlayer && (this.sealed || prev.finishTimeSec != null)) {
        const ds = prev.speedMs * dt;
        return {
          ...prev,
          distanceM: prev.distanceM + ds,
          sAlongOval: (prev.sAlongOval + ds) % state.geometry.lapLengthM,
        };
      }
      return sk;
    });
    this.frames.push({
      state: { ...state, phase: 'running', events: [], skaters },
      poses: new Map(poses),
    });
    while (this.duration > B.replaySec) this.frames.shift();
  }
  at(seconds: number): FinishFrame {
    const first = this.frames[0];
    if (!first) throw new Error('Empty finish recording');
    if (seconds <= 0) return first;
    const time = first.state.raceClockSec + seconds;
    let lo = 0,
      hi = this.frames.length - 1;
    if (time >= this.frames[hi].state.raceClockSec) return this.frames[hi];
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.frames[mid].state.raceClockSec <= time) lo = mid;
      else hi = mid;
    }
    return blendFrame(this.frames[lo], this.frames[hi], time);
  }
}
