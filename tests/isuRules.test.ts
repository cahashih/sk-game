import { describe, expect, it } from 'vitest';
import {
  CROSSOVER_OBSTRUCTION_PENALTY_SEC,
  START_HOLD_MAX_SEC,
  START_HOLD_MIN_SEC,
} from '../src/config/balance';
import { STADIUMS_CONFIG } from '../src/config/stadiums';
import {
  createSeededRng,
  evaluateCrossoverObstruction,
  evaluateStartAction,
  evaluateStartReaction,
} from '../src/engine/isuRules';
import { computeTrackGeometry } from '../src/engine/trackGeometry';
import {
  createRaceSimulation,
  stepRaceSimulation,
} from '../src/engine/raceSimulation';
import type { RaceInputState, SkaterProfile } from '../src/types/domain';

function makeSkaterProfile(
  overrides: Partial<SkaterProfile> = {}
): SkaterProfile {
  return {
    id: 'skater_test',
    name: 'Test Skater',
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
    gearMultipliers: {
      glideBonus: 0,
      curveGripBonus: 0,
      aeroBonus: 0,
      pushBonus: 0,
    },
    ...overrides,
  };
}

const IDLE_INPUT: RaceInputState = {
  pushTriggered: false,
  paceMode: 'cruise',
  swapLaneRequested: false,
  steerLateral: 0,
};

function advanceUntilGun(
  seed: number,
  distanceId: '500m' | '1000m' | '1500m' | '3000m' = '500m',
  coachId: 'veteran_mentor' | 'sprinter_tech' = 'veteran_mentor',
  playerStartLane: 'inner' | 'outer' = 'inner'
) {
  const stadium = STADIUMS_CONFIG.find((s) => s.id === 'kolomna_center')!;
  let state = createRaceSimulation({
    distanceId,
    stadium,
    playerProfile: makeSkaterProfile(),
    opponentProfile: makeSkaterProfile({ id: 'opp', name: 'Rival' }),
    category: 'men',
    cameraPref: 'auto',
    coachId,
    playerStartLane,
    seed,
  });

  let guard = 0;
  while (state.phase !== 'running' && guard < 500) {
    state = stepRaceSimulation(state, 0.02, IDLE_INPUT);
    guard += 1;
  }
  return state;
}

describe('ISU Rules: Start Sequence, False Starts, Armbands & Crossovers', () => {
  it('executes deterministic seeded start sequence countdown -> marks -> ready -> hold -> running', () => {
    const stadium = STADIUMS_CONFIG.find((s) => s.id === 'kolomna_center')!;
    const initParams = {
      distanceId: '500m' as const,
      stadium,
      playerProfile: makeSkaterProfile(),
      opponentProfile: makeSkaterProfile({ id: 'opp', name: 'Rival' }),
      category: 'men' as const,
      cameraPref: 'auto' as const,
      coachId: 'veteran_mentor' as const,
      seed: 101,
    };

    const sA = createRaceSimulation(initParams);
    const sB = createRaceSimulation(initParams);
    expect(sA.holdTargetSec).toBe(sB.holdTargetSec);
    expect(sA.holdTargetSec).toBeGreaterThanOrEqual(START_HOLD_MIN_SEC);
    expect(sA.holdTargetSec).toBeLessThanOrEqual(START_HOLD_MAX_SEC);

    const rng1 = createSeededRng(42);
    const rng2 = createSeededRng(42);
    expect(rng1()).toBe(rng2());
    expect(rng1()).toBe(rng2());

    let state = sA;
    const seenPhases = new Set<string>([state.phase]);
    for (let i = 0; i < 250 && state.phase !== 'running'; i += 1) {
      state = stepRaceSimulation(state, 0.02, IDLE_INPUT);
      seenPhases.add(state.phase);
    }

    expect(seenPhases.has('countdown')).toBe(true);
    expect(seenPhases.has('marks')).toBe(true);
    expect(seenPhases.has('ready')).toBe(true);
    expect(seenPhases.has('hold')).toBe(true);
    expect(state.phase).toBe('running');
    expect(state.events.some((e) => e.type === 'marks')).toBe(true);
    expect(state.events.some((e) => e.type === 'ready')).toBe(true);
    expect(state.events.some((e) => e.type === 'gun')).toBe(true);
  });

  it('enforces strict < 0.100s false start boundary (0.099s FS vs 0.100s legal) and 1st warn -> 2nd DQ', () => {
    expect(evaluateStartReaction(0.099, false)).toBe('reaction_false_start');
    expect(evaluateStartReaction(0.100, false)).toBe('legal');
    expect(evaluateStartReaction(0.25, true)).toBe('pre_gun_false_start');

    const stadium = STADIUMS_CONFIG.find((s) => s.id === 'kolomna_center')!;
    let state = createRaceSimulation({
      distanceId: '500m',
      stadium,
      playerProfile: makeSkaterProfile(),
      opponentProfile: makeSkaterProfile({ id: 'opp', name: 'Rival' }),
      category: 'men',
      cameraPref: 'auto',
      coachId: 'sprinter_tech',
      seed: 77,
    });

    // Advance into 'hold'
    while (state.phase !== 'hold') {
      state = stepRaceSimulation(state, 0.02, IDLE_INPUT);
    }

    // 1st false start during hold -> warning + reset to 'marks'
    state = stepRaceSimulation(state, 0.02, {
      ...IDLE_INPUT,
      pushTriggered: true,
    });
    expect(state.phase).toBe('marks');
    expect(state.raceClockSec).toBe(0);
    const p1 = state.skaters.find((s) => s.isPlayer)!;
    expect(p1.falseStarts).toBe(1);
    expect(p1.warnings).toBe(1);
    expect(state.events.some((e) => e.type === 'false_start')).toBe(true);

    // Advance cleanly to gun, then push at 0.08s (< 0.100s) -> 2nd FS -> DQ!
    while (state.phase !== 'hold') {
      state = stepRaceSimulation(state, 0.02, IDLE_INPUT);
    }
    while (state.phase !== 'running') {
      state = stepRaceSimulation(state, 0.01, IDLE_INPUT);
    }
    // Step up to 0.08s post-gun (still < 0.100s even with sprinter_tech coach)
    state = stepRaceSimulation(state, 0.07, {
      ...IDLE_INPUT,
      pushTriggered: true,
    });
    expect(state.phase).toBe('dq');
    const pDq = state.skaters.find((s) => s.isPlayer)!;
    expect(pDq.falseStarts).toBe(2);
    expect(pDq.disqualReason).toBe('race.dqFalseStart');
    expect(state.events.some((e) => e.type === 'dq')).toBe(true);

    // Verify exact post-gun 0.099s FS vs exact 0.100s legal boundary in stepRaceSimulation
    let edgeFs = advanceUntilGun(77, '500m', 'veteran_mentor');
    const remainingTo099 = 0.099 - edgeFs.raceClockSec;
    if (remainingTo099 > 0) {
      edgeFs = stepRaceSimulation(edgeFs, remainingTo099, {
        ...IDLE_INPUT,
        pushTriggered: true,
      });
      expect(edgeFs.phase).toBe('marks');
      expect(edgeFs.skaters.find((s) => s.isPlayer)!.falseStarts).toBe(1);
    }

    let edgeLegal = advanceUntilGun(77, '500m', 'veteran_mentor');
    const remainingTo100 = 0.100 - edgeLegal.raceClockSec;
    edgeLegal = stepRaceSimulation(edgeLegal, Math.max(0.001, remainingTo100), {
      ...IDLE_INPUT,
      pushTriggered: true,
    });
    expect(edgeLegal.phase).toBe('running');
    expect(edgeLegal.skaters.find((s) => s.isPlayer)!.falseStarts).toBe(0);
    expect(edgeLegal.lastReactionSec).toBeCloseTo(0.10, 2);
  });

  it('expands ideal reaction window for sprinter_tech and composure without breaching 0.100s floor', () => {
    const baseEval = evaluateStartAction('running', 0.165, 0, 1);
    const sprinterEval = evaluateStartAction('running', 0.165, 0.025, 15);
    const illegalEval = evaluateStartAction('running', 0.099, 0.025, 25);

    expect(baseEval.isFalseStart).toBe(false);
    expect(baseEval.isIdealReaction).toBe(false);
    expect(sprinterEval.isFalseStart).toBe(false);
    expect(sprinterEval.isIdealReaction).toBe(true);
    expect(sprinterEval.launchQuality).toBeGreaterThan(baseEval.launchQuality);
    expect(illegalEval.isFalseStart).toBe(true);
  });

  it('keeps armbands constant across crossovers while flipping active lane', () => {
    let state = advanceUntilGun(55, '500m', 'veteran_mentor', 'inner');
    const initPlayer = state.skaters.find((s) => s.isPlayer)!;
    const initOpp = state.skaters.find((s) => !s.isPlayer)!;
    expect(initPlayer.armband).toBe('white');
    expect(initPlayer.lane).toBe('inner');
    expect(initOpp.armband).toBe('red');
    expect(initOpp.lane).toBe('outer');

    let swapped = false;
    for (let i = 0; i < 1500 && state.phase === 'running'; i += 1) {
      state = stepRaceSimulation(state, 0.05, {
        ...IDLE_INPUT,
        swapLaneRequested: state.mustSwapThisStraight,
      });
      const p = state.skaters.find((s) => s.isPlayer)!;
      if (p.lane === 'outer') {
        swapped = true;
        expect(p.armband).toBe('white');
      }
    }
    expect(swapped).toBe(true);
  });

  it('omits 1st-straight crossover on 1000m and 1500m, enforces on 500m/3000m, and DQs on missed crossover', () => {
    // 1000m: pass 1 in backstraight must NOT set mustSwapThisStraight
    let state1000 = advanceUntilGun(202, '1000m', 'veteran_mentor', 'inner');
    // Player starts inside crossover_straight on 1000m -> pass 1 omitted!
    expect(state1000.mustSwapThisStraight).toBe(false);

    // Run until pass 2 without ever pressing swap -> pass 2 MUST demand swap & DQ when exited
    for (let i = 0; i < 2000 && state1000.phase === 'running'; i += 1) {
      state1000 = stepRaceSimulation(state1000, 0.05, IDLE_INPUT);
    }
    expect(state1000.phase).toBe('dq');
    expect(state1000.skaters.find((s) => s.isPlayer)!.disqualReason).toBe(
      'race.dqCrossover'
    );

    // 1500m: first backstraight is omitted, then pass 2 triggers mandatory swap
    let state1500 = advanceUntilGun(202, '1500m', 'veteran_mentor', 'inner');
    expect(state1500.mustSwapThisStraight).toBe(false);
    let sawEnter1500 = false;
    for (let i = 0; i < 2500 && state1500.phase === 'running'; i += 1) {
      state1500 = stepRaceSimulation(state1500, 0.05, IDLE_INPUT);
      if (state1500.mustSwapThisStraight) {
        sawEnter1500 = true;
      }
    }
    expect(sawEnter1500).toBe(true);
    expect(state1500.phase).toBe('dq');
    expect(state1500.skaters.find((s) => s.isPlayer)!.disqualReason).toBe(
      'race.dqCrossover'
    );

    // 500m: first backstraight IS mandatory -> skipping triggers DQ
    let state500 = advanceUntilGun(202, '500m', 'veteran_mentor', 'inner');
    for (let i = 0; i < 1500 && state500.phase === 'running'; i += 1) {
      state500 = stepRaceSimulation(state500, 0.05, IDLE_INPUT);
    }
    expect(state500.phase).toBe('dq');
    expect(state500.skaters.find((s) => s.isPlayer)!.disqualReason).toBe(
      'race.dqCrossover'
    );
  });

  it('enforces outer-lane right-of-way priority and penalizes/DQs inner-lane obstruction', () => {
    const geo = computeTrackGeometry(400);
    const baseSkater = {
      id: 'in',
      name: 'In',
      isPlayer: true,
      isGhost: false,
      lane: 'inner' as const,
      armband: 'white' as const,
      distanceM: 200,
      targetDistanceM: 500,
      lapProgress: 0.3,
      currentLap: 2,
      totalLaps: 2,
      sAlongOval: 120,
      lateralOffsetM: 0,
      speedMs: 12,
      cadenceRpm: 80,
      paceMode: 'cruise' as const,
      lactatePct: 20,
      heartRateBpm: 165,
      inDraft: false,
      isBonked: false,
      stumbleTimerSec: 0,
      falseStarts: 0,
      warnings: 0,
      disqualReason: null,
      splitsSec: [],
      finishTimeSec: null,
      sprintPoints: 0,
    };
    const outerAt12m = { ...baseSkater, id: 'out', isPlayer: false, lane: 'outer' as const, armband: 'red' as const, sAlongOval: 121.2 };
    const outerAt04m = { ...outerAt12m, sAlongOval: 120.4 };
    const outerAt18m = { ...outerAt12m, sAlongOval: 121.8 };

    const clear = evaluateCrossoverObstruction(geo, baseSkater, outerAt18m);
    expect(clear.outcome).toBe('none');

    const minorOverlap = evaluateCrossoverObstruction(geo, baseSkater, outerAt12m);
    expect(minorOverlap.outcome).toBe('penalty');
    expect(minorOverlap.penaltySec).toBe(CROSSOVER_OBSTRUCTION_PENALTY_SEC);

    const secondWarning = evaluateCrossoverObstruction(
      geo,
      { ...baseSkater, warnings: 1 },
      outerAt12m
    );
    expect(secondWarning.outcome).toBe('dq');

    // Finding 5: 1st false start (falseStarts: 1, warnings: 1) must NOT trigger immediate DQ on 1st minor (1.2m) overlap
    const afterFalseStartMinor = evaluateCrossoverObstruction(
      geo,
      { ...baseSkater, falseStarts: 1, warnings: 1 },
      outerAt12m
    );
    expect(afterFalseStartMinor.outcome).toBe('penalty');
    expect(afterFalseStartMinor.penaltySec).toBe(CROSSOVER_OBSTRUCTION_PENALTY_SEC);

    const explicitZeroObs = evaluateCrossoverObstruction(
      geo,
      { ...baseSkater, falseStarts: 1, warnings: 1 },
      outerAt12m,
      0
    );
    expect(explicitZeroObs.outcome).toBe('penalty');

    const explicitOneObs = evaluateCrossoverObstruction(
      geo,
      { ...baseSkater, falseStarts: 1, warnings: 2 },
      outerAt12m,
      1
    );
    expect(explicitOneObs.outcome).toBe('dq');

    const directCutOff = evaluateCrossoverObstruction(geo, baseSkater, outerAt04m);
    expect(directCutOff.outcome).toBe('dq');

    // Live simulation: inner skater eases on curve1 so outer rival catches alongside inside crossoverZone
    const stadium = STADIUMS_CONFIG.find((s) => s.id === 'kolomna_center')!;
    let state = createRaceSimulation({
      distanceId: '500m',
      stadium,
      playerProfile: makeSkaterProfile(),
      opponentProfile: makeSkaterProfile({ id: 'opp', name: 'Outer Rival' }),
      category: 'men',
      cameraPref: 'auto',
      coachId: 'veteran_mentor',
      playerStartLane: 'inner',
      seed: 99,
    });

    while (state.phase !== 'running') {
      state = stepRaceSimulation(state, 0.02, IDLE_INPUT);
    }
    while (state.raceClockSec < 0.14) {
      state = stepRaceSimulation(state, 0.02, IDLE_INPUT);
    }
    state = stepRaceSimulation(state, 0.02, {
      ...IDLE_INPUT,
      paceMode: 'cruise',
      pushTriggered: true,
    });

    let violationSeen = false;
    for (let i = 0; i < 800 && state.phase === 'running'; i += 1) {
      const p = state.skaters.find((s) => s.isPlayer)!;
      const o = state.skaters.find((s) => !s.isPlayer)!;
      const sGap = Math.min(
        Math.abs(p.sAlongOval - o.sAlongOval),
        state.geometry.lapLengthM - Math.abs(p.sAlongOval - o.sAlongOval)
      );
      // Pace player so p arrives in [78.54, 121] right alongside outer skater o
      const aheadOnTrack =
        (p.sAlongOval < 200 && o.sAlongOval > 300) ||
        (p.sAlongOval < 200 && o.sAlongOval < 200 && p.sAlongOval > o.sAlongOval + 0.4);
      const paceMode = aheadOnTrack ? 'eco' : 'spurt';
      const closeInZone =
        state.mustSwapThisStraight &&
        p.lane === 'inner' &&
        o.lane === 'outer' &&
        sGap <= 1.5;

      state = stepRaceSimulation(state, 0.02, {
        ...IDLE_INPUT,
        paceMode,
        swapLaneRequested: closeInZone,
      });

      if (state.events.some((e) => e.type === 'crossover_violation')) {
        violationSeen = true;
        break;
      }
    }

    expect(violationSeen).toBe(true);
    const pAfter = state.skaters.find((s) => s.isPlayer)!;
    expect(pAfter.warnings).toBeGreaterThanOrEqual(1);
    if (state.phase === 'dq') {
      expect(pAfter.disqualReason).toBe('race.dqObstruction');
    }
  });

  it('gives +1.5s penalty (not DQ) on 1st minor crossover overlap even after a 1st false start in live race', () => {
    const stadium = STADIUMS_CONFIG.find((s) => s.id === 'kolomna_center')!;
    let state = createRaceSimulation({
      distanceId: '500m',
      stadium,
      playerProfile: makeSkaterProfile(),
      opponentProfile: makeSkaterProfile({ id: 'opp', name: 'Outer Rival' }),
      category: 'men',
      cameraPref: 'auto',
      coachId: 'veteran_mentor',
      playerStartLane: 'inner',
      seed: 99,
    });

    // Advance into 'hold' and trigger 1st false start
    while (state.phase !== 'hold') {
      state = stepRaceSimulation(state, 0.02, IDLE_INPUT);
    }
    state = stepRaceSimulation(state, 0.02, {
      ...IDLE_INPUT,
      pushTriggered: true,
    });
    expect(state.phase).toBe('marks');
    expect(state.skaters.find((s) => s.isPlayer)!.falseStarts).toBe(1);
    expect(state.skaters.find((s) => s.isPlayer)!.warnings).toBe(1);

    // Restart cleanly until gun, then launch legally
    while (state.phase !== 'running') {
      state = stepRaceSimulation(state, 0.02, IDLE_INPUT);
    }
    while (state.raceClockSec < 0.14) {
      state = stepRaceSimulation(state, 0.02, IDLE_INPUT);
    }
    state = stepRaceSimulation(state, 0.02, {
      ...IDLE_INPUT,
      paceMode: 'cruise',
      pushTriggered: true,
    });

    // Position player alongside outer rival inside crossoverZone with minor overlap (0.6m..1.5m)
    let violationSeen = false;
    for (let i = 0; i < 800 && state.phase === 'running'; i += 1) {
      const p = state.skaters.find((s) => s.isPlayer)!;
      const o = state.skaters.find((s) => !s.isPlayer)!;
      const sGap = Math.min(
        Math.abs(p.sAlongOval - o.sAlongOval),
        state.geometry.lapLengthM - Math.abs(p.sAlongOval - o.sAlongOval)
      );
      const aheadOnTrack =
        (p.sAlongOval < 200 && o.sAlongOval > 300) ||
        (p.sAlongOval < 200 && o.sAlongOval < 200 && p.sAlongOval > o.sAlongOval + 0.7);
      const paceMode = aheadOnTrack ? 'eco' : 'spurt';
      const closeMinorInZone =
        state.mustSwapThisStraight &&
        p.lane === 'inner' &&
        o.lane === 'outer' &&
        sGap > 0.55 &&
        sGap <= 1.5;

      state = stepRaceSimulation(state, 0.02, {
        ...IDLE_INPUT,
        paceMode,
        swapLaneRequested: closeMinorInZone,
      });

      if (state.events.some((e) => e.type === 'crossover_violation')) {
        violationSeen = true;
        break;
      }
    }

    expect(violationSeen).toBe(true);
    expect(state.phase).toBe('running');
    const pAfter = state.skaters.find((s) => s.isPlayer)!;
    expect(pAfter.disqualReason).toBeNull();
    expect(pAfter.falseStarts).toBe(1);
    expect(pAfter.warnings).toBe(2);
    expect(pAfter.stumbleTimerSec).toBeGreaterThan(0);
  });
});
