import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';

vi.mock('zustand', async () => {
  const actual = await vi.importActual<typeof import('zustand')>('zustand');
  return {
    ...actual,
    create: ((createState: unknown) => {
      if (!createState) return actual.create;
      const store = actual.create(createState as never);
      const patched = (selector: (s: unknown) => unknown = (s) => s) =>
        React.useSyncExternalStore(
          store.subscribe,
          () => selector(store.getState()),
          () => selector(store.getState())
        );
      Object.assign(patched, store);
      return patched;
    }) as typeof actual.create,
  };
});

import { createSkatingServer } from '../server/src/index';
import { getStadiumById } from '../src/config/stadiums';
import { applyRemotePeerUpdates, buildRemoteHumanSlots } from '../src/engine/remoteSync';
import { createRaceSimulation, stepRaceSimulation } from '../src/engine/raceSimulation';
import type { RoomResultsMessage, RoomStartMessage } from '../src/sdk/onlineRaceClient';
import { useGameStore } from '../src/store/gameStore';
import { ResultsScreen } from '../src/ui/screens/ResultsScreen';
import type { SkaterProfile } from '../src/types/domain';

function makeProfile(id: string, name: string, category: 'men' | 'women' = 'men'): SkaterProfile {
  return {
    id,
    name,
    category,
    stats: {
      explosiveStart: 20,
      pushPower: 20,
      curveTech: 20,
      lactateThreshold: 20,
      aerodynamics: 20,
      composure: 20,
    },
    form: 90,
    fatigue: 5,
    bladeSharpnessPct: 95,
    bladeBend: 'medium',
    gearMultipliers: { glideBonus: 0, curveGripBonus: 0, aeroBonus: 0, pushBonus: 0 },
  };
}

function wsOpen(url: string) {
  return new Promise<{
    ws: WebSocket;
    msgs: Record<string, unknown>[];
    waitFor: (type: string, timeoutMs?: number) => Promise<Record<string, unknown>>;
  }>((resolve, reject) => {
    const ws = new WebSocket(url);
    const msgs: Record<string, unknown>[] = [];
    const waiters: Array<{ type: string; res: (m: Record<string, unknown>) => void }> = [];

    ws.on('message', (data) => {
      const parsed = JSON.parse(data.toString()) as Record<string, unknown>;
      msgs.push(parsed);
      for (let i = waiters.length - 1; i >= 0; i -= 1) {
        if (waiters[i].type === parsed.type) {
          waiters.splice(i, 1)[0].res(parsed);
        }
      }
    });

    const waitFor = (type: string, timeoutMs = 4000) => {
      const existing = msgs.find((m) => m.type === type);
      if (existing) return Promise.resolve(existing);
      return new Promise<Record<string, unknown>>((res, rej) => {
        const timer = setTimeout(
          () => rej(new Error(`WS timeout waiting for ${type}; got ${msgs.map((x) => x.type).join(',')}`)),
          timeoutMs
        );
        waiters.push({
          type,
          res: (m) => {
            clearTimeout(timer);
            res(m);
          },
        });
      });
    };

    ws.on('open', () => resolve({ ws, msgs, waitFor }));
    ws.on('error', reject);
  });
}

async function openSse(baseUrl: string, clientId: string) {
  const controller = new AbortController();
  const res = await fetch(`${baseUrl}/api/online/stream?clientId=${encodeURIComponent(clientId)}`, {
    signal: controller.signal,
  });
  expect(res.status).toBe(200);
  const msgs: Record<string, unknown>[] = [];
  const waiters: Array<{ type: string; res: (m: Record<string, unknown>) => void }> = [];
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buf = '';

  const pump = (async () => {
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let idx = buf.indexOf('\n\n');
        while (idx >= 0) {
          const block = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          for (const line of block.split('\n')) {
            if (!line.startsWith('data:')) continue;
            const raw = line.slice(5).trim();
            if (!raw) continue;
            const parsed = JSON.parse(raw) as Record<string, unknown>;
            msgs.push(parsed);
            for (let i = waiters.length - 1; i >= 0; i -= 1) {
              if (waiters[i].type === parsed.type) {
                waiters.splice(i, 1)[0].res(parsed);
              }
            }
          }
          idx = buf.indexOf('\n\n');
        }
      }
    } catch {
      // Aborted on close
    }
  })();

  const waitFor = (type: string, timeoutMs = 4000) => {
    const existing = msgs.find((m) => m.type === type);
    if (existing) return Promise.resolve(existing);
    return new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`SSE timeout for ${type}; got ${msgs.map((x) => x.type).join(',')}`)),
        timeoutMs
      );
      waiters.push({
        type,
        res: (m) => {
          clearTimeout(timer);
          resolve(m);
        },
      });
    });
  };

  const send = async (message: Record<string, unknown>) => {
    const postRes = await fetch(`${baseUrl}/api/online/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId, message }),
    });
    expect(postRes.status).toBe(200);
  };

  const close = async () => {
    controller.abort();
    await pump;
  };

  return { waitFor, send, close };
}

describe('live multiplayer sync & matchmaking', () => {
  let ctx: Awaited<ReturnType<typeof createSkatingServer>>;
  let baseUrl: string;
  let wsUrl: string;

  beforeEach(async () => {
    ctx = await createSkatingServer({
      port: 0,
      host: '127.0.0.1',
      dataDir: ':memory:',
      envName: 'test',
      allowDevBypass: true,
      enforceWallClock: false,
      matchmaker: {
        exactMatchMs: 120,
        fallbackMs: 2500,
        tickMs: 40,
        startLeadMs: 150,
        readyTimeoutMs: 600,
        goLeadMs: 80,
        finishGraceMs: 2000,
      },
    });
    baseUrl = `http://127.0.0.1:${ctx.port}`;
    wsUrl = `ws://127.0.0.1:${ctx.port}/ws`;
  });

  afterEach(async () => {
    await ctx.close();
  });

  it('maps room_start peers to exact raceSetup skater slots for paired, team_pursuit, and mass_start', () => {
    const stadium = getStadiumById('vologda_lokomotiv');

    // Paired 500m
    const pairedMsg: RoomStartMessage = {
      roomId: 'rm_paired',
      stadiumId: stadium.id,
      distanceId: '500m',
      lapLengthM: 400,
      category: 'men',
      seed: 42,
      startAtServerMs: Date.now() + 1000,
      startInMs: 1000,
      you: { playerId: 'p1', name: 'Me', lane: 'inner' },
      peers: [{ playerId: 'p2', name: 'Olga', lane: 'outer', faceId: 3, suitColorHex: '#ff0044' }],
    };
    const pairedSlots = buildRemoteHumanSlots(pairedMsg);
    expect(pairedSlots.opponent?.playerId).toBe('p2');
    const pairedSim = createRaceSimulation({
      distanceId: '500m',
      stadium,
      trackLengthOverrideM: 400,
      playerProfile: makeProfile('p1', 'Me'),
      opponentProfile: makeProfile('opp', 'Bot'),
      category: 'men',
      cameraPref: 'tv_oval',
      coachId: 'veteran_mentor',
      playerStartLane: 'inner',
      remoteHumanSlots: pairedSlots,
      omitBotOpponent: true,
      seed: 42,
    });
    expect(pairedSim.hasLiveHumanPeer).toBe(true);
    const pairedOpp = pairedSim.skaters.find((s) => s.id === 'opponent');
    expect(pairedOpp?.isRemoteHuman).toBe(true);
    expect(pairedOpp?.remotePlayerId).toBe('p2');
    expect(pairedOpp?.name).toBe('Olga');
    expect(pairedOpp?.faceId).toBe(3);

    // Team pursuit
    const tpMsg: RoomStartMessage = {
      roomId: 'rm_tp',
      stadiumId: stadium.id,
      distanceId: 'team_pursuit',
      lapLengthM: 400,
      category: 'men',
      seed: 43,
      startAtServerMs: Date.now() + 1000,
      you: { playerId: 'p1', name: 'Me', lane: 'inner', startStraight: 'finish', teamId: 'player' },
      peers: [{ playerId: 'p2', name: 'Rival Captain', lane: 'inner', startStraight: 'back', teamId: 'opponent' }],
    };
    const tpSlots = buildRemoteHumanSlots(tpMsg);
    expect(tpSlots.opponent_1?.playerId).toBe('p2');
    const tpSim = createRaceSimulation({
      distanceId: 'team_pursuit',
      stadium,
      trackLengthOverrideM: 400,
      playerProfile: makeProfile('p1', 'Me'),
      opponentProfile: makeProfile('opp', 'Bot'),
      category: 'men',
      cameraPref: 'tv_oval',
      coachId: 'veteran_mentor',
      playerStartStraight: 'finish',
      remoteHumanSlots: tpSlots,
      seed: 43,
    });
    expect(tpSim.hasLiveHumanPeer).toBe(true);
    const tpOpp = tpSim.skaters.find((s) => s.id === 'opponent_1');
    expect(tpOpp?.isRemoteHuman).toBe(true);
    expect(tpOpp?.remotePlayerId).toBe('p2');

    // Mass start (player at slot 2, peer at slot 0 -> rival_2; peer at slot 4 -> rival_4)
    const msMsg: RoomStartMessage = {
      roomId: 'rm_ms',
      stadiumId: stadium.id,
      distanceId: 'mass_start',
      lapLengthM: 400,
      category: 'men',
      seed: 44,
      startAtServerMs: Date.now() + 1000,
      you: { playerId: 'p1', name: 'Me', lane: 'inner', packSlot: 2 },
      peers: [
        { playerId: 'p2', name: 'SlotZero', lane: 'inner', packSlot: 0 },
        { playerId: 'p3', name: 'SlotFour', lane: 'inner', packSlot: 4 },
      ],
    };
    const msSlots = buildRemoteHumanSlots(msMsg, 2);
    expect(msSlots.rival_2?.playerId).toBe('p2');
    expect(msSlots.rival_4?.playerId).toBe('p3');
    const msSim = createRaceSimulation({
      distanceId: 'mass_start',
      stadium,
      trackLengthOverrideM: 400,
      playerProfile: makeProfile('p1', 'Me'),
      opponentProfile: makeProfile('opp', 'Bot'),
      category: 'men',
      cameraPref: 'tv_oval',
      coachId: 'veteran_mentor',
      playerPackSlot: 2,
      remoteHumanSlots: msSlots,
      seed: 44,
    });
    expect(msSim.hasLiveHumanPeer).toBe(true);
    expect(msSim.skaters.find((s) => s.id === 'rival_2')?.isRemoteHuman).toBe(true);
    expect(msSim.skaters.find((s) => s.id === 'rival_2')?.remotePlayerId).toBe('p2');
    expect(msSim.skaters.find((s) => s.id === 'rival_4')?.isRemoteHuman).toBe(true);
    expect(msSim.skaters.find((s) => s.id === 'rival_4')?.remotePlayerId).toBe('p3');
  });

  it('matches mixed WS + SSE cross-stadium players, prevents AI launch, wraps oval sync, clears falls, and honors finish time', async () => {
    // Verify lobby presence tracking counts 2 distinct Hub tabs
    const sRes1 = await fetch(`${baseUrl}/api/online/status?presence=1&pid=tab_aaa`).then((r) => r.json());
    const sRes2 = await fetch(`${baseUrl}/api/online/status?presence=1&pid=tab_bbb`).then((r) => r.json());
    expect(sRes1.onlinePlayers).toBeGreaterThanOrEqual(1);
    expect(sRes2.onlinePlayers).toBeGreaterThanOrEqual(2);

    const p1 = await wsOpen(wsUrl);
    const p2 = await openSse(baseUrl, 'sse_live_2');

    // Different stadium + lapLength + division -> must still match after exactMatchMs
    p1.ws.send(JSON.stringify({
      type: 'mm_join',
      playerId: 'u_ws',
      name: 'Alice',
      rank: '1_jun',
      stadiumId: 'vologda_lokomotiv',
      distanceId: '500m',
      lapLengthM: 400,
      category: 'men',
    }));
    await p2.send({
      type: 'mm_join',
      playerId: 'u_sse',
      name: 'Bob',
      rank: 'ms',
      stadiumId: 'kolomna_center',
      distanceId: '500m',
      lapLengthM: 333,
      category: 'women',
    });

    const r1 = (await p1.waitFor('room_start')) as unknown as RoomStartMessage;
    const r2 = (await p2.waitFor('room_start')) as unknown as RoomStartMessage;
    expect(r1.roomId).toBe(r2.roomId);
    expect(r1.seed).toBe(r2.seed);
    expect(r1.stadiumId).toBe('vologda_lokomotiv');
    expect(r2.stadiumId).toBe('vologda_lokomotiv');
    expect(r1.lapLengthM).toBe(400);
    expect(r2.lapLengthM).toBe(400);
    expect(r1.startInMs).toBe(150);
    expect(r1.you.lane).not.toBe(r2.you.lane);

    // Build Player 1 sim from room_start
    const stadium = getStadiumById(r1.stadiumId);
    const slots = buildRemoteHumanSlots(r1, r1.you.packSlot);
    let sim = createRaceSimulation({
      distanceId: r1.distanceId,
      stadium,
      trackLengthOverrideM: r1.lapLengthM,
      playerProfile: makeProfile('u_ws', 'Alice'),
      opponentProfile: makeProfile('opp', 'Bot'),
      category: 'men',
      cameraPref: 'tv_oval',
      coachId: 'veteran_mentor',
      playerStartLane: r1.you.lane,
      remoteHumanSlots: slots,
      omitBotOpponent: true,
      seed: r1.seed,
    });
    expect(sim.hasLiveHumanPeer).toBe(true);

    // Advance past gun countdown (up to 6s of 0.1s steps) without pushing
    for (let i = 0; i < 60 && sim.phase !== 'running'; i += 1) {
      sim = stepRaceSimulation(sim, 0.1, {
        pushTriggered: false,
        swapLaneRequested: false,
        paceMode: 'cruise',
        steerLateral: 0,
      });
    }
    expect(sim.phase).toBe('running');
    // Step 0.5s past gun: remote human MUST NOT get fake AI launch speed
    for (let i = 0; i < 5; i += 1) {
      sim = stepRaceSimulation(sim, 0.1, {
        pushTriggered: false,
        swapLaneRequested: false,
        paceMode: 'cruise',
        steerLateral: 0,
      });
    }
    const oppBefore = sim.skaters.find((s) => s.id === 'opponent')!;
    expect(oppBefore.isRemoteHuman).toBe(true);
    expect(oppBefore.speedMs).toBe(0);
    expect(oppBefore.distanceM).toBe(0);

    // Relay state with lap wrap-around (near 398m -> 4m) and a fall
    await p2.send({
      type: 'race_state',
      roomId: r2.roomId,
      t: 31.2,
      distanceM: 404,
      sAlongOval: 4,
      lateralOffsetM: 2.5,
      lane: r2.you.lane,
      speedMs: 12.2,
      fallRemaining: 0.9,
      finished: false,
    });
    const stFall = await p1.waitFor('race_state');
    // Prime opp close to 398m on the oval to verify wrap-around moves forward across 0, not backwards
    sim = {
      ...sim,
      skaters: sim.skaters.map((s) => (s.id === 'opponent' ? { ...s, sAlongOval: 398, distanceM: 398 } : s)),
    };
    const now0 = performance.now();
    sim = applyRemotePeerUpdates(sim, {
      dtSec: 0.08,
      nowMs: now0,
      myRoomPlayerId: r1.you.playerId,
      remoteStates: new Map([
        [r2.you.playerId, { state: stFall as never, receivedAtMs: now0 }],
      ]),
      remoteFinishes: new Map(),
      disconnectedPeers: new Set(),
      pendingKnockdown: null,
    });
    const oppWrap = sim.skaters.find((s) => s.id === 'opponent')!;
    // Shortest-arc forward blend from 398 -> 4 crosses 400->0 (alpha ~ 0.67 => ~2.04m, never via 200m)
    expect(oppWrap.sAlongOval > 398 || oppWrap.sAlongOval <= 4).toBe(true);
    expect(oppWrap.fallRemaining).toBeCloseTo(0.9, 1);
    expect(oppWrap.cadenceRpm).toBe(0);

    // Subsequent tick with fallRemaining === 0 must clear fall and restore cadence
    sim = applyRemotePeerUpdates(sim, {
      dtSec: 0.08,
      nowMs: now0 + 100,
      myRoomPlayerId: r1.you.playerId,
      remoteStates: new Map([
        [
          r2.you.playerId,
          {
            state: {
              ...(stFall as Record<string, unknown>),
              distanceM: 408,
              sAlongOval: 8,
              fallRemaining: 0,
            } as never,
            receivedAtMs: now0 + 100,
          },
        ],
      ]),
      remoteFinishes: new Map(),
      disconnectedPeers: new Set(),
      pendingKnockdown: null,
    });
    const oppRecovered = sim.skaters.find((s) => s.id === 'opponent')!;
    expect(oppRecovered.fallRemaining).toBe(0);
    expect(oppRecovered.cadenceRpm).toBeGreaterThan(50);

    // Relay finish message -> exact finishTimeSec applied
    await p2.send({
      type: 'race_finish',
      roomId: r2.roomId,
      finishTimeSec: 39.42,
      disqualified: false,
      sprintPoints: 0,
    });
    const finMsg = await p1.waitFor('race_finish');
    sim = applyRemotePeerUpdates(sim, {
      dtSec: 0.05,
      nowMs: now0 + 200,
      myRoomPlayerId: r1.you.playerId,
      remoteStates: new Map(),
      remoteFinishes: new Map([
        [
          r2.you.playerId,
          {
            finishTimeSec: Number(finMsg.finishTimeSec),
            disqualified: Boolean(finMsg.disqualified),
            sprintPoints: Number(finMsg.sprintPoints) || 0,
          },
        ],
      ]),
      disconnectedPeers: new Set(),
      pendingKnockdown: null,
    });
    const oppDone = sim.skaters.find((s) => s.id === 'opponent')!;
    expect(oppDone.finishTimeSec).toBe(39.42);
    expect(oppDone.distanceM).toBe(oppDone.targetDistanceM);
    expect(oppDone.speedMs).toBe(0);

    p1.ws.close();
    await p2.close();
  });

  it('allows two tabs sharing the same playerId to match with distinct room peer IDs', async () => {
    const t1 = await wsOpen(wsUrl);
    const t2 = await wsOpen(wsUrl);

    t1.ws.send(JSON.stringify({
      type: 'mm_join',
      playerId: 'same_user_1',
      name: 'Tab1',
      rank: '1_jun',
      stadiumId: 'yard_sshor',
      distanceId: '500m',
      lapLengthM: 400,
      category: 'men',
    }));
    t2.ws.send(JSON.stringify({
      type: 'mm_join',
      playerId: 'same_user_1',
      name: 'Tab2',
      rank: '1_jun',
      stadiumId: 'yard_sshor',
      distanceId: '500m',
      lapLengthM: 400,
      category: 'men',
    }));

    const r1 = (await t1.waitFor('room_start')) as unknown as RoomStartMessage;
    const r2 = (await t2.waitFor('room_start')) as unknown as RoomStartMessage;
    expect(r1.roomId).toBe(r2.roomId);
    expect(r1.you.playerId).not.toBe(r2.you.playerId);
    expect(r1.peers[0].playerId).toBe(r2.you.playerId);
    expect(r2.peers[0].playerId).toBe(r1.you.playerId);
    expect(r1.you.lane).not.toBe(r2.you.lane);

    t1.ws.close();
    t2.ws.close();
  });

  it('synchronizes start with room_ready -> room_go barrier and falls back on slow peer timeout', async () => {
    const t1 = await wsOpen(wsUrl);
    const t2 = await wsOpen(wsUrl);

    t1.ws.send(JSON.stringify({
      type: 'mm_join',
      playerId: 'sync_a',
      name: 'Alpha',
      rank: '1_jun',
      stadiumId: 'yard_sshor',
      distanceId: '500m',
      lapLengthM: 400,
      category: 'men',
    }));
    t2.ws.send(JSON.stringify({
      type: 'mm_join',
      playerId: 'sync_b',
      name: 'Beta',
      rank: '1_jun',
      stadiumId: 'yard_sshor',
      distanceId: '500m',
      lapLengthM: 400,
      category: 'men',
    }));

    const r1 = (await t1.waitFor('room_start')) as unknown as RoomStartMessage;
    const r2 = (await t2.waitFor('room_start')) as unknown as RoomStartMessage;
    expect(r1.awaitReady).toBe(true);
    expect(r2.awaitReady).toBe(true);

    // Only P1 ready -> must NOT immediately receive room_go
    t1.ws.send(JSON.stringify({ type: 'room_ready', roomId: r1.roomId }));
    await new Promise((r) => setTimeout(r, 120));
    expect(t1.msgs.some((m) => m.type === 'room_go')).toBe(false);

    // P2 ready -> both immediately receive room_go
    t2.ws.send(JSON.stringify({ type: 'room_ready', roomId: r2.roomId }));
    const go1 = await t1.waitFor('room_go', 1000);
    const go2 = await t2.waitFor('room_go', 1000);
    expect(go1.roomId).toBe(r1.roomId);
    expect(go2.roomId).toBe(r2.roomId);
    expect(go1.goAtServerMs).toBe(go2.goAtServerMs);

    t1.ws.close();
    t2.ws.close();

    // Slow peer timeout fallback
    const t3 = await wsOpen(wsUrl);
    const t4 = await wsOpen(wsUrl);
    t3.ws.send(JSON.stringify({
      type: 'mm_join', playerId: 'slow_a', name: 'Fast', rank: '1_jun',
      stadiumId: 'yard_sshor', distanceId: '500m', lapLengthM: 400, category: 'men',
    }));
    t4.ws.send(JSON.stringify({
      type: 'mm_join', playerId: 'slow_b', name: 'Slow', rank: '1_jun',
      stadiumId: 'yard_sshor', distanceId: '500m', lapLengthM: 400, category: 'men',
    }));
    const r3 = (await t3.waitFor('room_start')) as unknown as RoomStartMessage;
    t3.ws.send(JSON.stringify({ type: 'room_ready', roomId: r3.roomId }));
    const goTimeout = await t3.waitFor('room_go', 2000);
    expect(goTimeout.roomId).toBe(r3.roomId);
    t3.ws.close();
    t4.ws.close();
  });

  it('broadcasts authoritative room_results, suppresses peer_disconnected after finish, and handles mid-race disconnects', async () => {
    const t1 = await wsOpen(wsUrl);
    const t2 = await wsOpen(wsUrl);

    t1.ws.send(JSON.stringify({
      type: 'mm_join', playerId: 'fin_a', name: 'Winner', rank: '1_jun',
      stadiumId: 'yard_sshor', distanceId: '500m', lapLengthM: 400, category: 'men',
    }));
    t2.ws.send(JSON.stringify({
      type: 'mm_join', playerId: 'fin_b', name: 'Chaser', rank: '1_jun',
      stadiumId: 'yard_sshor', distanceId: '500m', lapLengthM: 400, category: 'men',
    }));
    const r1 = (await t1.waitFor('room_start')) as unknown as RoomStartMessage;
    const r2 = (await t2.waitFor('room_start')) as unknown as RoomStartMessage;

    // P1 finishes first
    t1.ws.send(JSON.stringify({
      type: 'race_finish', roomId: r1.roomId, finishTimeSec: 38.50, disqualified: false, sprintPoints: 0,
    }));
    const res1 = (await t1.waitFor('room_results')) as unknown as RoomResultsMessage;
    expect(res1.allFinished).toBe(false);
    expect(res1.winnerPlayerId).toBe('fin_a');
    expect(res1.standings.find((s) => s.playerId === 'fin_a')?.finished).toBe(true);
    expect(res1.standings.find((s) => s.playerId === 'fin_b')?.finished).toBe(false);

    // P1 closes socket AFTER finishing -> P2 must NOT get peer_disconnected
    t1.ws.close();
    await new Promise((r) => setTimeout(r, 120));
    expect(t2.msgs.some((m) => m.type === 'peer_disconnected')).toBe(false);

    // P2 finishes slower -> gets final room_results with exact delta
    t2.ws.send(JSON.stringify({
      type: 'race_finish', roomId: r2.roomId, finishTimeSec: 40.12, disqualified: false, sprintPoints: 0,
    }));
    await new Promise((r) => setTimeout(r, 80));
    const finalMsgs = t2.msgs.filter((m) => m.type === 'room_results') as unknown as RoomResultsMessage[];
    const finalRes = finalMsgs[finalMsgs.length - 1];
    expect(finalRes.allFinished).toBe(true);
    expect(finalRes.winnerPlayerId).toBe('fin_a');
    expect(finalRes.standings[0].playerId).toBe('fin_a');
    expect(finalRes.standings[0].rank).toBe(1);
    expect(finalRes.standings[0].deltaSec).toBe(0);
    expect(finalRes.standings[1].playerId).toBe('fin_b');
    expect(finalRes.standings[1].rank).toBe(2);
    expect(finalRes.standings[1].deltaSec).toBe(1.62);
    t2.ws.close();

    // Disconnect before finish updates room_results for already-finished peer
    const t3 = await wsOpen(wsUrl);
    const t4 = await wsOpen(wsUrl);
    t3.ws.send(JSON.stringify({
      type: 'mm_join', playerId: 'dc_a', name: 'Finisher', rank: '1_jun',
      stadiumId: 'yard_sshor', distanceId: '500m', lapLengthM: 400, category: 'men',
    }));
    t4.ws.send(JSON.stringify({
      type: 'mm_join', playerId: 'dc_b', name: 'Dropper', rank: '1_jun',
      stadiumId: 'yard_sshor', distanceId: '500m', lapLengthM: 400, category: 'men',
    }));
    const r3 = (await t3.waitFor('room_start')) as unknown as RoomStartMessage;
    t3.ws.send(JSON.stringify({
      type: 'race_finish', roomId: r3.roomId, finishTimeSec: 39.00, disqualified: false, sprintPoints: 0,
    }));
    await t3.waitFor('room_results');
    t4.ws.close();
    await t3.waitFor('peer_disconnected', 1000);
    await new Promise((r) => setTimeout(r, 80));
    const afterDcMsgs = t3.msgs.filter((m) => m.type === 'room_results') as unknown as RoomResultsMessage[];
    const afterDc = afterDcMsgs[afterDcMsgs.length - 1];
    expect(afterDc.allFinished).toBe(true);
    expect(afterDc.standings.find((s) => s.playerId === 'dc_b')?.disconnected).toBe(true);
    t3.ws.close();
  });

  it('skips fake finish estimation for remote humans, keeps finished peer on disconnect, and keeps live false-start clock synced', () => {
    const stadium = getStadiumById('yard_sshor');
    let sim = createRaceSimulation({
      distanceId: '500m',
      stadium,
      trackLengthOverrideM: 400,
      playerProfile: makeProfile('p1', 'Me'),
      opponentProfile: makeProfile('opp', 'Bot'),
      category: 'men',
      cameraPref: 'tv_oval',
      coachId: 'veteran_mentor',
      playerStartLane: 'inner',
      remoteHumanSlots: {
        opponent: { playerId: 'p2', name: 'RivalHuman', lane: 'outer' },
      },
      omitBotOpponent: true,
      seed: 99,
    });

    // Advance to 'marks'
    for (let i = 0; i < 20 && sim.phase !== 'marks'; i += 1) {
      sim = stepRaceSimulation(sim, 0.05, {
        pushTriggered: false,
        swapLaneRequested: false,
        paceMode: 'cruise',
        steerLateral: 0,
      });
    }
    expect(sim.phase).toBe('marks');

    // 1st false start in live online race must NOT reset phase back to marks or zero out hold clock
    const prevElapsed = sim.holdElapsedSec;
    sim = stepRaceSimulation(sim, 0.05, {
      pushTriggered: true,
      swapLaneRequested: false,
      paceMode: 'cruise',
      steerLateral: 0,
    });
    expect(sim.phase).not.toBe('dq');
    expect(sim.holdElapsedSec).toBeGreaterThan(prevElapsed);
    expect(sim.events.some((e) => e.type === 'false_start' && e.detail === 'live_warning')).toBe(true);

    // 2nd false start -> DQ
    sim = stepRaceSimulation(sim, 0.05, {
      pushTriggered: true,
      swapLaneRequested: false,
      paceMode: 'cruise',
      steerLateral: 0,
    });
    expect(sim.phase).toBe('dq');

    // Check finish skips remote human & keeps finished peer intact on peer_disconnected
    let simFin = createRaceSimulation({
      distanceId: '500m',
      stadium,
      trackLengthOverrideM: 400,
      playerProfile: makeProfile('p1', 'Me'),
      opponentProfile: makeProfile('opp', 'Bot'),
      category: 'men',
      cameraPref: 'tv_oval',
      coachId: 'veteran_mentor',
      playerStartLane: 'inner',
      remoteHumanSlots: {
        opponent: { playerId: 'p2', name: 'RivalHuman', lane: 'outer' },
      },
      omitBotOpponent: true,
      seed: 100,
    });
    for (let i = 0; i < 80 && simFin.phase !== 'running'; i += 1) {
      simFin = stepRaceSimulation(simFin, 0.1, {
        pushTriggered: false, swapLaneRequested: false, paceMode: 'cruise', steerLateral: 0,
      });
    }
    // Put player 1m from finish line with remote human still far behind
    const rt = (simFin as unknown as { _internal: { skaterRuntime: Record<string, { coveredCanonicalS: number; canonicalTotalS: number; hasLaunched: boolean; mustSwapPass: boolean; inCrossoverNow: boolean; crossoverPasses: number }> } })._internal.skaterRuntime;
    rt.player.coveredCanonicalS = rt.player.canonicalTotalS - 0.2;
    rt.player.hasLaunched = true;
    rt.player.mustSwapPass = false;
    simFin = {
      ...simFin,
      skaters: simFin.skaters.map((s) =>
        s.isPlayer ? { ...s, distanceM: 499.8, speedMs: 12, sAlongOval: 399.8 } : s
      ),
    };
    simFin = stepRaceSimulation(simFin, 0.1, {
      pushTriggered: false, swapLaneRequested: false, paceMode: 'spurt', steerLateral: 0,
    });
    expect(simFin.phase).toBe('finished');
    const unfinishedOpp = simFin.skaters.find((s) => s.id === 'opponent')!;
    expect(unfinishedOpp.isRemoteHuman).toBe(true);
    expect(unfinishedOpp.finishTimeSec).toBeNull();

    // Apply finish, then simulate stale snap + peer_disconnected -> must stay finished & remote human
    const now = performance.now();
    simFin = applyRemotePeerUpdates(simFin, {
      dtSec: 0.05,
      nowMs: now,
      myRoomPlayerId: 'p1',
      remoteStates: new Map([
        [
          'p2',
          {
            state: {
              roomId: 'rm_x',
              fromPlayerId: 'p2',
              t: 12,
              distanceM: 120,
              sAlongOval: 120,
              lateralOffsetM: 2,
              lane: 'outer',
              speedMs: 10,
              fallRemaining: 0,
              finished: false,
            },
            receivedAtMs: now,
          },
        ],
      ]),
      remoteFinishes: new Map([
        ['p2', { finishTimeSec: 41.25, disqualified: false, sprintPoints: 0 }],
      ]),
      disconnectedPeers: new Set(['p2']),
      pendingKnockdown: null,
    });
    const finalOpp = simFin.skaters.find((s) => s.id === 'opponent')!;
    expect(finalOpp.isRemoteHuman).toBe(true);
    expect(finalOpp.finishTimeSec).toBe(41.25);
    expect(finalOpp.distanceM).toBe(500);
    expect(finalOpp.sAlongOval).toBe(0);
    expect(finalOpp.splitsSec.length).toBeGreaterThanOrEqual(1);
  });

  it('renders ResultsScreen online head-to-head standings card in pending and final states across RU/EN/TR', () => {
    const stadium = getStadiumById('yard_sshor');
    const baseSim = createRaceSimulation({
      distanceId: '500m',
      stadium,
      trackLengthOverrideM: 400,
      playerProfile: makeProfile('p1', 'Alice'),
      opponentProfile: makeProfile('opp', 'Bot'),
      category: 'men',
      cameraPref: 'tv_oval',
      coachId: 'veteran_mentor',
      playerStartLane: 'inner',
      remoteHumanSlots: {
        opponent: { playerId: 'p2', name: 'Bob', lane: 'outer' },
      },
      omitBotOpponent: true,
      seed: 7,
    });
    const doneSim = {
      ...baseSim,
      phase: 'finished' as const,
      skaters: baseSim.skaters.map((s) =>
        s.isPlayer ? { ...s, finishTimeSec: 36.78, distanceM: 500, splitsSec: [11.14, 36.78] } : s
      ),
    };
    const pendingRes: RoomResultsMessage = {
      roomId: 'rm_ui',
      allFinished: false,
      winnerPlayerId: 'p1',
      standings: [
        { rank: 1, playerId: 'p1', name: 'Alice', lane: 'inner', finishTimeSec: 36.78, disqualified: false, disqualReason: null, sprintPoints: 0, finished: true, disconnected: false, lastDistanceM: 500, deltaSec: 0 },
        { rank: 0, playerId: 'p2', name: 'Bob', lane: 'outer', finishTimeSec: null, disqualified: false, disqualReason: null, sprintPoints: 0, finished: false, disconnected: false, lastDistanceM: 310, deltaSec: null },
      ],
    };
    const finalRes: RoomResultsMessage = {
      roomId: 'rm_ui',
      allFinished: true,
      winnerPlayerId: 'p1',
      standings: [
        { rank: 1, playerId: 'p1', name: 'Alice', lane: 'inner', finishTimeSec: 36.78, disqualified: false, disqualReason: null, sprintPoints: 0, finished: true, disconnected: false, lastDistanceM: 500, deltaSec: 0 },
        { rank: 2, playerId: 'p2', name: 'Bob', lane: 'outer', finishTimeSec: 38.20, disqualified: false, disqualReason: null, sprintPoints: 0, finished: true, disconnected: false, lastDistanceM: 500, deltaSec: 1.42 },
      ],
    };

    for (const lang of ['ru', 'en', 'tr'] as const) {
      useGameStore.getState().setLanguage(lang);
      const pendingHtml = renderToStaticMarkup(
        React.createElement(ResultsScreen, {
          simState: doneSim,
          summary: null,
          recordedGhost: null,
          isLiveOnlineRace: true,
          liveRoomResults: pendingRes,
          myRoomPlayerId: 'p1',
          onRetryRewarded: () => {},
          onRaceAgain: () => {},
          onBackToHub: () => {},
        })
      );
      expect(pendingHtml).toContain('data-testid="online-results-card"');
      expect(pendingHtml).toContain('data-all-finished="false"');
      expect(pendingHtml).toContain('Alice');
      expect(pendingHtml).toContain('Bob');
      expect(pendingHtml).toContain('310');
      expect(pendingHtml).not.toMatch(/\bonline\.[a-zA-Z0-9_]+/);

      const finalHtml = renderToStaticMarkup(
        React.createElement(ResultsScreen, {
          simState: doneSim,
          summary: null,
          recordedGhost: null,
          isLiveOnlineRace: true,
          liveRoomResults: finalRes,
          myRoomPlayerId: 'p1',
          onRetryRewarded: () => {},
          onRaceAgain: () => {},
          onBackToHub: () => {},
        })
      );
      expect(finalHtml).toContain('data-all-finished="true"');
      expect(finalHtml).toContain('00:36.78');
      expect(finalHtml).toContain('00:38.20');
      expect(finalHtml).toContain('+1.42');
      expect(finalHtml).not.toMatch(/\bonline\.[a-zA-Z0-9_]+/);
    }
  });
});
