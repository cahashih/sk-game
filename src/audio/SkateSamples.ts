import { SKATING_POSE } from '../config/animation';
import { MIX } from '../config/raceSound';
import { MOTION } from '../config/skatingMotion';
import { STUDIO } from '../config/studioMotion';

export type SkateCue = keyof typeof MIX.clips;
type Emit = (cue: SkateCue, side: number) => void;

function marks(contact: number, springEnd: number) {
  // Left boot uses cycle directly. Right boot is half a cycle ahead.
  const close = contact + (1 - contact) * springEnd;
  const cues: [number, SkateCue, number][] = [];
  for (const side of [-1, 1]) {
    const shift = side === 1 ? 0.5 : 0;
    cues.push(
      [shift, 'plant', side],
      [contact - MIX.edgeLead + shift, 'edge', side],
      [(close + shift) % 1, 'clap', side]
    );
  }
  return cues.sort((a, b) => a[0] - b[0]);
}
const webgl = marks(STUDIO.contactEnd, STUDIO.springEnd);
const canvas = marks(SKATING_POSE.contact, MOTION.springEnd);

/** Crossings, not timers. A pause, camera cut or slow frame cannot repeat a clap. */
export function skateCues(previous: number | undefined, cycle: number, model: boolean, emit: Emit) {
  if (previous === undefined) return;
  const step = (cycle - previous + 1) % 1;
  if (!step || step > MIX.maxCycleStep) return;
  const events = model ? webgl : canvas;
  for (const [phase, cue, side] of events) {
    if (phase > previous && (cycle < previous || phase <= cycle)) emit(cue, side);
  }
  if (cycle < previous) {
    for (const [phase, cue, side] of events) if (phase <= cycle) emit(cue, side);
  }
}

/** Only decoded samples persist between races. Active sources are owned by this audio context. */
export class SkateSamples {
  private buffer?: AudioBuffer;
  private pending?: Promise<void>;
  private active = new Set<AudioBufferSourceNode>();
  private last = { edge: -1, clap: -1, plant: -1 };

  constructor(
    private ctx: AudioContext,
    private out: AudioNode
  ) {}

  prepare() {
    if (this.buffer || !this.ctx.decodeAudioData || typeof fetch === 'undefined') return;
    return (this.pending ??= fetch(new URL('./skates.wav', import.meta.url))
      .then((response) => {
        if (!response.ok) throw new Error('Skates unavailable');
        return response.arrayBuffer();
      })
      .then((data) => this.ctx.decodeAudioData(data))
      .then((buffer) => {
        this.buffer = buffer;
      })
      .catch(() => {
        /* Keep the procedural layers available and retry on the next race. */
      })
      .finally(() => {
        this.pending = undefined;
      }));
  }

  play(cue: SkateCue, side: number, strength: number, rate = 1) {
    if (!this.buffer || this.ctx.state !== 'running') return false;
    const clip = MIX.clips[cue];
    const variant =
      (this.last[cue] + 1 + Math.floor(Math.random() * (MIX.variants - 1))) % MIX.variants;
    this.last[cue] = variant;
    const src = this.ctx.createBufferSource();
    const gain = this.ctx.createGain();
    const pan = this.ctx.createStereoPanner?.();
    src.buffer = this.buffer;
    src.playbackRate.value = rate * (1 + MIX.pitchJitter * (2 * Math.random() - 1));
    gain.gain.value = clip.gain * strength;
    src.connect(gain);
    if (pan) {
      pan.pan.value = side * MIX.pan;
      gain.connect(pan);
      pan.connect(this.out);
    } else gain.connect(this.out);
    src.onended = () => {
      this.active.delete(src);
      src.disconnect();
      gain.disconnect();
      pan?.disconnect();
    };
    this.active.add(src);
    src.start(this.ctx.currentTime, clip.offset + variant * clip.duration, clip.duration);
    return true;
  }

  stop() {
    for (const source of this.active) {
      source.disconnect();
      source.stop();
    }
    this.active.clear();
  }
}
