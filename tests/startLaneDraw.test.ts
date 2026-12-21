import { describe, expect, it } from 'vitest';
import { STADIUMS_CONFIG } from '../src/config/stadiums';
import { createSeededRng } from '../src/engine/isuRules';
import { createRaceSimulation, stepRaceSimulation } from '../src/engine/raceSimulation';
import { drawRandomRaceAssignment } from '../src/ui/race/prepareRace';
import type { DistanceId, LaneId, SkaterProfile } from '../src/types/domain';

function makeProfile(id: string, name: string): SkaterProfile {
  return {
    id,
    name,
    category: 'men',
    stats: {
      explosiveStart: 10,
      pushPower: 10,
      curveTech: 10,
      lactateThreshold: 10,
      aerodynamics: 10,
      composure: 10,
    },
    form: 0,
    fatigue: 0,
    bladeSharpnessPct: 100,
    bladeBend: 'hard',
    gearMultipliers: { glideBonus: 0, curveGripBonus: 0, aeroBonus: 0, pushBonus: 0 },
  };
}

function runToFinish(
  distanceId: DistanceId,
  overrides: {
    playerStartLane?: LaneId;
    playerPackSlot?: number;
    playerStartStraight?: 'finish' | 'back';
  }
) {
  const stadium = STADIUMS_CONFIG.find((s) => s.id === 'kolomna_center')!;
  let sim = createRaceSimulation({
    distanceId,
    stadium,
    trackLengthOverrideM: 400,
    playerProfile: makeProfile('player', 'Player'),
    opponentProfile: makeProfile('opp', 'Rival'),
    category: 'men',
    cameraPref: 'auto',
    coachId: 'veteran_mentor',
    seed: 101,
    ...overrides,
  });

  let launched = false;
  for (let i = 0; i < 15000 && sim.phase !== 'finished' && sim.phase !== 'dq'; i += 1) {
    const canLaunch = sim.phase === 'running' && !launched && sim.raceClockSec >= 0.14;
    if (canLaunch) launched = true;
    const player = sim.skaters.find((s) => s.isPlayer)!;
    const opp = sim.skaters.find((s) => !s.isPlayer && !s.isGhost);
    let shouldSwap = sim.mustSwapThisStraight;
    if (shouldSwap && player.lane === 'inner' && opp && opp.lane === 'outer') {
      const gap = Math.min(
        Math.abs(player.sAlongOval - opp.sAlongOval),
        sim.geometry.lapLengthM - Math.abs(player.sAlongOval - opp.sAlongOval)
      );
      if (gap <= 1.8) shouldSwap = false;
    }
    sim = stepRaceSimulation(sim, 0.05, {
      pushTriggered: canLaunch,
      paceMode: 'cruise',
      swapLaneRequested: shouldSwap,
      steerLateral: -0.2,
    });
  }
  return sim;
}

describe('Random Starting Lane Draw & Mode Fairness', () => {
  it('draws both inner/outer lanes, mass_start slots, and team_pursuit straights fairly', () => {
    const rng = createSeededRng(2026);
    let inner = 0;
    let outer = 0;
    const slots = new Set<number>();
    let finish = 0;
    let back = 0;

    for (let i = 0; i < 200; i += 1) {
      const p = drawRandomRaceAssignment('500m', rng);
      if (p.playerStartLane === 'inner') inner += 1;
      else outer += 1;

      const m = drawRandomRaceAssignment('mass_start', rng);
      slots.add(m.playerPackSlot!);

      const t = drawRandomRaceAssignment('team_pursuit', rng);
      if (t.playerStartStraight === 'finish') finish += 1;
      else back += 1;
    }

    expect(inner).toBeGreaterThan(60);
    expect(outer).toBeGreaterThan(60);
    expect(slots.size).toBe(6);
    expect(finish).toBeGreaterThan(60);
    expect(back).toBeGreaterThan(60);
  });

  it('gives opposite armband/lane to rival and keeps inner vs outer ISU distances fair', () => {
    for (const distanceId of ['500m', '1000m', '1500m'] as const) {
      const innerSim = runToFinish(distanceId, { playerStartLane: 'inner' });
      const outerSim = runToFinish(distanceId, { playerStartLane: 'outer' });

      expect(innerSim.phase).toBe('finished');
      expect(outerSim.phase).toBe('finished');
      expect(innerSim.startDraw).toEqual({ kind: 'paired', lane: 'inner', armband: 'white' });
      expect(outerSim.startDraw).toEqual({ kind: 'paired', lane: 'outer', armband: 'red' });

      const innerP = innerSim.skaters.find((s) => s.isPlayer)!;
      const outerP = outerSim.skaters.find((s) => s.isPlayer)!;
      expect(innerP.armband).toBe('white');
      expect(outerP.armband).toBe('red');
      expect(Math.abs(innerP.finishTimeSec! - outerP.finishTimeSec!)).toBeLessThan(0.5);
    }
  });

  it('finishes team_pursuit cleanly from both finish and back starting straights', () => {
    const finishStraight = runToFinish('team_pursuit', { playerStartStraight: 'finish' });
    const backStraight = runToFinish('team_pursuit', { playerStartStraight: 'back' });

    expect(finishStraight.phase).toBe('finished');
    expect(backStraight.phase).toBe('finished');
    expect(finishStraight.startDraw).toEqual({ kind: 'team_pursuit', straight: 'finish' });
    expect(backStraight.startDraw).toEqual({ kind: 'team_pursuit', straight: 'back' });

    const pFinish = finishStraight.skaters.find((s) => s.isPlayer)!;
    const pBack = backStraight.skaters.find((s) => s.isPlayer)!;
    expect(pFinish.sAlongOval).toBe(0);
    expect(pBack.sAlongOval).toBe(200);
    expect(Math.abs(pFinish.finishTimeSec! - pBack.finishTimeSec!)).toBeLessThan(0.5);
  });

  it('finishes mass_start cleanly for every pack slot', () => {
    for (let slot = 0; slot < 6; slot += 1) {
      const sim = runToFinish('mass_start', { playerPackSlot: slot });
      expect(sim.phase).toBe('finished');
      expect(sim.startDraw).toEqual({ kind: 'mass_start', packSlot: slot, packSize: 6 });
      const player = sim.skaters.find((s) => s.isPlayer)!;
      expect(player.packSlot).toBe(slot);
      expect(player.finishTimeSec).not.toBeNull();
    }
  });
});
