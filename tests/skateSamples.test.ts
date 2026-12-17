import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SkateSamples, skateCues } from '../src/audio/SkateSamples';
import { MIX } from '../src/config/raceSound';
import { STUDIO } from '../src/config/studioMotion';
import { SKATING_POSE } from '../src/config/animation';
import { MOTION } from '../src/config/skatingMotion';

describe('clap skate sound', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([true, false])(
    'closes on the actual spring return and alternates feet (WebGL %s)',
    (model) => {
      const end = model ? STUDIO.contactEnd : SKATING_POSE.contact;
      const close = end + (1 - end) * (model ? STUDIO.springEnd : MOTION.springEnd);
      const emit = vi.fn();
      skateCues(undefined, end, model, emit);
      skateCues(end, close - 0.001, model, emit);
      expect(emit).not.toHaveBeenCalled();
      skateCues(close - 0.001, close + 0.001, model, emit);
      skateCues(close + 0.001, close + 0.001, model, emit);
      skateCues(close - 0.51, close - 0.49, model, emit);
      expect(emit.mock.calls).toEqual([
        ['clap', -1],
        ['clap', 1],
      ]);
    }
  );

  it('keeps the temporal order through wrap-around without replaying backward seeks', () => {
    const emit = vi.fn();
    skateCues(0.82, 0.05, true, emit);
    skateCues(0.05, 0.04, true, emit);
    expect(emit.mock.calls).toEqual([
      ['edge', 1],
      ['plant', -1],
    ]);
  });

  it('packs exactly four distinct cuts for each layer with no clipped samples', () => {
    const wav = readFileSync('src/audio/skates.wav');
    expect(wav.toString('ascii', 8, 12)).toBe('WAVE');
    expect(wav.readUInt16LE(22)).toBe(1);
    expect(wav.readUInt16LE(34)).toBe(16);
    const bytes = wav.readUInt32LE(28);
    let at = 44;
    for (const clip of Object.values(MIX.clips)) {
      expect(at).toBe(44 + clip.offset * bytes);
      const cuts = new Set();
      for (let index = 0; index < MIX.variants; index++) {
        const next = at + clip.duration * bytes;
        const cut = wav.subarray(at, next);
        let peak = 0;
        for (let i = 0; i < cut.length; i += 2) peak = Math.max(peak, Math.abs(cut.readInt16LE(i)));
        expect(peak).toBeGreaterThan(1000);
        expect(peak).toBeLessThan(32767);
        cuts.add(cut.toString('base64'));
        at = next;
      }
      expect(cuts.size).toBe(MIX.variants);
    }
    expect(at).toBe(wav.length);
  });

  it('shares pending decode, retries failure, avoids immediate repetition and stops on pause', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValue({ ok: true, arrayBuffer: async () => new ArrayBuffer(16) });
    vi.stubGlobal('fetch', fetch);
    const node = () => ({ connect: vi.fn(), disconnect: vi.fn() });
    const make = () => ({ ...node(), playbackRate: { value: 1 }, start: vi.fn(), stop: vi.fn() });
    const sources = [make(), make()];
    const ctx = {
      state: 'running',
      currentTime: 3,
      decodeAudioData: vi.fn(async () => ({})),
      createGain: () => ({ ...node(), gain: { value: 1 } }),
      createBufferSource: vi.fn().mockReturnValueOnce(sources[0]).mockReturnValueOnce(sources[1]),
    };
    const bank = new SkateSamples(ctx as unknown as AudioContext, node() as unknown as AudioNode);
    await bank.prepare();
    expect(bank.play('clap', 1, 1)).toBe(false);
    await Promise.all([bank.prepare(), bank.prepare()]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(ctx.decodeAudioData).toHaveBeenCalledTimes(1);
    bank.play('clap', 1, 1);
    bank.play('clap', -1, 1);
    expect(sources[0].start.mock.calls[0][1]).not.toBe(sources[1].start.mock.calls[0][1]);
    bank.stop();
    bank.stop();
    for (const src of sources) expect(src.stop).toHaveBeenCalledOnce();
    ctx.state = 'suspended';
    expect(bank.play('plant', 1, 1)).toBe(false);
  });
});
