import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveRacePanorama, resolveRaceWeather, resolveRivalSkin } from '../src/config/raceArt';
import { getStadiumById } from '../src/config/stadiums';
import { OvalRenderer } from '../src/render/OvalRenderer';
import { getArtImage, preloadRaceArt } from '../src/render/raceAssets';
import { SkaterAnimation, strideRate } from '../src/render/skaterAnimation';
import { resolveSkaterFrame, type SkaterPoseContext } from '../src/render/SkaterPainter';
import { avatarForSkin } from '../src/ui/art';
import { createInitialSimFromStore } from '../src/ui/race/prepareRace';
import { oppositeFoot } from '../src/ui/race/useRaceLoop';

const stadium = getStadiumById('vologda_lokomotiv');
const { sim } = createInitialSimFromStore();
const player = { ...sim.skaters[0], distanceM: 75, speedMs: 13, cadenceRpm: 57 };
const pose: SkaterPoseContext = {
  phase: 'running',
  isCurve: true,
  renderClockSec: 0,
  distanceToFinishM: 250,
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
describe('broadcast animation', () => {
  it('starts fresh after reset and isolates concurrent renderers', () => {
    const advance = vi.spyOn(SkaterAnimation.prototype, 'advance');
    const ctx = new Proxy(
      {},
      { get: () => () => ({ addColorStop: () => {} }) }
    ) as CanvasRenderingContext2D;
    const renderer = new OvalRenderer();
    const race = {
      ...sim,
      phase: 'running' as const,
      skaters: [{ ...sim.skaters[0], paceMode: 'spurt' as const }],
    };
    const paint = (r: OvalRenderer) => {
      r.render(ctx, 1280, 720, race, stadium, 0.05);
      return advance.mock.results.at(-1)?.value.burst;
    };
    expect(paint(renderer)).toBe(true);
    for (let i = 0; i < 16; i++) paint(renderer);
    expect(paint(renderer)).toBe(false);
    expect(paint(new OvalRenderer())).toBe(true);
    expect(paint(renderer)).toBe(false);
    renderer.reset();
    expect(paint(renderer)).toBe(true);
    expect(advance.mock.calls.at(-1)?.[3]).toBeCloseTo(0.05);
  });
  it('cannot retain a boost from a later clock', () => {
    const motion = new SkaterAnimation();
    const sprinter = { ...player, paceMode: 'spurt' as const };
    const frame = (now: number) =>
      resolveSkaterFrame('side', sprinter, {
        ...pose,
        renderClockSec: now,
        animation: motion.advance(sprinter, 'running', false, now),
      });
    expect(frame(45.2)).toEqual({ col: 5, row: 2 });
    frame(0);
    expect(frame(0.8)).not.toEqual({ col: 5, row: 2 });
  });
  it('reserves the frontal throw for the line', () => {
    for (const phase of ['countdown', 'marks', 'ready', 'hold'] as const)
      expect(resolveSkaterFrame('front', player, { ...pose, phase })).toEqual({ col: 3, row: 0 });
    expect(resolveSkaterFrame('front', player, { ...pose, phase: 'photofinish' })).toEqual({
      col: 3,
      row: 1,
    });
  });
  it('cycles through both pushes and the deep lean in chase', () => {
    const frames = Array.from({ length: 8 }, (_, i) =>
      resolveSkaterFrame('chase', player, {
        ...pose,
        renderClockSec: (i + 0.5) / 8 / strideRate(player),
      })
    );
    expect(frames).toContainEqual({ col: 3, row: 1 });
    expect(new Set(frames.map((f) => 4 * f.row + f.col)).size).toBe(7);
  });
  it('bounds frame advance when cadence changes mid-race', () => {
    const motion = new SkaterAnimation();
    let prev = 0;
    for (let i = 0; i < 180; i++) {
      const cycle = motion.advance(
        { ...player, speedMs: i / 7, cadenceRpm: i < 60 ? 0 : i < 120 ? 57 : 68 },
        'running',
        true,
        45 + i / 60
      ).cycle;
      expect((cycle - prev + 1) % 1).toBeLessThan(1 / 30);
      prev = cycle;
    }
  });
  it('keeps the next cue opposite the actual last foot', () => {
    expect(['L', 'L', 'R'].map((side) => oppositeFoot(side as 'L' | 'R'))).toEqual(['R', 'R', 'L']);
  });
});
describe('race art selection', () => {
  it('respects roofs, world venues, wind and seed', () => {
    const storm = resolveRaceWeather({ ...stadium, baseWindMs: 6 }, 42);
    expect(resolveRaceWeather({ ...stadium, baseWindMs: 6 }, 42)).toEqual(storm);
    expect(resolveRacePanorama(stadium, '500m', storm)).toBe('snowstorm');
    expect(resolveRacePanorama(getStadiumById('kolomna_center'), '500m', storm)).toBe('indoor');
    expect(resolveRacePanorama(getStadiumById('calgary_oval'), '500m')).toBe('world_cup');
    expect(resolveRacePanorama(stadium, '500m')).toBe('outdoor');
  });
  it.each(['mass_start', 'team_pursuit'] as const)(
    'uses distinct kits and portraits for %s',
    (distanceId) => {
      const count = distanceId === 'mass_start' ? 5 : 3;
      const kits = Array.from({ length: count }, (_, i) =>
        resolveRivalSkin(i, { stadium: getStadiumById('calgary_oval'), distanceId, category: 'women' })
      );
      expect(kits[0]).toBe('rival_canada');
      expect(new Set(kits.map(avatarForSkin)).size).toBe(count);
    }
  );
  it('deduplicates loads, waits for decoding and retries failed URLs only on preload', async () => {
    const images: Fake[] = [];
    class Fake {
      complete = true;
      naturalWidth = 256;
      onerror = () => {};
      onload = () => {};
      decode = vi.fn(async () => {});
      constructor() {
        images.push(this);
      }
    }
    vi.stubGlobal('Image', Fake);
    const a = preloadRaceArt(['mock.webp', 'mock.webp']);
    expect(images).toHaveLength(1);
    images[0].onerror();
    await a;
    expect(getArtImage('mock.webp')).toBeNull();
    const b = preloadRaceArt(['mock.webp']);
    expect(images).toHaveLength(2);
    images[1].onload();
    await b;
    expect(images[1].decode).toHaveBeenCalledOnce();
    expect(getArtImage('mock.webp')).toBe(images[1]);
  });
  it('preloads without a browser', async () => {
    await preloadRaceArt(['ssr.webp']);
    expect(getArtImage('ssr.webp')).toBeNull();
  });
});
