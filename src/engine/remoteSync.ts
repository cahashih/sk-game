import type {
  RemoteKnockdownMessage,
  RemoteRaceStateMessage,
  RoomStartMessage,
} from '../sdk/onlineRaceClient';
import type { RaceSimulationState, RemoteHumanSlotConfig } from '../types/domain';
import {
  roundToCentisecond,
  type InternalRaceSimulationState,
  type SkaterRuntimeMeta,
} from './raceRuntime';

export interface RemotePeerSnapshot {
  state: RemoteRaceStateMessage;
  receivedAtMs: number;
}

export interface RemotePeerFinish {
  finishTimeSec: number | null;
  disqualified: boolean;
  disqualReason?: string | null;
  sprintPoints: number;
}

function toRemoteSlot(peer: RoomStartMessage['peers'][number]): RemoteHumanSlotConfig {
  return {
    playerId: peer.playerId,
    name: peer.name,
    faceId: peer.faceId,
    suitColorHex: peer.suitColorHex,
    lane: peer.lane,
    packSlot: peer.packSlot,
    teamId: peer.teamId,
  };
}

/**
 * Maps server `room_start` peers onto the exact skater IDs expected by `raceSetup.ts`:
 * - paired distances: `opponent`
 * - team_pursuit: `opponent_1`
 * - mass_start: `i === 0 ? rival_${playerPackSlot} : rival_${i}`
 */
export function buildRemoteHumanSlots(
  msg: RoomStartMessage,
  playerPackSlot?: number
): Record<string, RemoteHumanSlotConfig> {
  const slots: Record<string, RemoteHumanSlotConfig> = {};
  if (msg.distanceId === 'mass_start') {
    const pSlot = Math.max(0, Math.floor(playerPackSlot ?? msg.you.packSlot ?? 0));
    for (const peer of msg.peers) {
      if (typeof peer.packSlot !== 'number' || peer.packSlot === pSlot) continue;
      const slotId = peer.packSlot === 0 ? `rival_${pSlot}` : `rival_${peer.packSlot}`;
      slots[slotId] = toRemoteSlot(peer);
    }
    return slots;
  }

  const firstPeer = msg.peers[0];
  if (!firstPeer) return slots;
  if (msg.distanceId === 'team_pursuit') {
    slots.opponent_1 = toRemoteSlot(firstPeer);
    return slots;
  }
  slots.opponent = toRemoteSlot(firstPeer);
  return slots;
}

function wrapOvalS(s: number, lapLengthM: number): number {
  if (lapLengthM <= 0) return 0;
  return ((s % lapLengthM) + lapLengthM) % lapLengthM;
}

/**
 * Blends live remote peer telemetry, finish messages, disconnects, and incoming knockdowns
 * into both `skaters` and `_internal.skaterRuntime` so visuals, collisions, finish rules,
 * and bot takeover on disconnect stay consistent.
 */
export function applyRemotePeerUpdates(
  rawState: RaceSimulationState,
  opts: {
    dtSec: number;
    nowMs: number;
    myRoomPlayerId: string | null;
    remoteStates: ReadonlyMap<string, RemotePeerSnapshot>;
    remoteFinishes: ReadonlyMap<string, RemotePeerFinish>;
    disconnectedPeers: ReadonlySet<string>;
    pendingKnockdown: RemoteKnockdownMessage | null;
  }
): RaceSimulationState {
  const state = rawState as InternalRaceSimulationState;
  const meta = state._internal;
  if (!meta) return rawState;

  const lapL = Math.max(1, state.geometry.lapLengthM);
  const alpha = 1 - Math.exp(-14 * Math.max(0.001, opts.dtSec));
  const kd = opts.pendingKnockdown;

  let changed = false;
  let runtimeChanged = false;
  const nextRuntime: Record<string, SkaterRuntimeMeta> = { ...meta.skaterRuntime };

  const updatedSkaters = state.skaters.map((sk) => {
    if (
      sk.isPlayer &&
      kd &&
      (!kd.victimPlayerId ||
        (opts.myRoomPlayerId !== null && kd.victimPlayerId === opts.myRoomPlayerId) ||
        kd.victimSkaterId === 'player')
    ) {
      changed = true;
      const nextFall = Math.max(sk.fallRemaining ?? 0, 1.3);
      const prevRt = nextRuntime[sk.id];
      if (prevRt) {
        nextRuntime[sk.id] = {
          ...prevRt,
          fallRemaining: Math.max(prevRt.fallRemaining, nextFall),
          fallCause: 'knockdown',
        };
        runtimeChanged = true;
      }
      return {
        ...sk,
        fallRemaining: nextFall,
        fallCause: 'knockdown' as const,
        speedMs: (sk.fallRemaining ?? 0) > 0 ? sk.speedMs : sk.speedMs * 0.65,
      };
    }

    if (!sk.isRemoteHuman || !sk.remotePlayerId) return sk;

    const fin = opts.remoteFinishes.get(sk.remotePlayerId);
    const snap = opts.remoteStates.get(sk.remotePlayerId);

    if (
      opts.disconnectedPeers.has(sk.remotePlayerId) &&
      !fin &&
      sk.finishTimeSec === null &&
      sk.disqualReason === null
    ) {
      changed = true;
      const prevRt = nextRuntime[sk.id];
      if (prevRt) {
        nextRuntime[sk.id] = {
          ...prevRt,
          hasLaunched: sk.distanceM > 0.05 || sk.speedMs > 0.1,
          coveredCanonicalS:
            prevRt.canonicalTotalS * Math.min(1, sk.distanceM / Math.max(1, sk.targetDistanceM)),
        };
        runtimeChanged = true;
      }
      return { ...sk, isRemoteHuman: false };
    }

    if (!fin && !snap) return sk;

    let nextSk = sk;
    const prevRt = nextRuntime[sk.id];
    let rtUpdate: SkaterRuntimeMeta | null = prevRt ? { ...prevRt } : null;

    if (fin) {
      changed = true;
      if (fin.disqualified) {
        nextSk = {
          ...nextSk,
          disqualReason: fin.disqualReason ?? nextSk.disqualReason ?? 'race.dqFalseStart',
          sprintPoints: fin.sprintPoints,
          speedMs: 0,
          cadenceRpm: 0,
          fallRemaining: 0,
          boosting: false,
        };
        if (rtUpdate) rtUpdate.fallRemaining = 0;
      } else {
        const finalTime = fin.finishTimeSec ?? nextSk.finishTimeSec;
        const nextSplits = [...nextSk.splitsSec];
        if (finalTime !== null) {
          while (nextSplits.length < nextSk.totalLaps) {
            nextSplits.push(finalTime);
          }
        }
        nextSk = {
          ...nextSk,
          finishTimeSec: finalTime,
          splitsSec: nextSplits,
          sprintPoints: fin.sprintPoints,
          distanceM: nextSk.targetDistanceM,
          sAlongOval: rtUpdate?.finishLineS ?? 0,
          currentLap: nextSk.totalLaps,
          lapProgress: 1,
          speedMs: 0,
          cadenceRpm: 0,
          fallRemaining: 0,
          boosting: false,
        };
        if (rtUpdate) {
          rtUpdate.hasLaunched = true;
          rtUpdate.coveredCanonicalS = rtUpdate.canonicalTotalS;
          rtUpdate.fallRemaining = 0;
        }
      }
    }

    if (snap && !fin && sk.finishTimeSec === null && sk.disqualReason === null) {
      const st = snap.state;
      const peerDone = Boolean(st.finished);
      const ageSec = peerDone ? 0 : Math.min(0.35, Math.max(0, (opts.nowMs - snap.receivedAtMs) / 1000));
      const targetDist = peerDone
        ? nextSk.targetDistanceM
        : Math.min(nextSk.targetDistanceM, Math.max(0, st.distanceM + st.speedMs * ageSec));
      const targetS = peerDone
        ? (rtUpdate?.finishLineS ?? 0)
        : wrapOvalS(st.sAlongOval + st.speedMs * ageSec, lapL);

      let ds = targetS - nextSk.sAlongOval;
      if (ds > lapL / 2) ds -= lapL;
      if (ds < -lapL / 2) ds += lapL;
      const nextS = peerDone ? targetS : wrapOvalS(nextSk.sAlongOval + ds * alpha, lapL);
      const nextDist = peerDone
        ? nextSk.targetDistanceM
        : nextSk.distanceM + (targetDist - nextSk.distanceM) * alpha;
      const nextLat = nextSk.lateralOffsetM + (st.lateralOffsetM - nextSk.lateralOffsetM) * alpha;
      const nextFall = st.fallRemaining > 0 && !peerDone ? Math.max(0, st.fallRemaining - ageSec) : 0;
      const nextSpeed = peerDone ? 0 : Math.max(0, st.speedMs);
      const nextCadence = nextSpeed > 0.5 && nextFall <= 0 ? Math.min(115, 38 + nextSpeed * 4.5) : 0;
      const remainingM = Math.max(0, nextSk.targetDistanceM - nextDist);
      const nextLap = peerDone
        ? nextSk.totalLaps
        : Math.min(
            nextSk.totalLaps,
            Math.max(1, nextSk.totalLaps - Math.floor(Math.max(0, remainingM - 1e-6) / lapL))
          );
      const nextLapProgress = peerDone ? 1 : nextS / lapL;
      const nextSplits = nextLap > nextSk.currentLap ? [...nextSk.splitsSec] : nextSk.splitsSec;
      if (nextLap > nextSk.currentLap) {
        const splitTime = roundToCentisecond(st.t);
        while (nextSplits.length < nextLap - 1) {
          nextSplits.push(splitTime);
        }
      }

      changed = true;
      nextSk = {
        ...nextSk,
        distanceM: nextDist,
        sAlongOval: nextS,
        lateralOffsetM: nextLat,
        lane: st.lane,
        speedMs: nextSpeed,
        cadenceRpm: nextCadence,
        currentLap: nextLap,
        lapProgress: nextLapProgress,
        splitsSec: nextSplits,
        fallRemaining: nextFall,
        boosting: peerDone ? false : Boolean(st.boosting),
        paceMode: st.paceMode ?? nextSk.paceMode,
      };
      if (rtUpdate) {
        rtUpdate.hasLaunched = nextDist > 0.05 || nextSpeed > 0.1 || peerDone;
        rtUpdate.coveredCanonicalS =
          rtUpdate.canonicalTotalS * Math.min(1, nextDist / Math.max(1, nextSk.targetDistanceM));
        rtUpdate.fallRemaining = nextFall;
      }
    }

    if (rtUpdate) {
      nextRuntime[sk.id] = rtUpdate;
      runtimeChanged = true;
    }
    return nextSk;
  });

  if (!changed) return rawState;

  const anyRemoteLeft = updatedSkaters.some((s) => s.isRemoteHuman);
  return {
    ...state,
    skaters: updatedSkaters,
    hasLiveHumanPeer: anyRemoteLeft,
    _internal: runtimeChanged ? { ...meta, skaterRuntime: nextRuntime } : meta,
  } as InternalRaceSimulationState;
}
