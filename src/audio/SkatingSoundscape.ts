import { SKATING_POSE } from '../config/animation';
import { MIX } from '../config/raceSound';
import { skateCues, type SkateSamples } from './SkateSamples';
import type { StridePose } from '../render/skaterAnimation';
import type { RaceSimulationState } from '../types/domain';

interface Voice {
  gain: GainNode;
  pan?: StereoPannerNode;
  filter: BiquadFilterNode;
}
type Trigger = (side: number, pass: boolean) => void;

/** One loop per race, split through four moving bands. The master gain and
 * its focus guard remain the sole route to the audio output. */
export class SkatingSoundscape {
  private source: AudioBufferSourceNode;
  private wind: Voice;
  private blades: Voice;
  private breath: Voice;
  private opponent: Voice;
  private next = 0;
  private lastCycle?: number;
  private lastModel?: boolean;
  private cheerAfter = 0;
  private gaps = new Map<string, number>();
  constructor(
    private ctx: AudioContext,
    out: AudioNode,
    private trigger: Trigger,
    private samples?: SkateSamples
  ) {
    const buffer = ctx.createBuffer(
      1,
      Math.floor(ctx.sampleRate * MIX.noiseSeconds),
      ctx.sampleRate
    );
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.source = ctx.createBufferSource();
    this.source.buffer = buffer;
    this.source.loop = true;
    const band = (hz: number, q: number, spatial = false): Voice => {
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = hz;
      filter.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const pan = spatial ? ctx.createStereoPanner?.() : undefined;
      this.source.connect(filter);
      filter.connect(gain);
      if (pan) {
        gain.connect(pan);
        pan.connect(out);
      } else gain.connect(out);
      return { filter, gain, pan };
    };
    this.wind = band(215, 0.64);
    this.breath = band(720, 1.9);
    this.blades = band(3400, 1.02, true);
    this.opponent = band(2300, 1.3, true);
    this.source.start();
  }
  private mix(v: Voice, level: number, hz: number, pan = 0) {
    const time = this.ctx.currentTime;
    v.filter.frequency.setTargetAtTime(hz, time, MIX.attack);
    v.gain.gain.setTargetAtTime(level, time, MIX.attack);
    v.pan?.pan.setTargetAtTime(pan, time, MIX.attack);
  }
  update(state: RaceSimulationState, poses: ReadonlyMap<string, StridePose>, fixedBlade = false) {
    const now = this.ctx.currentTime;
    const player = state.skaters.find((s) => s.isPlayer);
    if (!player) return;
    const m = poses.get(player.id);
    if (!m) return;
    const speed = Math.min(1, player.speedMs / MIX.maxSpeed);
    const model = m.supportSide !== undefined;
    if (player.speedMs > MIX.minSpeed && this.lastModel === model && !m.fall && !m.coast) {
      const effort = Math.min(1, m.effort);
      const power = 0.56 + 0.25 * speed + 0.13 * effort + 0.14 * m.impulse;
      skateCues(this.lastCycle, m.cycle, model, (cue, foot) => {
        if (fixedBlade && cue === 'clap') return;
        const edge = cue === 'edge';
        const force = power * (edge ? 1 + 0.21 * m.turn : fixedBlade ? MIX.fixedPlantGain : 1);
        const pitch = edge ? Math.max(0.86, Math.min(1.45, m.frequency ?? 1)) : 0.95 + 0.09 * speed;
        if (!this.samples?.play(cue, foot, force, pitch) && cue === 'clap')
          this.trigger(foot, false);
      });
    }
    this.lastCycle = m.cycle;
    this.lastModel = model;
    // Interpolate ambience at reduced frequency. Blade impacts follow every animation frame.
    if (now < this.next) return;
    this.next = now + MIX.interval;
    const side =
      m.supportSide ??
      (m.cycle < SKATING_POSE.contact - 0.5 || m.cycle >= SKATING_POSE.contact ? 1 : -1);
    const drive = Math.sin(Math.PI * ((m.cycle * 2) % 1)) ** 2;
    const strain = m.fatigue ?? 0;
    const breath = Math.max(0, m.breath ?? 0);
    this.mix(this.wind, MIX.wind * speed ** 2, 155 + 148 * speed);
    this.mix(
      this.blades,
      speed * (MIX.glide + MIX.edge * (drive + 0.55 * m.turn)),
      2300 + 1400 * drive - 860 * m.turn,
      side * MIX.pan
    );
    this.mix(this.breath, MIX.breath * speed * (0.32 + strain) * breath, 630 + 320 * breath);
    let near = 0,
      pan = 0;
    for (const sk of state.skaters) {
      if (sk.isGhost || sk.isPlayer || sk.disqualReason) continue;
      const gap = sk.distanceM - player.distanceM;
      const prev = this.gaps.get(sk.id);
      this.gaps.set(sk.id, gap);
      const metres = sk.sAlongOval - player.sAlongOval;
      const ds =
        metres - Math.round(metres / state.geometry.lapLengthM) * state.geometry.lapLengthM;
      const lat = sk.lateralOffsetM - player.lateralOffsetM;
      const proximity = Math.max(0, 1 - Math.hypot(ds, lat) / MIX.rivalRange);
      if (proximity > near) {
        near = proximity;
        pan = Math.tanh(0.55 * lat + 0.25 * ds);
      }
      if (
        prev != null &&
        prev > 0 &&
        gap <= 0 &&
        proximity > 0.25 &&
        player.distanceM > 35 &&
        now > this.cheerAfter &&
        (!sk.teamId || sk.teamId !== player.teamId)
      ) {
        this.trigger(pan, true);
        this.cheerAfter = now + MIX.passCooldown;
      }
    }
    this.mix(this.opponent, speed * near * MIX.rival * (1 - 0.5 * drive), 1750 + near * 900, pan);
  }
  stop() {
    this.source.stop();
    this.source.disconnect();
    for (const v of [this.wind, this.blades, this.breath, this.opponent]) {
      v.filter.disconnect();
      v.gain.disconnect();
      v.pan?.disconnect();
    }
  }
}
