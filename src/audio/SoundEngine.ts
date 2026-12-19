import type { AudioFocusGuard } from '@yandex-sdk';
import { SkateSamples } from './SkateSamples';
import type { StridePose } from '../render/skaterAnimation';
import type { RaceSimEvent, RaceSimulationState } from '../types/domain';
import { SkatingSoundscape } from './SkatingSoundscape';

type WebAudioContext = AudioContext;

interface WebAudioWindow {
  AudioContext?: new () => WebAudioContext;
  webkitAudioContext?: new () => WebAudioContext;
}

export class SoundEngine {
  private skating: SkatingSoundscape | null = null;
  private samples?: SkateSamples;
  private ctx: WebAudioContext | null = null;
  private masterGain: GainNode | null = null;
  private effectiveMuted = false;
  private guardUnsubscribe: (() => void) | null = null;

  public bindAudioGuard(guard: AudioFocusGuard): () => void {
    this.guardUnsubscribe?.();
    const unsub = guard.subscribe((effectiveMuted) => {
      this.applyMuted(effectiveMuted);
    });
    this.guardUnsubscribe = unsub;
    return () => {
      unsub();
      if (this.guardUnsubscribe === unsub) {
        this.guardUnsubscribe = null;
      }
    };
  }

  public isMuted(): boolean {
    return this.effectiveMuted;
  }

  public canPlay(): boolean {
    return !this.effectiveMuted;
  }

  public hasContext(): boolean {
    return this.ctx !== null;
  }

  public needsUnlock(): boolean {
    return !this.ctx || (this.ctx.state as string) !== 'running';
  }

  private configureAudioSession(): void {
    if (typeof navigator === 'undefined') return;
    try {
      const session = (navigator as { audioSession?: { type?: string } }).audioSession;
      if (session && session.type !== 'playback') {
        session.type = 'playback';
      }
    } catch {
      // Safe no-op on browsers where audioSession is absent or read-only
    }
  }

  public applyMuted(muted: boolean): void {
    this.effectiveMuted = muted;
    if (muted) this.stopSkating();
    if (!this.ctx) return;

    const now = this.ctx.currentTime ?? 0;
    if (this.masterGain?.gain) {
      try {
        this.masterGain.gain.cancelScheduledValues?.(now);
        this.masterGain.gain.setValueAtTime(muted ? 0.0001 : 0.85, now);
      } catch {
        this.masterGain.gain.value = muted ? 0.0001 : 0.85;
      }
    }

    if (muted) {
      if (typeof this.ctx.suspend === 'function') {
        void Promise.resolve(this.ctx.suspend()).catch(() => {});
      }
    } else if (typeof this.ctx.resume === 'function') {
      void Promise.resolve(this.ctx.resume()).catch(() => {});
    }
  }

  public unlock(): boolean {
    if (typeof window === 'undefined') return false;
    this.configureAudioSession();
    if (!this.ctx) {
      const win = window as unknown as WebAudioWindow;
      const Ctor = win.AudioContext ?? win.webkitAudioContext;
      if (!Ctor) return false;
      try {
        this.ctx = new Ctor();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.effectiveMuted ? 0.0001 : 0.85;
        this.masterGain.connect(this.ctx.destination);
        this.samples = new SkateSamples(this.ctx, this.masterGain);
        void this.samples.prepare();
      } catch {
        this.ctx = null;
        this.masterGain = null;
        return false;
      }
    }

    if (this.effectiveMuted) {
      if (typeof this.ctx.suspend === 'function') {
        void Promise.resolve(this.ctx.suspend()).catch(() => {});
      }
      return false;
    }

    if (this.masterGain?.gain && this.masterGain.gain.value < 0.01) {
      const now = this.ctx.currentTime ?? 0;
      try {
        this.masterGain.gain.cancelScheduledValues?.(now);
        this.masterGain.gain.setValueAtTime(0.85, now);
      } catch {
        this.masterGain.gain.value = 0.85;
      }
    }

    const state = this.ctx.state as string | undefined;
    if (state && state !== 'running' && state !== 'closed' && typeof this.ctx.resume === 'function') {
      void Promise.resolve(this.ctx.resume()).catch(() => {});
    }
    return true;
  }

  private acquirePlayableContext(): { ctx: WebAudioContext; out: AudioNode; now: number } | null {
    if (this.effectiveMuted) return null;
    if (!this.unlock() || !this.ctx || !this.masterGain) return null;
    if (this.effectiveMuted) return null;
    return {
      ctx: this.ctx,
      out: this.masterGain,
      now: this.ctx.currentTime ?? 0,
    };
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    durationSec: number,
    type: OscillatorType = 'sine',
    volume = 0.25,
    delaySec = 0,
    pan = 0
  ): void {
    const ready = this.acquirePlayableContext();
    if (!ready) return;
    const { ctx, out, now } = ready;
    const startAt = now + Math.max(0, delaySec);
    const endAt = startAt + Math.max(0.02, durationSec);

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    if (typeof osc.frequency?.setValueAtTime === 'function') {
      osc.frequency.setValueAtTime(Math.max(20, freqStart), startAt);
      if (
        freqEnd !== freqStart &&
        typeof osc.frequency.exponentialRampToValueAtTime === 'function'
      ) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), endAt);
      }
    } else if (osc.frequency) {
      osc.frequency.value = Math.max(20, freqStart);
    }

    if (typeof gain.gain?.setValueAtTime === 'function') {
      gain.gain.setValueAtTime(0.0001, startAt);
      if (typeof gain.gain.linearRampToValueAtTime === 'function') {
        gain.gain.linearRampToValueAtTime(Math.max(0.001, volume), startAt + 0.01);
      }
      if (typeof gain.gain.exponentialRampToValueAtTime === 'function') {
        gain.gain.exponentialRampToValueAtTime(0.0001, endAt);
      }
    } else if (gain.gain) {
      gain.gain.value = volume;
    }

    osc.connect(gain);
    const stereo = pan ? ctx.createStereoPanner?.() : undefined;
    if (stereo) {
      stereo.pan.value = pan;
      gain.connect(stereo);
      stereo.connect(out);
    } else gain.connect(out);
    osc.start(startAt);
    osc.stop(endAt + 0.01);
  }

  private playNoiseBurst(
    durationSec: number,
    volume: number,
    filterType: BiquadFilterType = 'bandpass',
    filterFreq = 1200,
    delaySec = 0
  ): boolean {
    const ready = this.acquirePlayableContext();
    if (!ready) return false;
    const { ctx, out, now } = ready;

    if (typeof ctx.createBuffer !== 'function' || typeof ctx.createBufferSource !== 'function') {
      return false;
    }

    const sampleRate = ctx.sampleRate || 44100;
    const length = Math.max(1, Math.floor(sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const gain = ctx.createGain();
    const startAt = now + Math.max(0, delaySec);
    const endAt = startAt + Math.max(0.02, durationSec);

    if (typeof gain.gain?.setValueAtTime === 'function') {
      gain.gain.setValueAtTime(Math.max(0.001, volume), startAt);
      if (typeof gain.gain.exponentialRampToValueAtTime === 'function') {
        gain.gain.exponentialRampToValueAtTime(0.0001, endAt);
      }
    } else if (gain.gain) {
      gain.gain.value = volume;
    }

    if (typeof ctx.createBiquadFilter === 'function') {
      const filter = ctx.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.value = filterFreq;
      src.connect(filter);
      filter.connect(gain);
    } else {
      src.connect(gain);
    }

    gain.connect(out);
    src.start(startAt);
    src.stop(endAt + 0.01);
    return true;
  }

  public playUiClick(): void {
    this.playTone(620, 440, 0.045, 'triangle', 0.14);
  }

  public playUiConfirm(): void {
    this.playTone(523.25, 659.25, 0.08, 'triangle', 0.18, 0);
    this.playTone(659.25, 783.99, 0.11, 'sine', 0.18, 0.06);
  }

  public playMarks(): void {
    this.playTone(392, 392, 0.14, 'sine', 0.22);
  }

  public playReady(): void {
    this.playTone(523.25, 523.25, 0.16, 'sine', 0.25);
  }

  public playGunshot(): void {
    if (!this.canPlay()) return;
    const usedNoise = this.playNoiseBurst(0.18, 0.5, 'lowpass', 1800);
    this.playTone(150, 42, usedNoise ? 0.14 : 0.18, 'sawtooth', 0.38);
  }

  public playFalseStart(): void {
    this.playTone(220, 180, 0.18, 'sawtooth', 0.28, 0);
    this.playTone(190, 140, 0.22, 'sawtooth', 0.28, 0.2);
  }

  public playDq(): void {
    this.playTone(185, 130, 0.24, 'sawtooth', 0.32, 0);
    this.playTone(146, 98, 0.34, 'sawtooth', 0.32, 0.25);
  }

  public playSkateScrape(intensity = 0.7): void {
    if (!this.canPlay()) return;
    this.unlock();
    const clamped = Math.min(1, Math.max(0.1, intensity));
    if (this.samples?.play('edge', 0, clamped)) return;
    const usedNoise = this.playNoiseBurst(0.09, 0.16 * clamped, 'bandpass', 2400);
    if (!usedNoise) {
      this.playTone(1100, 720, 0.06, 'triangle', 0.1 * clamped);
    }
  }

  public playClapBlade(side = 0): void {
    if (!this.canPlay()) return;
    this.unlock();
    if (this.samples?.play('clap', side, 1)) return;
    this.playNoiseBurst(0.019, 0.28, 'bandpass', 3150);
    this.playTone(1480, 620, 0.032, 'triangle', 0.22);
    this.playTone(2970, 2020, 0.021, 'sine', 0.1, 0.006);
  }

  public playBellLap(): void {
    this.playTone(880, 880, 0.55, 'sine', 0.24, 0);
    this.playTone(1318.5, 1318.5, 0.45, 'triangle', 0.16, 0);
    this.playTone(2112, 2090, 0.35, 'sine', 0.1, 0);
    this.playTone(880, 880, 0.5, 'sine', 0.2, 0.26);
  }

  public playCrowdCheer(): void {
    if (!this.canPlay()) return;
    this.playNoiseBurst(0.55, 0.18, 'bandpass', 950);
    this.playTone(261.63, 293.66, 0.32, 'triangle', 0.12, 0);
    this.playTone(329.63, 392.0, 0.36, 'triangle', 0.12, 0.04);
    this.playTone(523.25, 587.33, 0.4, 'sine', 0.1, 0.08);
  }

  public playBonkWarning(): void {
    this.playTone(290, 210, 0.18, 'sawtooth', 0.22, 0);
    this.playTone(290, 210, 0.18, 'sawtooth', 0.22, 0.22);
  }

  public playBlockHit(): void {
    this.playTone(165, 75, 0.12, 'square', 0.26);
  }

  public playCrashImpact(heavy = false): void {
    if (!this.canPlay()) return;
    // Blade clatter + body thud + extended ice-skid hiss
    this.playTone(135, 44, heavy ? 0.28 : 0.22, 'sawtooth', heavy ? 0.34 : 0.26);
    this.playNoiseBurst(heavy ? 0.68 : 0.52, heavy ? 0.32 : 0.24, 'bandpass', 1750, 0.04);
    if (heavy) {
      this.playTone(95, 38, 0.24, 'triangle', 0.3, 0.06);
    }
  }

  public playPersonalBest(): void {
    this.playTone(523.25, 523.25, 0.11, 'triangle', 0.22, 0);
    this.playTone(659.25, 659.25, 0.11, 'triangle', 0.22, 0.09);
    this.playTone(783.99, 783.99, 0.12, 'triangle', 0.22, 0.18);
    this.playTone(1046.5, 1046.5, 0.26, 'sine', 0.26, 0.27);
  }

  public handleRaceEvents(events: readonly RaceSimEvent[]): void {
    if (!this.canPlay() || events.length === 0) return;

    for (const evt of events) {
      switch (evt.type) {
        case 'marks':
          void this.samples?.prepare();
          this.playMarks();
          break;
        case 'ready':
          this.playReady();
          break;
        case 'gun':
          this.playGunshot();
          break;
        case 'false_start':
          this.playFalseStart();
          break;
        case 'dq':
          this.playDq();
          break;
        case 'push_perfect':
        case 'push_good':
          // During skating the push strengthens the real stroke in the pose.
          // A button press never closes the blade hinge a second time.
          if (!this.skating && (!evt.skaterId || evt.skaterId === 'player'))
            this.playSkateScrape(evt.type === 'push_perfect' ? 0.95 : 0.65);
          break;
        case 'crossover_complete':
          if (evt.skaterId === 'player' || evt.detail === 'team_rotation') {
            this.playSkateScrape(0.8);
            this.playTone(660, 990, 0.12, 'sine', 0.14);
          }
          break;
        case 'turn_enter':
          this.playSkateScrape(0.8);
          this.playTone(480, 720, 0.1, 'sine', 0.11);
          break;
        case 'turn_fall':
          this.playSkateScrape(1);
          this.playCrashImpact(false);
          break;
        case 'skater_knockdown':
          this.playSkateScrape(1);
          this.playCrashImpact(true);
          break;
        case 'block_hit':
          this.playBlockHit();
          break;
        case 'bell_lap':
          this.playBellLap();
          break;
        case 'bonk':
          this.playBonkWarning();
          break;
        case 'photofinish':
          this.playUiClick();
          break;
        case 'finish':
          this.playCrowdCheer();
          break;
        default:
          break;
      }
    }
  }

  public skate(
    state: RaceSimulationState,
    poses: ReadonlyMap<string, StridePose>,
    fixedBlade = false
  ) {
    if (this.effectiveMuted || !(state.phase === 'running' || state.phase === 'photofinish')) {
      this.stopSkating();
      return;
    }
    const ctx = this.ctx;
    if (
      !ctx ||
      ctx.state !== 'running' ||
      !this.masterGain ||
      !ctx.createBiquadFilter ||
      !ctx.createBufferSource ||
      !ctx.createBuffer ||
      !ctx.sampleRate
    )
      return;
    this.skating ??= new SkatingSoundscape(
      ctx,
      this.masterGain,
      (side, pass) => {
        if (pass) this.playNoiseBurst(0.77, 0.125, 'bandpass', 820);
        else this.playClapBlade(side);
      },
      this.samples
    );
    this.skating.update(state, poses, fixedBlade);
  }

  public stopSkating() {
    this.samples?.stop();
    this.skating?.stop();
    this.skating = null;
  }

  public destroy(): void {
    this.stopSkating();
    this.guardUnsubscribe?.();
    this.guardUnsubscribe = null;
    if (this.ctx && typeof this.ctx.close === 'function') {
      void Promise.resolve(this.ctx.close()).catch(() => {});
    }
    this.ctx = null;
    this.masterGain = null;
    this.samples = undefined;
  }
}

export const soundEngine = new SoundEngine();
