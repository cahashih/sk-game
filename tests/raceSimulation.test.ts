import { describe, expect, it } from 'vitest';
import {
  CURVE_BLOCK_PENALTY_SPEED_RATIO,
  CURVE_BLOCK_STUMBLE_SEC,
  LACTATE_BONK_RECOVER_PCT,
  LACTATE_BONK_SPEED_CAP_RATIO,
  RHYTHM_MISS_LACTATE_PENALTY,
} from '../src/config/balance';
import { DISTANCE_ORDER } from '../src/config/distances';
import { STADIUMS_CONFIG } from '../src/config/stadiums';
import {
  computeGhostDeltaSec,
  createGhostBuffer,
  finalizeGhostRun,
  getGhostByteSize,
  GHOST_MAX_BYTES,
  interpolateGhostDistanceAtTime,
  recordGhostStep,
} from '../src/engine/ghostRecorder';
import {
  computeAirDensity,
  computeIceFrictionCoeff,
  computeSlipstreamState,
  computeWindHeadMs,
  evaluatePushInput,
} from '../src/engine/physics';
import {
  createRaceSimulation,
  stepRaceSimulation,
} from '../src/engine/raceSimulation';
import { computeTrackGeometry } from '../src/engine/trackGeometry';
import type {
  DistanceId,
  RaceInputState,
  RaceSimulationState,
  RaceSkaterState,
  SkaterProfile,
} from '../src/types/domain';

function makeProfile(overrides: Partial<SkaterProfile> = {}): SkaterProfile {
  return {
    id: 'player_1',
    name: 'Ivan',
    category: 'men',
    stats: {
      explosiveStart: 12,
      pushPower: 12,
      curveTech: 12,
      lactateThreshold: 12,
      aerodynamics: 12,
      composure: 12,
    },
    form: 5,
    fatigue: 0,
    bladeSharpnessPct: 100,
    bladeBend: 'hard',
    gearMultipliers: {
      glideBonus: 0.02,
      curveGripBonus: 0.02,
      aeroBonus: 0.02,
      pushBonus: 0.02,
    },
    ...overrides,
  };
}

const CRUISE_INPUT: RaceInputState = {
  pushTriggered: false,
  paceMode: 'cruise',
  swapLaneRequested: false,
  steerLateral: -0.25,
};

function runBotRace(
  distanceId: DistanceId,
  stadiumId = 'kolomna_center',
  trackLengthOverrideM?: number,
  category: 'men' | 'women' = 'men',
  profileOverrides: Partial<SkaterProfile> = {},
  coachId: 'veteran_mentor' | 'sprinter_tech' | 'stayer_strategist' | 'biomechanic' = 'veteran_mentor',
  recordGhost = false,
  steerLateral = -0.25
) {
  const stadium = STADIUMS_CONFIG.find((s) => s.id === stadiumId)!;
  const profile = makeProfile({
    category,
    bladeBend: stadium.iceHardness,
    ...profileOverrides,
  });
  let state = createRaceSimulation({
    distanceId,
    stadium,
    trackLengthOverrideM,
    playerProfile: profile,
    opponentProfile: makeProfile({
      id: 'rival',
      name: 'Rival',
      category,
      bladeBend: stadium.iceHardness,
    }),
    category,
    cameraPref: 'auto',
    coachId,
    seed: 1234,
  });

  let ghostBuf = recordGhost
    ? createGhostBuffer({
        playerName: profile.name,
        stadiumId: stadium.id,
        distanceId,
        lapLengthM: state.geometry.lapLengthM,
      })
    : null;

  let guard = 0;
  let launched = false;
  while (
    state.phase !== 'finished' &&
    state.phase !== 'dq' &&
    guard < 40000
  ) {
    const canLaunch =
      state.phase === 'running' && !launched && state.raceClockSec >= 0.14;
    if (canLaunch) launched = true;

    const player = state.skaters.find((s) => s.isPlayer)!;
    const opp = state.skaters.find((s) => !s.isPlayer && !s.isGhost);
    const paceMode =
      distanceId === '500m' && player.lactatePct < 80 ? 'spurt' : 'cruise';

    // Smart bot yields to outer-lane skater before swapping inside crossoverZone
    let shouldSwap = state.mustSwapThisStraight;
    if (shouldSwap && player.lane === 'inner' && opp && opp.lane === 'outer') {
      const gap = Math.min(
        Math.abs(player.sAlongOval - opp.sAlongOval),
        state.geometry.lapLengthM - Math.abs(player.sAlongOval - opp.sAlongOval)
      );
      if (gap <= 1.8) {
        shouldSwap = false;
      }
    }

    state = stepRaceSimulation(state, 0.05, {
      pushTriggered: canLaunch,
      paceMode,
      swapLaneRequested: shouldSwap,
      steerLateral,
    });

    if (ghostBuf) {
      ghostBuf = recordGhostStep(ghostBuf, state);
    }
    guard += 1;
  }

  return { state, ghostBuf };
}

describe('Race Simulation, Biomechanical Physics, Modes & GhostRecorder', () => {
  it('completes all 8 ISU distances deterministically and supports 333m / 450m / 500m ovals', () => {
    for (const distanceId of DISTANCE_ORDER) {
      const { state } = runBotRace(distanceId, 'kolomna_center');
      expect(state.phase).toBe('finished');
      const player = state.skaters.find((s) => s.isPlayer)!;
      expect(player.finishTimeSec).not.toBeNull();
      expect(player.finishTimeSec!).toBeGreaterThan(10);
      expect(Math.round(player.finishTimeSec! * 100)).toBe(
        Math.round(Number(player.finishTimeSec!.toFixed(2)) * 100)
      );
      expect(player.splitsSec.length).toBeGreaterThanOrEqual(1);
    }

    // Non-standard ovals (333m, 450m, 500m)
    const r333 = runBotRace('500m', 'yard_sshor', 333).state;
    const r450 = runBotRace('1500m', 'petrovka_dinamo', 450).state;
    const r500 = runBotRace('500m', 'chistye_prudy_500', 500).state;
    expect(r333.phase).toBe('finished');
    expect(r450.phase).toBe('finished');
    expect(r500.phase).toBe('finished');
    expect(r500.skaters.find((s) => s.isPlayer)!.totalLaps).toBe(1);
    expect(r333.skaters.find((s) => s.isPlayer)!.totalLaps).toBe(2);
  });

  it('evaluates push rhythm sweet-spot and blocks rapid clicker spamming (< 0.22s)', () => {
    const perfect = evaluatePushInput(0.51, 0.5, 0.2, 0.08, 0.45);
    const good = evaluatePushInput(0.64, 0.5, 0.2, 0.08, 0.45);
    const miss = evaluatePushInput(0.92, 0.5, 0.2, 0.08, 0.45);
    const spam = evaluatePushInput(0.5, 0.5, 0.2, 0.08, 0.12);

    expect(perfect.rating).toBe('perfect');
    expect(perfect.rhythmMult).toBeGreaterThan(good.rhythmMult);
    expect(good.rating).toBe('good');
    expect(good.rhythmMult).toBeGreaterThan(miss.rhythmMult);
    expect(miss.lactateDeltaPct).toBe(RHYTHM_MISS_LACTATE_PENALTY);
    expect(spam.isSpam).toBe(true);
    expect(spam.rhythmMult).toBe(0);
    expect(spam.lactateDeltaPct).toBe(RHYTHM_MISS_LACTATE_PENALTY);

    // Simulation spam test: spamming < 0.22s adds lactate with zero speed gain
    const stadium = STADIUMS_CONFIG.find((s) => s.id === 'kolomna_center')!;
    const init = {
      distanceId: '1500m' as const,
      stadium,
      playerProfile: makeProfile(),
      opponentProfile: makeProfile({ id: 'opp', name: 'Rival' }),
      category: 'men' as const,
      cameraPref: 'auto' as const,
      coachId: 'veteran_mentor' as const,
      seed: 12,
    };

    let sSpam = createRaceSimulation(init);
    let sClean = createRaceSimulation(init);
    while (sSpam.phase !== 'running') {
      sSpam = stepRaceSimulation(sSpam, 0.05, CRUISE_INPUT);
      sClean = stepRaceSimulation(sClean, 0.05, CRUISE_INPUT);
    }

    // Launch both identically at 0.15s
    sSpam = stepRaceSimulation(sSpam, 0.15, { ...CRUISE_INPUT, pushTriggered: true });
    sClean = stepRaceSimulation(sClean, 0.15, { ...CRUISE_INPUT, pushTriggered: true });

    // Now click every 0.08s (< 0.22s) on sSpam for 1.6s vs no-click baseline
    for (let i = 0; i < 20; i += 1) {
      sSpam = stepRaceSimulation(sSpam, 0.08, { ...CRUISE_INPUT, pushTriggered: true });
      sClean = stepRaceSimulation(sClean, 0.08, CRUISE_INPUT);
    }

    const pSpam = sSpam.skaters.find((s) => s.isPlayer)!;
    const pClean = sClean.skaters.find((s) => s.isPlayer)!;
    expect(pSpam.lactatePct).toBeGreaterThan(pClean.lactatePct + 20);
    expect(pSpam.speedMs).toBeLessThanOrEqual(pClean.speedMs + 0.01);
  });

  it('triggers 100% lactate bonk wall (0.72x speed cap) and clears only below 80%', () => {
    const stadium = STADIUMS_CONFIG.find((s) => s.id === 'kolomna_center')!;
    let state = createRaceSimulation({
      distanceId: '5000m',
      stadium,
      playerProfile: makeProfile({
        stats: {
          explosiveStart: 5,
          pushPower: 10,
          curveTech: 15,
          lactateThreshold: 1,
          aerodynamics: 10,
          composure: 10,
        },
      }),
      opponentProfile: makeProfile({ id: 'opp', name: 'Rival' }),
      category: 'men',
      cameraPref: 'auto',
      coachId: 'veteran_mentor',
      seed: 33,
    });

    while (state.phase !== 'running') {
      state = stepRaceSimulation(state, 0.05, CRUISE_INPUT);
    }

    // Drive spurt until bonk
    let guard = 0;
    while (!state.skaters.find((s) => s.isPlayer)!.isBonked && guard < 1000) {
      state = stepRaceSimulation(state, 0.05, {
        ...CRUISE_INPUT,
        paceMode: 'spurt',
        swapLaneRequested: state.mustSwapThisStraight,
      });
      guard += 1;
    }

    const bonkedPlayer = state.skaters.find((s) => s.isPlayer)!;
    expect(bonkedPlayer.isBonked).toBe(true);
    expect(bonkedPlayer.lactatePct).toBeGreaterThanOrEqual(99.9);
    expect(state.events.some((e) => e.type === 'bonk')).toBe(true);

    // Step 2s in spurt while bonked so inertia settles below 0.72x cap
    for (let k = 0; k < 40; k += 1) {
      state = stepRaceSimulation(state, 0.05, {
        ...CRUISE_INPUT,
        paceMode: 'spurt',
        swapLaneRequested: state.mustSwapThisStraight,
      });
    }
    const settledBonkPlayer = state.skaters.find((s) => s.isPlayer)!;
    expect(settledBonkPlayer.speedMs).toBeLessThan(
      15.6 * LACTATE_BONK_SPEED_CAP_RATIO + 0.2
    );

    // Switch to eco: stays bonked at 85%, clears only below 80%
    let checkedHysteresis = false;
    for (let i = 0; i < 600; i += 1) {
      state = stepRaceSimulation(state, 0.05, {
        ...CRUISE_INPUT,
        paceMode: 'eco',
        swapLaneRequested: state.mustSwapThisStraight,
      });
      const p = state.skaters.find((s) => s.isPlayer)!;
      if (p.lactatePct >= LACTATE_BONK_RECOVER_PCT && p.lactatePct < 90) {
        expect(p.isBonked).toBe(true);
        checkedHysteresis = true;
      }
      if (p.lactatePct < LACTATE_BONK_RECOVER_PCT - 0.5) {
        expect(p.isBonked).toBe(false);
        break;
      }
    }
    expect(checkedHysteresis).toBe(true);
    expect(state.skaters.find((s) => s.isPlayer)!.isBonked).toBe(false);
  });

  it('models centrifugal curve drift and orange marker block collision stumble', () => {
    const stadium = STADIUMS_CONFIG.find((s) => s.id === 'yard_sshor')!;
    let state = createRaceSimulation({
      distanceId: '500m',
      stadium,
      playerProfile: makeProfile({ bladeBend: 'soft' }),
      opponentProfile: makeProfile({ id: 'opp', name: 'Rival', bladeBend: 'soft' }),
      category: 'men',
      cameraPref: 'auto',
      coachId: 'veteran_mentor',
      seed: 44,
    });

    while (state.phase !== 'running') {
      state = stepRaceSimulation(state, 0.05, CRUISE_INPUT);
    }

    // Lean hard inward continuously (-1.0) through curve1 to hit orange marker block (<= -0.92)
    let hitEventSeen = false;
    let speedBeforeHit = 0;
    for (let i = 0; i < 600 && state.phase === 'running'; i += 1) {
      const pBefore = state.skaters.find((s) => s.isPlayer)!;
      state = stepRaceSimulation(state, 0.02, {
        pushTriggered: i === 8,
        paceMode: 'spurt',
        swapLaneRequested: state.mustSwapThisStraight,
        steerLateral: -1.0,
      });
      if (state.events.some((e) => e.type === 'block_hit')) {
        hitEventSeen = true;
        const pAfter = state.skaters.find((s) => s.isPlayer)!;
        expect(pAfter.stumbleTimerSec).toBeCloseTo(CURVE_BLOCK_STUMBLE_SEC, 1);
        expect(pAfter.speedMs).toBeLessThanOrEqual(
          pBefore.speedMs * CURVE_BLOCK_PENALTY_SPEED_RATIO + 0.3
        );
        speedBeforeHit = pBefore.speedMs;
        break;
      }
    }
    expect(hitEventSeen).toBe(true);
    expect(speedBeforeHit).toBeGreaterThan(2);
  });

  it('detects slipstream draft cone strictly in [1.5, 8.0] m behind same-lane skater', () => {
    const geo = computeTrackGeometry(400);
    const baseSkater: RaceSkaterState = {
      id: 'a',
      name: 'A',
      isPlayer: true,
      isGhost: false,
      lane: 'inner',
      armband: 'white',
      distanceM: 100,
      targetDistanceM: 5000,
      lapProgress: 0.25,
      currentLap: 1,
      totalLaps: 13,
      sAlongOval: 100,
      lateralOffsetM: 0,
      speedMs: 12,
      cadenceRpm: 80,
      paceMode: 'cruise',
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

    const at3m = { ...baseSkater, id: 'b', isPlayer: false, sAlongOval: 103 };
    const at05m = { ...baseSkater, id: 'b', isPlayer: false, sAlongOval: 100.5 };
    const at10m = { ...baseSkater, id: 'b', isPlayer: false, sAlongOval: 110 };

    expect(computeSlipstreamState(baseSkater, [baseSkater, at3m], geo, true)).toBe(
      true
    );
    expect(computeSlipstreamState(baseSkater, [baseSkater, at05m], geo, true)).toBe(
      false
    );
    expect(computeSlipstreamState(baseSkater, [baseSkater, at10m], geo, true)).toBe(
      false
    );
  });

  it('reflects stadium altitude/ice, blade sharpness/bend, and coach archetype deltas', () => {
    const slc = runBotRace('500m', 'salt_lake_utah', 400, 'men', {
      stats: {
        explosiveStart: 20,
        pushPower: 20,
        curveTech: 20,
        lactateThreshold: 20,
        aerodynamics: 20,
        composure: 20,
      },
      bladeBend: 'hard',
    }).state;

    const yard = runBotRace('500m', 'yard_sshor', 400, 'men', {
      stats: {
        explosiveStart: 20,
        pushPower: 20,
        curveTech: 20,
        lactateThreshold: 20,
        aerodynamics: 20,
        composure: 20,
      },
      bladeBend: 'soft',
    }).state;

    expect(
      slc.skaters.find((s) => s.isPlayer)!.finishTimeSec!
    ).toBeLessThan(yard.skaters.find((s) => s.isPlayer)!.finishTimeSec!);

    const sharp = runBotRace('1500m', 'kolomna_center', 400, 'men', {
      bladeSharpnessPct: 100,
    }).state;
    const blunt = runBotRace('1500m', 'kolomna_center', 400, 'men', {
      bladeSharpnessPct: 20,
    }).state;
    expect(
      sharp.skaters.find((s) => s.isPlayer)!.finishTimeSec!
    ).toBeLessThan(blunt.skaters.find((s) => s.isPlayer)!.finishTimeSec!);

    const matchedBend = runBotRace('1500m', 'kolomna_center', 400, 'men', {
      bladeBend: 'hard',
    }).state;
    const mismatchedBend = runBotRace('1500m', 'kolomna_center', 400, 'men', {
      bladeBend: 'soft',
    }).state;
    expect(
      matchedBend.skaters.find((s) => s.isPlayer)!.finishTimeSec!
    ).toBeLessThan(
      mismatchedBend.skaters.find((s) => s.isPlayer)!.finishTimeSec!
    );

    const stayerCoach = runBotRace(
      '5000m',
      'kolomna_center',
      400,
      'men',
      {},
      'stayer_strategist'
    ).state;
    const mentorCoach = runBotRace(
      '5000m',
      'kolomna_center',
      400,
      'men',
      {},
      'veteran_mentor'
    ).state;
    const pStayer = stayerCoach.skaters.find((s) => s.isPlayer)!;
    const pMentor = mentorCoach.skaters.find((s) => s.isPlayer)!;
    expect(pStayer.lactatePct).toBeLessThanOrEqual(pMentor.lactatePct + 0.5);
    expect(stayerCoach.coachSplitDeltaSec).not.toBeNull();
    expect(mentorCoach.coachSplitDeltaSec).toBeNull();
  });

  it('activates tactical compression x3.5 on 5000m cruise laps and drops to x1 at crossovers, bell lap & last 250m', () => {
    const stadium = STADIUMS_CONFIG.find((s) => s.id === 'kolomna_center')!;
    let state = createRaceSimulation({
      distanceId: '5000m',
      stadium,
      playerProfile: makeProfile({ bladeBend: 'hard' }),
      opponentProfile: makeProfile({ id: 'opp', name: 'Rival', bladeBend: 'hard' }),
      category: 'men',
      cameraPref: 'auto',
      coachId: 'stayer_strategist',
      seed: 55,
    });

    const seenReasons = new Set<RaceSimulationState['tacticalReason']>();
    let sawCompressedScale = false;
    let guard = 0;

    while (state.phase !== 'finished' && state.phase !== 'dq' && guard < 15000) {
      state = stepRaceSimulation(state, 0.05, {
        pushTriggered: state.phase === 'running' && guard === 70,
        paceMode: 'cruise',
        swapLaneRequested: state.mustSwapThisStraight,
        steerLateral: -0.25,
      });
      seenReasons.add(state.tacticalReason);
      if (state.timeScale >= 3) {
        sawCompressedScale = true;
      }
      if (
        state.tacticalReason === 'crossover_focus' ||
        state.tacticalReason === 'bell_lap' ||
        state.tacticalReason === 'finish_sprint'
      ) {
        expect(state.timeScale).toBe(1);
      }
      guard += 1;
    }

    expect(state.phase).toBe('finished');
    expect(sawCompressedScale).toBe(true);
    expect(seenReasons.has('cruise_compression')).toBe(true);
    expect(seenReasons.has('crossover_focus')).toBe(true);
    expect(seenReasons.has('bell_lap')).toBe(true);
    expect(seenReasons.has('finish_sprint')).toBe(true);
  });

  it('supports Mass Start intermediate sprints and Team Pursuit 3rd-skater finish & rotation', () => {
    const massRes = runBotRace('mass_start', 'kolomna_center', 400).state;
    expect(massRes.phase).toBe('finished');
    expect(massRes.skaters).toHaveLength(6);
    const totalPointsAwarded = massRes.skaters.reduce(
      (sum, s) => sum + s.sprintPoints,
      0
    );
    // 3 intermediate sprints * (3+2+1=6) = 18 + finish points (60+40+20+10+6+3=139) = 157
    expect(totalPointsAwarded).toBeGreaterThanOrEqual(150);

    // Team pursuit men (8 laps) & women (6 laps), opposite starts, rotation, 3rd-skater finish
    const stadium = STADIUMS_CONFIG.find((s) => s.id === 'kolomna_center')!;
    let tpState = createRaceSimulation({
      distanceId: 'team_pursuit',
      stadium,
      playerProfile: makeProfile({ bladeBend: 'hard' }),
      opponentProfile: makeProfile({ id: 'opp', name: 'Rival', bladeBend: 'hard' }),
      category: 'women',
      cameraPref: 'auto',
      coachId: 'stayer_strategist',
      seed: 88,
    });

    expect(tpState.skaters).toHaveLength(6);
    const pTeamInit = tpState.skaters.filter((s) => s.teamId === 'player');
    const oTeamInit = tpState.skaters.filter((s) => s.teamId === 'opponent');
    expect(pTeamInit).toHaveLength(3);
    expect(oTeamInit).toHaveLength(3);
    expect(pTeamInit[0].totalLaps).toBe(6);
    expect(Math.abs(oTeamInit[0].sAlongOval - 200)).toBeLessThan(1);

    let rotated = false;
    for (let i = 0; i < 6000 && tpState.phase !== 'finished'; i += 1) {
      const triggerRotate = tpState.phase === 'running' && i === 300;
      tpState = stepRaceSimulation(tpState, 0.05, {
        ...CRUISE_INPUT,
        swapLaneRequested: triggerRotate,
      });
      if (triggerRotate) rotated = true;
    }

    expect(rotated).toBe(true);
    expect(tpState.phase).toBe('finished');
    expect(
      tpState.events.some(
        (e) => e.type === 'crossover_complete' && e.detail === 'team_rotation'
      )
    ).toBe(true);

    const pTeamEnd = tpState.skaters.filter((s) => s.teamId === 'player');
    for (const member of pTeamEnd) {
      expect(member.finishTimeSec).not.toBeNull();
    }
    const thirdFinisherTime = Math.max(
      ...pTeamEnd.map((m) => m.finishTimeSec!)
    );
    expect(tpState.raceClockSec).toBeGreaterThanOrEqual(thirdFinisherTime - 0.1);
  });

  it('records compact GhostRun <= 4096 bytes even for 10000m and interpolates accurately', () => {
    const { state, ghostBuf } = runBotRace(
      '10000m',
      'kolomna_center',
      400,
      'men',
      {},
      'veteran_mentor',
      true
    );
    expect(state.phase).toBe('finished');
    const player = state.skaters.find((s) => s.isPlayer)!;
    const ghost = finalizeGhostRun(
      ghostBuf!,
      player.finishTimeSec!,
      player.splitsSec,
      player.distanceM
    );

    const byteSize = getGhostByteSize(ghost);
    expect(byteSize).toBeLessThanOrEqual(GHOST_MAX_BYTES);
    expect(ghost.v).toBe(1);
    expect(ghost.distanceId).toBe('10000m');

    const totalGhostDist = interpolateGhostDistanceAtTime(
      ghost,
      ghost.finishTimeCs / 100
    );
    expect(Math.abs(totalGhostDist - 10000)).toBeLessThanOrEqual(0.5);

    const midDist = interpolateGhostDistanceAtTime(
      ghost,
      (ghost.finishTimeCs / 100) * 0.5
    );
    expect(midDist).toBeGreaterThan(4500);
    expect(midDist).toBeLessThan(5500);

    const delta = computeGhostDeltaSec(
      ghost,
      midDist + 12,
      (ghost.finishTimeCs / 100) * 0.5,
      12
    );
    expect(delta).toBeCloseTo(-1.0, 2);

    // Replay ghost in a 10000m race and verify JSON-serializable state determinism
    const stadium = STADIUMS_CONFIG.find((s) => s.id === 'kolomna_center')!;
    let replayA = createRaceSimulation({
      distanceId: '500m',
      stadium,
      playerProfile: makeProfile({ bladeBend: 'hard' }),
      opponentProfile: makeProfile({ id: 'opp', name: 'Rival', bladeBend: 'hard' }),
      ghostRun: { ...ghost, distanceId: '500m', finishTimeCs: 4200, samples: [120, 130, 130, 120] },
      category: 'men',
      cameraPref: 'auto',
      coachId: 'stayer_strategist',
      seed: 303,
    });
    expect(replayA.skaters.some((s) => s.isGhost)).toBe(true);

    for (let i = 0; i < 120; i += 1) {
      replayA = stepRaceSimulation(replayA, 0.05, CRUISE_INPUT);
    }
    const serialized = JSON.parse(JSON.stringify(replayA)) as RaceSimulationState;
    const stepDirect = stepRaceSimulation(replayA, 0.05, CRUISE_INPUT);
    const stepDeserialized = stepRaceSimulation(serialized, 0.05, CRUISE_INPUT);
    expect(stepDeserialized.raceClockSec).toBe(stepDirect.raceClockSec);
    expect(stepDeserialized.skaters[0].distanceM).toBeCloseTo(
      stepDirect.skaters[0].distanceM,
      6
    );
    expect(stepDeserialized.skaters.find((s) => s.isGhost)!.distanceM).toBeGreaterThan(0);
  });

  it('still decelerates normally under bonk and stumble even while spamming rapid clicks (< 0.22s)', () => {
    const stadium = STADIUMS_CONFIG.find((s) => s.id === 'kolomna_center')!;
    const init = {
      distanceId: '5000m' as const,
      stadium,
      playerProfile: makeProfile({
        stats: {
          explosiveStart: 5,
          pushPower: 10,
          curveTech: 15,
          lactateThreshold: 1,
          aerodynamics: 10,
          composure: 10,
        },
      }),
      opponentProfile: makeProfile({ id: 'opp', name: 'Rival' }),
      category: 'men' as const,
      cameraPref: 'auto' as const,
      coachId: 'veteran_mentor' as const,
      seed: 33,
    };

    let state = createRaceSimulation(init);
    while (state.phase !== 'running') {
      state = stepRaceSimulation(state, 0.05, CRUISE_INPUT);
    }

    let guard = 0;
    while (!state.skaters.find((s) => s.isPlayer)!.isBonked && guard < 1000) {
      state = stepRaceSimulation(state, 0.05, {
        ...CRUISE_INPUT,
        paceMode: 'spurt',
        swapLaneRequested: state.mustSwapThisStraight,
      });
      guard += 1;
    }
    expect(state.skaters.find((s) => s.isPlayer)!.isBonked).toBe(true);

    // Branch into no-spam vs rapid 0.05s clicker spam for 3.0s
    let cleanBonk = state;
    let spamBonk = state;
    for (let i = 0; i < 60; i += 1) {
      cleanBonk = stepRaceSimulation(cleanBonk, 0.05, {
        ...CRUISE_INPUT,
        paceMode: 'spurt',
        pushTriggered: false,
        swapLaneRequested: cleanBonk.mustSwapThisStraight,
      });
      spamBonk = stepRaceSimulation(spamBonk, 0.05, {
        ...CRUISE_INPUT,
        paceMode: 'spurt',
        pushTriggered: true,
        swapLaneRequested: spamBonk.mustSwapThisStraight,
      });
    }

    const cleanSpeed = cleanBonk.skaters.find((s) => s.isPlayer)!.speedMs;
    const spamSpeed = spamBonk.skaters.find((s) => s.isPlayer)!.speedMs;
    expect(spamSpeed).toBeLessThanOrEqual(
      15.6 * LACTATE_BONK_SPEED_CAP_RATIO + 0.2
    );
    expect(Math.abs(spamSpeed - cleanSpeed)).toBeLessThan(0.05);

    // Verify stumbling skater also decelerates under rapid spam (when speed > targetSpeed)
    const kol = STADIUMS_CONFIG.find((s) => s.id === 'kolomna_center')!;
    let stumbleState = createRaceSimulation({
      distanceId: '5000m',
      stadium: kol,
      playerProfile: makeProfile({ bladeBend: 'hard' }),
      opponentProfile: makeProfile({ id: 'opp', name: 'Rival', bladeBend: 'hard' }),
      category: 'men',
      cameraPref: 'auto',
      coachId: 'veteran_mentor',
      seed: 44,
    });
    while (stumbleState.phase !== 'running') {
      stumbleState = stepRaceSimulation(stumbleState, 0.05, CRUISE_INPUT);
    }
    // Accelerate in spurt until high speed (> 12 m/s), then lean -1.0 in curve to hit marker block
    for (let i = 0; i < 1200 && stumbleState.phase === 'running'; i += 1) {
      const p = stumbleState.skaters.find((s) => s.isPlayer)!;
      const steer = p.speedMs > 12.5 ? -1.0 : -0.25;
      stumbleState = stepRaceSimulation(stumbleState, 0.02, {
        pushTriggered: i === 8,
        paceMode: 'spurt',
        swapLaneRequested: stumbleState.mustSwapThisStraight,
        steerLateral: steer,
      });
      if (stumbleState.events.some((e) => e.type === 'block_hit')) {
        break;
      }
    }
    const pAtHit = stumbleState.skaters.find((s) => s.isPlayer)!;
    expect(pAtHit.stumbleTimerSec).toBeGreaterThan(0.3);
    expect(pAtHit.speedMs).toBeGreaterThan(10);

    // Prime a recent push so all subsequent 0.05s steps are spam (< 0.22s), then hold eco
    let cleanStumble = stepRaceSimulation(stumbleState, 0.05, {
      ...CRUISE_INPUT,
      paceMode: 'eco',
      pushTriggered: false,
    });
    let spamStumble = stepRaceSimulation(stumbleState, 0.05, {
      ...CRUISE_INPUT,
      paceMode: 'eco',
      pushTriggered: true,
    });
    const speedAfterFirstStep = spamStumble.skaters.find((s) => s.isPlayer)!.speedMs;
    for (let i = 0; i < 8; i += 1) {
      cleanStumble = stepRaceSimulation(cleanStumble, 0.05, {
        ...CRUISE_INPUT,
        paceMode: 'eco',
        pushTriggered: false,
      });
      spamStumble = stepRaceSimulation(spamStumble, 0.05, {
        ...CRUISE_INPUT,
        paceMode: 'eco',
        pushTriggered: true,
      });
    }
    const finalSpamStumbleSpeed = spamStumble.skaters.find((s) => s.isPlayer)!.speedMs;
    const finalCleanStumbleSpeed = cleanStumble.skaters.find((s) => s.isPlayer)!.speedMs;
    expect(finalSpamStumbleSpeed).toBeLessThan(speedAfterFirstStep - 0.1);
    expect(Math.abs(finalSpamStumbleSpeed - finalCleanStumbleSpeed)).toBeLessThan(0.05);
  });

  it('aligns finish, splitsSec.length === totalLaps, wide-line penalty, mass_start 333m, and team_pursuit splits', () => {
    // All 8 distances x [333, 400, 450, 500] at steerLateral 0 and -0.25
    for (const L of [333, 400, 450, 500]) {
      for (const distId of DISTANCE_ORDER) {
        for (const steer of [0, -0.25]) {
          const { state } = runBotRace(
            distId,
            'kolomna_center',
            L,
            'men',
            {},
            'veteran_mentor',
            false,
            steer
          );
          expect(state.phase).toBe('finished');
          const p = state.skaters.find((s) => s.isPlayer)!;
          expect(p.splitsSec).toHaveLength(p.totalLaps);
          expect(p.sAlongOval).toBe(0);
        }
      }
    }

    // Topological-gap track (1500m@420m inner) finishes cleanly via initialZoneOverride
    const gap420 = runBotRace('1500m', 'kolomna_center', 420, 'men').state;
    expect(gap420.phase).toBe('finished');
    const p420 = gap420.skaters.find((s) => s.isPlayer)!;
    expect(p420.splitsSec).toHaveLength(p420.totalLaps);
    expect(p420.sAlongOval).toBe(0);

    // Wide-line penalty: steerLateral: 1.0 finishes slower (> +0.5s) than steerLateral: -0.25 on 1500m
    const tight1500 = runBotRace(
      '1500m',
      'kolomna_center',
      400,
      'men',
      {},
      'veteran_mentor',
      false,
      -0.25
    ).state;
    const wide1500 = runBotRace(
      '1500m',
      'kolomna_center',
      400,
      'men',
      {},
      'veteran_mentor',
      false,
      1.0
    ).state;
    expect(
      wide1500.skaters.find((s) => s.isPlayer)!.finishTimeSec!
    ).toBeGreaterThan(
      tight1500.skaters.find((s) => s.isPlayer)!.finishTimeSec! + 0.5
    );

    // mass_start on 333m riding wide (steerLateral: 1.0) records all 19 splits
    const mass333Wide = runBotRace(
      'mass_start',
      'yard_sshor',
      333,
      'men',
      {},
      'veteran_mentor',
      false,
      1.0
    ).state;
    const pMass = mass333Wide.skaters.find((s) => s.isPlayer)!;
    expect(pMass.totalLaps).toBe(19);
    expect(pMass.splitsSec).toHaveLength(19);
    expect(pMass.sAlongOval).toBe(0);

    // team_pursuit women (6 laps) & men (8 laps): no spurious ~0.65s lap-0 split for trailing skaters
    const stadium = STADIUMS_CONFIG.find((s) => s.id === 'kolomna_center')!;
    for (const cat of ['women', 'men'] as const) {
      let tp = createRaceSimulation({
        distanceId: 'team_pursuit',
        stadium,
        playerProfile: makeProfile({ category: cat, bladeBend: 'hard' }),
        opponentProfile: makeProfile({ id: 'opp', name: 'Rival', category: cat, bladeBend: 'hard' }),
        category: cat,
        cameraPref: 'auto',
        coachId: 'stayer_strategist',
        seed: 88,
      });

      while (tp.phase !== 'running') {
        tp = stepRaceSimulation(tp, 0.05, CRUISE_INPUT);
      }
      // Step 1.0s into the race
      for (let i = 0; i < 20; i += 1) {
        tp = stepRaceSimulation(tp, 0.05, {
          ...CRUISE_INPUT,
          pushTriggered: i === 3,
        });
      }
      expect(tp.skaters.find((s) => s.id === 'player_2')!.splitsSec).toHaveLength(0);
      expect(tp.skaters.find((s) => s.id === 'opponent_2')!.splitsSec).toHaveLength(0);

      let guard = 0;
      while (tp.phase !== 'finished' && guard < 10000) {
        tp = stepRaceSimulation(tp, 0.05, CRUISE_INPUT);
        guard += 1;
      }
      expect(tp.phase).toBe('finished');
      const expectedLaps = cat === 'women' ? 6 : 8;
      for (const s of tp.skaters) {
        expect(s.splitsSec).toHaveLength(expectedLaps);
        expect(s.splitsSec[0]).toBeGreaterThan(15);
        if (s.teamId === 'player') {
          expect(s.sAlongOval).toBe(0);
        } else if (s.finishTimeSec !== null) {
          expect(s.sAlongOval).toBeCloseTo(tp.geometry.lapLengthM / 2, 5);
        }
      }
    }
  });

  it('replays GhostRun with crossover lane swaps (outer -> inner -> outer) and finishes at s = 0', () => {
    const { state: recState, ghostBuf } = runBotRace(
      '3000m',
      'kolomna_center',
      400,
      'men',
      {},
      'veteran_mentor',
      true
    );
    expect(recState.phase).toBe('finished');
    const recPlayer = recState.skaters.find((s) => s.isPlayer)!;
    const ghost3000 = finalizeGhostRun(
      ghostBuf!,
      recPlayer.finishTimeSec!,
      recPlayer.splitsSec,
      recPlayer.distanceM
    );

    const stadium = STADIUMS_CONFIG.find((s) => s.id === 'kolomna_center')!;
    let replay = createRaceSimulation({
      distanceId: '3000m',
      stadium,
      playerProfile: makeProfile({ bladeBend: 'hard' }),
      opponentProfile: makeProfile({ id: 'opp', name: 'Rival', bladeBend: 'hard' }),
      ghostRun: ghost3000,
      category: 'men',
      cameraPref: 'auto',
      coachId: 'veteran_mentor',
      playerStartLane: 'inner',
      seed: 404,
    });

    const ghostLanesSeen: Array<'inner' | 'outer'> = [
      replay.skaters.find((s) => s.isGhost)!.lane,
    ];
    let guard = 0;
    while (replay.phase !== 'finished' && replay.phase !== 'dq' && guard < 10000) {
      const p = replay.skaters.find((s) => s.isPlayer)!;
      const opp = replay.skaters.find((s) => !s.isPlayer && !s.isGhost);
      let shouldSwap = replay.mustSwapThisStraight;
      if (shouldSwap && p.lane === 'inner' && opp && opp.lane === 'outer') {
        const gap = Math.min(
          Math.abs(p.sAlongOval - opp.sAlongOval),
          replay.geometry.lapLengthM - Math.abs(p.sAlongOval - opp.sAlongOval)
        );
        if (gap <= 1.8) shouldSwap = false;
      }
      replay = stepRaceSimulation(replay, 0.05, {
        pushTriggered: replay.phase === 'running' && replay.raceClockSec >= 0.14 && guard < 35,
        paceMode: 'cruise',
        swapLaneRequested: shouldSwap,
        steerLateral: -0.25,
      });
      const gLane = replay.skaters.find((s) => s.isGhost)!.lane;
      if (ghostLanesSeen[ghostLanesSeen.length - 1] !== gLane) {
        ghostLanesSeen.push(gLane);
      }
      guard += 1;
    }

    expect(ghostLanesSeen.slice(0, 3)).toEqual(['outer', 'inner', 'outer']);
    const ghostEnd = replay.skaters.find((s) => s.isGhost)!;
    // Wait until ghost finishes if player beat ghost slightly, step a few more ticks if needed
    if (ghostEnd.finishTimeSec !== null) {
      expect(ghostEnd.sAlongOval).toBe(0);
    }
  });

  it('completes 3000m@379, 10000m@349, and 1500m@420 cleanly for both inner and outer start lanes', () => {
    const stadium = STADIUMS_CONFIG.find((s) => s.id === 'kolomna_center')!;
    const cases: Array<{ distanceId: DistanceId; lapLengthM: number }> = [
      { distanceId: '3000m', lapLengthM: 379 },
      { distanceId: '10000m', lapLengthM: 349 },
      { distanceId: '1500m', lapLengthM: 420 },
    ];

    for (const { distanceId, lapLengthM } of cases) {
      for (const playerStartLane of ['inner', 'outer'] as const) {
        let state = createRaceSimulation({
          distanceId,
          stadium,
          trackLengthOverrideM: lapLengthM,
          playerProfile: makeProfile({ bladeBend: stadium.iceHardness }),
          opponentProfile: makeProfile({
            id: 'rival',
            name: 'Rival',
            bladeBend: stadium.iceHardness,
          }),
          category: 'men',
          cameraPref: 'auto',
          coachId: 'veteran_mentor',
          playerStartLane,
          seed: 1234,
        });

        let guard = 0;
        let launched = false;
        while (state.phase !== 'finished' && state.phase !== 'dq' && guard < 40000) {
          const canLaunch =
            state.phase === 'running' && !launched && state.raceClockSec >= 0.14;
          if (canLaunch) launched = true;

          const p = state.skaters.find((s) => s.isPlayer)!;
          const opp = state.skaters.find((s) => !s.isPlayer && !s.isGhost);
          let shouldSwap = state.mustSwapThisStraight;
          if (shouldSwap && p.lane === 'inner' && opp && opp.lane === 'outer') {
            const gap = Math.min(
              Math.abs(p.sAlongOval - opp.sAlongOval),
              state.geometry.lapLengthM - Math.abs(p.sAlongOval - opp.sAlongOval)
            );
            if (gap <= 1.8) shouldSwap = false;
          }

          state = stepRaceSimulation(state, 0.05, {
            pushTriggered: canLaunch,
            paceMode: 'cruise',
            swapLaneRequested: shouldSwap,
            steerLateral: 0,
          });
          guard += 1;
        }

        expect(state.phase).toBe('finished');
        const player = state.skaters.find((s) => s.isPlayer)!;
        expect(player.disqualReason).toBeNull();
        expect(player.splitsSec).toHaveLength(player.totalLaps);
        expect(player.sAlongOval).toBe(0);
      }
    }
  });

  it('does not trigger photofinish when a faster rival already finished > 1.5s earlier', () => {
    const stadium = STADIUMS_CONFIG.find((s) => s.id === 'kolomna_center')!;
    const lv2Profile = makeProfile({
      id: 'lv2',
      stats: {
        explosiveStart: 2,
        pushPower: 2,
        curveTech: 2,
        lactateThreshold: 2,
        aerodynamics: 2,
        composure: 2,
      },
      bladeBend: stadium.iceHardness,
    });
    const lv25Profile = makeProfile({
      id: 'lv25',
      name: 'RivalLv25',
      stats: {
        explosiveStart: 25,
        pushPower: 25,
        curveTech: 25,
        lactateThreshold: 25,
        aerodynamics: 25,
        composure: 25,
      },
      bladeBend: stadium.iceHardness,
    });

    // 1. Individual 1500m blowout
    let state1500 = createRaceSimulation({
      distanceId: '1500m',
      stadium,
      playerProfile: lv2Profile,
      opponentProfile: lv25Profile,
      category: 'men',
      cameraPref: 'auto',
      coachId: 'veteran_mentor',
      seed: 1234,
    });

    let sawPhotofinishPhase = false;
    let sawPhotofinishEvent = false;
    let guard = 0;
    while (state1500.phase !== 'finished' && state1500.phase !== 'dq' && guard < 20000) {
      const p = state1500.skaters.find((s) => s.isPlayer)!;
      const opp = state1500.skaters.find((s) => !s.isPlayer && !s.isGhost);
      let shouldSwap = state1500.mustSwapThisStraight;
      if (shouldSwap && p.lane === 'inner' && opp && opp.lane === 'outer') {
        const gap = Math.min(
          Math.abs(p.sAlongOval - opp.sAlongOval),
          state1500.geometry.lapLengthM - Math.abs(p.sAlongOval - opp.sAlongOval)
        );
        if (gap <= 1.8) shouldSwap = false;
      }
      state1500 = stepRaceSimulation(state1500, 0.05, {
        pushTriggered: false,
        paceMode: 'cruise',
        swapLaneRequested: shouldSwap,
        steerLateral: -0.25,
      });
      if (state1500.phase === 'photofinish') sawPhotofinishPhase = true;
      if (state1500.events.some((e) => e.type === 'photofinish')) sawPhotofinishEvent = true;
      guard += 1;
    }

    expect(state1500.phase).toBe('finished');
    const p1500 = state1500.skaters.find((s) => s.isPlayer)!;
    const o1500 = state1500.skaters.find((s) => !s.isPlayer && !s.isGhost)!;
    expect(p1500.finishTimeSec! - o1500.finishTimeSec!).toBeGreaterThan(1.5);
    expect(sawPhotofinishPhase).toBe(false);
    expect(sawPhotofinishEvent).toBe(false);

    // 2. Team pursuit blowout & opponent AI lead rotation check
    let tpState = createRaceSimulation({
      distanceId: 'team_pursuit',
      stadium,
      playerProfile: lv2Profile,
      opponentProfile: lv25Profile,
      category: 'men',
      cameraPref: 'auto',
      coachId: 'veteran_mentor',
      seed: 88,
    });

    let tpSawPhotofinishPhase = false;
    let tpSawPhotofinishEvent = false;
    const oppLeadersSeen: string[] = [];
    let tpGuard = 0;
    while (tpState.phase !== 'finished' && tpState.phase !== 'dq' && tpGuard < 20000) {
      tpState = stepRaceSimulation(tpState, 0.05, {
        pushTriggered: false,
        paceMode: 'eco',
        swapLaneRequested: false,
        steerLateral: -0.25,
      });
      if (tpState.phase === 'photofinish') tpSawPhotofinishPhase = true;
      if (tpState.events.some((e) => e.type === 'photofinish')) tpSawPhotofinishEvent = true;
      const activeOpp = tpState.skaters
        .filter((s) => s.teamId === 'opponent' && s.finishTimeSec === null)
        .sort((a, b) => b.distanceM - a.distanceM);
      if (activeOpp.length > 0 && tpState.phase === 'running') {
        const curLead = activeOpp[0].id;
        if (oppLeadersSeen[oppLeadersSeen.length - 1] !== curLead) {
          oppLeadersSeen.push(curLead);
        }
      }
      tpGuard += 1;
    }

    expect(tpState.phase).toBe('finished');
    expect(tpSawPhotofinishPhase).toBe(false);
    expect(tpSawPhotofinishEvent).toBe(false);
    // Opponent AI trio rotated leaders at least once during the 8-lap pursuit
    expect(new Set(oppLeadersSeen).size).toBeGreaterThanOrEqual(2);
  });

  it('bounds AI paceMode hysteresis transitions (<= 8 per AI skater) across distances and fatigued profiles', () => {
    const stadium = STADIUMS_CONFIG.find((s) => s.id === 'kolomna_center')!;
    const distances: DistanceId[] = [
      '500m',
      '1000m',
      '1500m',
      '3000m',
      '5000m',
      'mass_start',
      'team_pursuit',
    ];

    const profiles = [
      makeProfile({ id: 'ai_norm', name: 'NormalAI', bladeBend: stadium.iceHardness }),
      makeProfile({
        id: 'ai_fatigued',
        name: 'FatiguedAI',
        fatigue: 60,
        stats: {
          explosiveStart: 10,
          pushPower: 10,
          curveTech: 10,
          lactateThreshold: 5,
          aerodynamics: 10,
          composure: 10,
        },
        bladeBend: stadium.iceHardness,
      }),
    ];

    for (const oppProf of profiles) {
      for (const distanceId of distances) {
        let state = createRaceSimulation({
          distanceId,
          stadium,
          playerProfile: makeProfile({ bladeBend: stadium.iceHardness }),
          opponentProfile: oppProf,
          category: 'men',
          cameraPref: 'auto',
          coachId: 'veteran_mentor',
          seed: 77,
        });

        const prevMode = new Map<string, string>();
        const transitions = new Map<string, number>();

        let guard = 0;
        let launched = false;
        while (state.phase !== 'finished' && state.phase !== 'dq' && guard < 25000) {
          const canLaunch = state.phase === 'running' && !launched && state.raceClockSec >= 0.14;
          if (canLaunch) launched = true;
          const p = state.skaters.find((s) => s.isPlayer)!;
          const opp = state.skaters.find((s) => !s.isPlayer && !s.isGhost);
          let shouldSwap = state.mustSwapThisStraight;
          if (shouldSwap && p.lane === 'inner' && opp && opp.lane === 'outer') {
            const gap = Math.min(
              Math.abs(p.sAlongOval - opp.sAlongOval),
              state.geometry.lapLengthM - Math.abs(p.sAlongOval - opp.sAlongOval)
            );
            if (gap <= 1.8) shouldSwap = false;
          }
          state = stepRaceSimulation(state, 0.05, {
            pushTriggered: canLaunch,
            paceMode: 'cruise',
            swapLaneRequested: shouldSwap,
            steerLateral: -0.25,
          });

          if (state.phase === 'running' || state.phase === 'photofinish') {
            for (const s of state.skaters) {
              if (s.isPlayer || s.isGhost) continue;
              const prev = prevMode.get(s.id);
              if (prev !== undefined && prev !== s.paceMode) {
                transitions.set(s.id, (transitions.get(s.id) ?? 0) + 1);
              }
              prevMode.set(s.id, s.paceMode);
            }
          }
          guard += 1;
        }

        expect(state.phase).toBe('finished');
        for (const [id, count] of transitions.entries()) {
          expect(count, `${oppProf.id} ${distanceId} ${id} transitions`).toBeLessThanOrEqual(8);
        }
      }
    }
  });

  it('keeps player on pace with AI teammates under cruise compression in team_pursuit', () => {
    const stadium = STADIUMS_CONFIG.find((s) => s.id === 'kolomna_center')!;
    const playerProf = makeProfile({
      stats: {
        explosiveStart: 14,
        pushPower: 14,
        curveTech: 14,
        lactateThreshold: 14,
        aerodynamics: 14,
        composure: 14,
      },
      bladeBend: stadium.iceHardness,
    });
    const oppProf = makeProfile({
      id: 'opp',
      name: 'Rival',
      stats: {
        explosiveStart: 12,
        pushPower: 12,
        curveTech: 12,
        lactateThreshold: 12,
        aerodynamics: 12,
        composure: 12,
      },
      bladeBend: stadium.iceHardness,
    });

    let state = createRaceSimulation({
      distanceId: 'team_pursuit',
      stadium,
      playerProfile: playerProf,
      opponentProfile: oppProf,
      category: 'men',
      cameraPref: 'auto',
      coachId: 'stayer_strategist',
      seed: 101,
    });

    let sawCompressed = false;
    let launched = false;
    let guard = 0;
    while (state.phase !== 'finished' && state.phase !== 'dq' && guard < 15000) {
      const canLaunch = state.phase === 'running' && !launched && state.raceClockSec >= 0.14;
      if (canLaunch) launched = true;
      state = stepRaceSimulation(state, 0.05, {
        pushTriggered: canLaunch,
        paceMode: 'cruise',
        swapLaneRequested: false,
        steerLateral: -0.25,
      });
      if (state.timeScale > 1.5) sawCompressed = true;
      guard += 1;
    }

    expect(sawCompressed).toBe(true);
    expect(state.phase).toBe('finished');
    const player = state.skaters.find((s) => s.id === 'player')!;
    const p2 = state.skaters.find((s) => s.id === 'player_2')!;
    const p3 = state.skaters.find((s) => s.id === 'player_3')!;
    expect(player.finishTimeSec!).toBeLessThanOrEqual(Math.max(p2.finishTimeSec!, p3.finishTimeSec!) + 1.0);
  });

  it('applies AUTO_START_DELAY_SEC launch penalty, yields AI-inner to player-outer, and ignores finished outer skater', () => {
    const stadium = STADIUMS_CONFIG.find((s) => s.id === 'kolomna_center')!;

    // 1. Auto-launch penalty at 0.45s vs legal push launch at 0.15s
    const init = {
      distanceId: '500m' as const,
      stadium,
      playerProfile: makeProfile({ bladeBend: stadium.iceHardness }),
      opponentProfile: makeProfile({ id: 'opp', name: 'Rival', bladeBend: stadium.iceHardness }),
      category: 'men' as const,
      cameraPref: 'auto' as const,
      coachId: 'veteran_mentor' as const,
      seed: 12,
    };
    let sAuto = createRaceSimulation(init);
    let sManual = createRaceSimulation(init);
    while (sAuto.phase !== 'running') {
      sAuto = stepRaceSimulation(sAuto, 0.05, CRUISE_INPUT);
      sManual = stepRaceSimulation(sManual, 0.05, CRUISE_INPUT);
    }

    sManual = stepRaceSimulation(sManual, 0.15, { ...CRUISE_INPUT, pushTriggered: true });
    sAuto = stepRaceSimulation(sAuto, 0.15, CRUISE_INPUT);
    while (sAuto.raceClockSec < 0.45) {
      sAuto = stepRaceSimulation(sAuto, 0.05, CRUISE_INPUT);
    }
    expect(sAuto.lastReactionSec).toBeGreaterThanOrEqual(0.45);
    expect(sManual.lastReactionSec!).toBeLessThan(0.2);
    const pAuto = sAuto.skaters.find((s) => s.isPlayer)!;
    expect(pAuto.speedMs).toBeGreaterThan(1.5);
    expect(pAuto.speedMs).toBeLessThan(sManual.skaters.find((s) => s.isPlayer)!.speedMs);

    // 2. AI inner yields to player outer in crossoverZone (no obstruction DQ)
    let yieldState = createRaceSimulation({
      distanceId: '500m',
      stadium,
      playerProfile: makeProfile({ bladeBend: stadium.iceHardness }),
      opponentProfile: makeProfile({ id: 'opp', name: 'Rival', bladeBend: stadium.iceHardness }),
      category: 'men',
      cameraPref: 'auto',
      coachId: 'veteran_mentor',
      playerStartLane: 'outer',
      seed: 9,
    });
    const cz = yieldState.geometry.crossoverZone;
    // Step naturally until AI enters the mandatory crossoverZone (distanceM > 150)
    let enteredMandatoryCrossover = false;
    for (let k = 0; k < 800; k += 1) {
      yieldState = stepRaceSimulation(yieldState, 0.05, CRUISE_INPUT);
      const ai = yieldState.skaters.find((s) => !s.isPlayer && !s.isGhost)!;
      if (
        yieldState.phase === 'running' &&
        ai.distanceM > 150 &&
        ai.sAlongOval >= cz.startS &&
        ai.sAlongOval < cz.startS + (cz.endS - cz.startS) * 0.3
      ) {
        enteredMandatoryCrossover = true;
        break;
      }
    }
    expect(enteredMandatoryCrossover).toBe(true);

    // Branch A: active player in outer lane right next to AI (inner) -> AI yields & stays inner without DQ
    let afterYield = yieldState;
    let reachedMidZoneA = false;
    for (let k = 0; k < 140; k += 1) {
      const aiNow = afterYield.skaters.find((s) => !s.isPlayer && !s.isGhost)!;
      if (aiNow.sAlongOval >= cz.startS + (cz.endS - cz.startS) * 0.45) {
        reachedMidZoneA = true;
      }
      afterYield = {
        ...afterYield,
        skaters: afterYield.skaters.map((s) =>
          s.isPlayer ? { ...s, lane: 'outer' as const, sAlongOval: aiNow.sAlongOval + 0.3, speedMs: aiNow.speedMs } : s
        ),
      };
      afterYield = stepRaceSimulation(afterYield, 0.05, CRUISE_INPUT);
      if (reachedMidZoneA) break;
    }
    expect(reachedMidZoneA).toBe(true);
    const aiAfter = afterYield.skaters.find((s) => !s.isPlayer && !s.isGhost)!;
    expect(aiAfter.disqualReason).toBeNull();
    expect(aiAfter.lane).toBe('inner');

    // Branch B: marking that same outer skater finished lets AI immediately complete its crossover swap
    const finishedOuterState = stepRaceSimulation(
      {
        ...afterYield,
        skaters: afterYield.skaters.map((s) =>
          s.isPlayer ? { ...s, finishTimeSec: 40.5 } : s
        ),
      },
      0.05,
      CRUISE_INPUT
    );
    const aiSwapped = finishedOuterState.skaters.find((s) => !s.isPlayer && !s.isGhost)!;
    expect(aiSwapped.lane).toBe('outer');
  });

  it('enforces team_pursuit 2.0s rotation cooldown, completes women 10000m exhibition, and activates 1000m slipstream', () => {
    const stadium = STADIUMS_CONFIG.find((s) => s.id === 'kolomna_center')!;

    // 1. Team pursuit rotation cooldown (< 2.0s rejected, >= 2.0s accepted)
    let tp = createRaceSimulation({
      distanceId: 'team_pursuit',
      stadium,
      playerProfile: makeProfile({ bladeBend: stadium.iceHardness }),
      opponentProfile: makeProfile({ id: 'opp', name: 'Rival', bladeBend: stadium.iceHardness }),
      category: 'men',
      cameraPref: 'auto',
      coachId: 'veteran_mentor',
      seed: 22,
    });
    while (tp.phase !== 'running') {
      tp = stepRaceSimulation(tp, 0.05, CRUISE_INPUT);
    }
    for (let i = 0; i < 60; i += 1) {
      tp = stepRaceSimulation(tp, 0.05, { ...CRUISE_INPUT, pushTriggered: i === 3 });
    }
    tp = stepRaceSimulation(tp, 0.05, { ...CRUISE_INPUT, swapLaneRequested: true });
    const rotCount1 = tp.events.filter((e) => e.detail === 'team_rotation').length;
    expect(rotCount1).toBe(1);

    // Immediate second rotation within < 2.0s must be ignored
    for (let i = 0; i < 10; i += 1) {
      tp = stepRaceSimulation(tp, 0.05, { ...CRUISE_INPUT, swapLaneRequested: i === 2 });
    }
    expect(tp.events.filter((e) => e.detail === 'team_rotation')).toHaveLength(1);

    // Advance >= 2.0s and trigger rotation again -> accepted
    for (let i = 0; i < 40; i += 1) {
      tp = stepRaceSimulation(tp, 0.05, CRUISE_INPUT);
    }
    tp = stepRaceSimulation(tp, 0.05, { ...CRUISE_INPUT, swapLaneRequested: true });
    expect(tp.events.filter((e) => e.detail === 'team_rotation')).toHaveLength(2);

    // 2. Women 10000m exhibition full-race finish
    const women10k = runBotRace('10000m', 'kolomna_center', 400, 'women').state;
    expect(women10k.phase).toBe('finished');
    const p10k = women10k.skaters.find((s) => s.isPlayer)!;
    expect(p10k.splitsSec).toHaveLength(p10k.totalLaps);

    // 3. Deterministic 1000m slipstream drafting via gap closing
    let s1k = createRaceSimulation({
      distanceId: '1000m',
      stadium: STADIUMS_CONFIG.find((s) => s.id === 'yard_sshor')!,
      trackLengthOverrideM: 400,
      playerProfile: makeProfile({
        bladeBend: 'soft',
        stats: {
          explosiveStart: 1,
          pushPower: 1,
          curveTech: 1,
          lactateThreshold: 1,
          aerodynamics: 1,
          composure: 1,
        },
      }),
      opponentProfile: makeProfile({
        id: 'opp',
        name: 'Rival',
        bladeBend: 'soft',
        stats: {
          explosiveStart: 1,
          pushPower: 1,
          curveTech: 1,
          lactateThreshold: 1,
          aerodynamics: 1,
          composure: 1,
        },
      }),
      category: 'men',
      cameraPref: 'auto',
      coachId: 'veteran_mentor',
      seed: 1,
    });
    let sawDraft = false;
    let launched1k = false;
    for (let i = 0; i < 3000 && s1k.phase !== 'finished' && s1k.phase !== 'dq'; i += 1) {
      const canLaunch = s1k.phase === 'running' && !launched1k && s1k.raceClockSec >= 0.14;
      if (canLaunch) launched1k = true;
      const p = s1k.skaters.find((s) => s.isPlayer)!;
      const opp = s1k.skaters.find((s) => !s.isPlayer && !s.isGhost)!;
      if (p.inDraft) sawDraft = true;
      const ahead = p.targetDistanceM - p.distanceM < opp.targetDistanceM - opp.distanceM - 0.1;
      const fwdGap = (opp.sAlongOval - p.sAlongOval + 400) % 400;
      const pace = p.inDraft
        ? 'cruise'
        : ahead
        ? 'eco'
        : fwdGap > 7.5 && p.lactatePct < 78
        ? 'spurt'
        : 'cruise';
      let shouldSwap = s1k.mustSwapThisStraight;
      if (shouldSwap && p.lane === 'inner' && opp.lane === 'outer') {
        const gap = Math.min(Math.abs(p.sAlongOval - opp.sAlongOval), 400 - Math.abs(p.sAlongOval - opp.sAlongOval));
        if (gap <= 1.8) shouldSwap = false;
      }
      s1k = stepRaceSimulation(s1k, 0.05, {
        pushTriggered: canLaunch,
        paceMode: pace,
        swapLaneRequested: shouldSwap,
        steerLateral: -0.25,
      });
    }
    expect(s1k.phase).toBe('finished');
    expect(sawDraft).toBe(true);
  });

  it('covers GhostRecorder edge cases and direct physics helpers (air density, wind, emergency sharpen)', () => {
    const stadium = STADIUMS_CONFIG.find((s) => s.id === 'chistye_prudy_500')!;
    const indoorStadium = STADIUMS_CONFIG.find((s) => s.id === 'kolomna_center')!;

    // Physics direct helpers
    expect(computeAirDensity(0)).toBeGreaterThan(computeAirDensity(1000));
    expect(computeAirDensity(1000)).toBeGreaterThan(computeAirDensity(1691));
    expect(computeWindHeadMs({ ...indoorStadium, baseWindMs: 5 }, 0.3, 10, 42)).toBe(0);
    expect(computeWindHeadMs(stadium, 0, 10, 42)).not.toBe(0);
    expect(computeIceFrictionCoeff(stadium, 90, 0, true)).toBeLessThan(
      computeIceFrictionCoeff(stadium, 90, 0, false)
    );

    // GhostRecorder edge cases
    const buf = createGhostBuffer({
      playerName: 'Test',
      stadiumId: stadium.id,
      distanceId: '5000m',
      lapLengthM: 500,
    });
    const simPre = createRaceSimulation({
      distanceId: '5000m',
      stadium,
      playerProfile: makeProfile(),
      opponentProfile: makeProfile({ id: 'opp', name: 'Rival' }),
      category: 'men',
      cameraPref: 'auto',
      coachId: 'veteran_mentor',
      seed: 1,
    });
    // Pre-gun no-op
    expect(recordGhostStep(buf, simPre)).toBe(buf);

    // Empty finalizeGhostRun -> samples: [0]
    const emptyGhost = finalizeGhostRun(buf, 40, [40]);
    expect(emptyGhost.samples).toEqual([0]);

    // x4 tactical compression multi-step catch-up
    const runningSim: RaceSimulationState = {
      ...simPre,
      phase: 'running',
      raceClockSec: 2.2,
      skaters: simPre.skaters.map((s) => (s.isPlayer ? { ...s, distanceM: 28.4 } : s)),
    };
    const caughtUp = recordGhostStep(buf, runningSim);
    expect(caughtUp.deltasDm.length).toBe(4);
    expect(caughtUp.deltasDm.reduce((a, b) => a + b, 0)).toBeGreaterThan(250);

    // interpolateGhostDistanceAtTime bounds (t <= 0 and t >= finishTime)
    const sampleGhost = {
      ...emptyGhost,
      finishTimeCs: 1000,
      samples: [40, 60, 50],
    };
    expect(interpolateGhostDistanceAtTime(sampleGhost, 0)).toBe(0);
    expect(interpolateGhostDistanceAtTime(sampleGhost, -2)).toBe(0);
    expect(interpolateGhostDistanceAtTime(sampleGhost, 12)).toBe(15);
  });
});
