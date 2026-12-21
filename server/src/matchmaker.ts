import crypto from 'node:crypto';
import { compareEvskRanks, EVSK_RANKS } from '../../src/config/evsk';
import type { DistanceId, EvskRankId, LaneId, SkaterCategory } from '../../src/types/domain';

export interface MatchTransport {
  readonly readyState: number;
  send(data: string): void;
  id?: string;
}

export interface MatchmakerOptions {
  rankExpandMs?: number;
  exactMatchMs?: number;
  fallbackMs?: number;
  tickMs?: number;
  cleanupDelayMs?: number;
  startLeadMs?: number;
  maxStateRatePerSec?: number;
}

interface QueueEntry {
  socket: MatchTransport;
  playerId: string;
  name: string;
  faceId?: number;
  suitColorHex?: string;
  rank: EvskRankId;
  rankOrder: number;
  stadiumId: string;
  distanceId: DistanceId;
  lapLengthM: number;
  category: SkaterCategory;
  queueKey: string;
  joinedAtMs: number;
  lastStateSentAtMs: number;
}

interface RoomPeer {
  socket: MatchTransport;
  playerId: string;
  name: string;
  faceId?: number;
  suitColorHex?: string;
  lane: LaneId;
  packSlot?: number;
  startStraight?: 'finish' | 'back';
  teamId?: 'player' | 'opponent';
  connected: boolean;
  finished: boolean;
  stateTimestamps: number[];
}

interface ActiveRoom {
  roomId: string;
  stadiumId: string;
  distanceId: DistanceId;
  lapLengthM: number;
  category: SkaterCategory;
  seed: number;
  startAtServerMs: number;
  peers: Map<string, RoomPeer>;
  cleanupTimer: ReturnType<typeof setTimeout> | null;
}

function safeSend(socket: MatchTransport, payload: Record<string, unknown>): void {
  if (socket.readyState === 1) {
    try {
      socket.send(JSON.stringify(payload));
    } catch {
      // Ignore send errors on closing sockets
    }
  }
}

function parseRankOrder(rank: string | undefined): { rank: EvskRankId; order: number } {
  if (rank && rank in EVSK_RANKS) {
    const id = rank as EvskRankId;
    return { rank: id, order: EVSK_RANKS[id].order };
  }
  return { rank: 'none', order: compareEvskRanks('none', 'none') };
}

function shuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export class Matchmaker {
  private readonly exactMatchMs: number;
  private readonly fallbackMs: number;
  private readonly cleanupDelayMs: number;
  private readonly startLeadMs: number;
  private readonly maxStateRatePerSec: number;
  private readonly queues = new Map<string, QueueEntry[]>();
  private readonly socketToQueueKey = new Map<MatchTransport, string>();
  private readonly socketToRoom = new Map<MatchTransport, { roomId: string; playerId: string }>();
  private readonly rooms = new Map<string, ActiveRoom>();
  private readonly tickTimer: ReturnType<typeof setInterval>;

  constructor(opts: MatchmakerOptions = {}) {
    this.exactMatchMs = opts.exactMatchMs ?? opts.rankExpandMs ?? 2500;
    this.fallbackMs = opts.fallbackMs ?? 12_000;
    this.cleanupDelayMs = opts.cleanupDelayMs ?? 30_000;
    this.startLeadMs = opts.startLeadMs ?? 1000;
    this.maxStateRatePerSec = opts.maxStateRatePerSec ?? 25;
    const tickMs = opts.tickMs ?? 200;
    this.tickTimer = setInterval(() => this.tick(), tickMs);
    this.tickTimer.unref?.();
  }

  public getStats(): { queued: number; rooms: number; activeRoomPeers: number } {
    let queued = 0;
    for (const q of this.queues.values()) queued += q.length;
    let activeRoomPeers = 0;
    for (const r of this.rooms.values()) {
      for (const p of r.peers.values()) {
        if (p.connected) activeRoomPeers += 1;
      }
    }
    return { queued, rooms: this.rooms.size, activeRoomPeers };
  }

  public handleMessage(socket: MatchTransport, raw: string, resolvedUserId?: string): void {
    let msg: Record<string, unknown>;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return;
      msg = parsed as Record<string, unknown>;
    } catch {
      return;
    }

    const type = String(msg.type ?? '');
    if (type === 'ping') {
      safeSend(socket, { type: 'pong', serverTimeMs: Date.now() });
      return;
    }
    if (type === 'mm_join') {
      this.handleJoin(socket, msg, resolvedUserId);
      return;
    }
    if (type === 'mm_cancel') {
      this.removeFromQueue(socket);
      safeSend(socket, { type: 'mm_cancelled' });
      return;
    }
    if (type === 'race_state') {
      this.handleRaceState(socket, msg);
      return;
    }
    if (type === 'race_knockdown') {
      this.handleKnockdown(socket, msg);
      return;
    }
    if (type === 'race_finish') {
      this.handleFinish(socket, msg);
      return;
    }
  }

  public handleDisconnect(socket: MatchTransport): void {
    this.removeFromQueue(socket);
    const membership = this.socketToRoom.get(socket);
    if (!membership) return;
    this.socketToRoom.delete(socket);
    const room = this.rooms.get(membership.roomId);
    if (!room) return;
    const peer = room.peers.get(membership.playerId);
    if (peer) {
      peer.connected = false;
    }
    for (const other of room.peers.values()) {
      if (other.playerId !== membership.playerId && other.connected) {
        safeSend(other.socket, {
          type: 'peer_disconnected',
          roomId: room.roomId,
          playerId: membership.playerId,
        });
      }
    }
    const anyConnected = Array.from(room.peers.values()).some((p) => p.connected);
    if (!anyConnected) {
      this.scheduleCleanup(room, Math.min(this.cleanupDelayMs, 5000));
    }
  }

  public destroy(): void {
    clearInterval(this.tickTimer);
    for (const room of this.rooms.values()) {
      if (room.cleanupTimer) clearTimeout(room.cleanupTimer);
    }
    this.rooms.clear();
    this.queues.clear();
    this.socketToQueueKey.clear();
    this.socketToRoom.clear();
  }

  private handleJoin(socket: MatchTransport, msg: Record<string, unknown>, resolvedUserId?: string): void {
    this.removeFromQueue(socket);
    const stadiumId = String(msg.stadiumId ?? 'yard_sshor').slice(0, 64);
    const distanceId = String(msg.distanceId ?? '500m') as DistanceId;
    const lapLengthM = Math.max(250, Math.min(600, Number(msg.lapLengthM) || 400));
    const category: SkaterCategory = msg.category === 'women' ? 'women' : 'men';
    const rawId = resolvedUserId || (typeof msg.playerId === 'string' && msg.playerId.trim() ? msg.playerId.trim() : '');
    const playerId = (rawId || `p_${crypto.randomBytes(6).toString('hex')}`).slice(0, 64);
    const name = (typeof msg.name === 'string' ? msg.name.trim() : '').slice(0, 24) || 'Skater';
    const faceId = typeof msg.faceId === 'number' && Number.isFinite(msg.faceId) ? Math.floor(msg.faceId) : undefined;
    const suitColorHex =
      typeof msg.suitColorHex === 'string' && /^#[0-9a-fA-F]{6}$/.test(msg.suitColorHex)
        ? msg.suitColorHex
        : undefined;
    const { rank, order } = parseRankOrder(typeof msg.rank === 'string' ? msg.rank : undefined);

    const queueKey = distanceId;
    const entry: QueueEntry = {
      socket,
      playerId,
      name,
      faceId,
      suitColorHex,
      rank,
      rankOrder: order,
      stadiumId,
      distanceId,
      lapLengthM,
      category,
      queueKey,
      joinedAtMs: Date.now(),
      lastStateSentAtMs: 0,
    };

    const existing = this.queues.get(queueKey) ?? [];
    // Deduplicate only by socket so two browser tabs / devices on the same account can match
    const filtered = existing.filter((e) => e.socket !== socket);
    filtered.push(entry);
    this.queues.set(queueKey, filtered);
    this.socketToQueueKey.set(socket, queueKey);

    safeSend(socket, {
      type: 'mm_searching',
      queueKey,
      position: filtered.length,
      queuedCount: filtered.length,
    });
    this.tryMatchQueue(queueKey, Date.now());
  }

  private removeFromQueue(socket: MatchTransport): void {
    const key = this.socketToQueueKey.get(socket);
    if (!key) return;
    this.socketToQueueKey.delete(socket);
    const list = this.queues.get(key);
    if (!list) return;
    const next = list.filter((e) => e.socket !== socket);
    if (next.length === 0) {
      this.queues.delete(key);
    } else {
      this.queues.set(key, next);
    }
  }

  private tick(): void {
    const now = Date.now();
    for (const key of Array.from(this.queues.keys())) {
      this.tryMatchQueue(key, now);
    }
  }

  private isCompatible(a: QueueEntry, b: QueueEntry, nowMs: number): boolean {
    const waited = Math.max(nowMs - a.joinedAtMs, nowMs - b.joinedAtMs);
    if (waited >= this.exactMatchMs) return true;
    return (
      a.stadiumId === b.stadiumId &&
      a.lapLengthM === b.lapLengthM &&
      a.category === b.category &&
      Math.abs(a.rankOrder - b.rankOrder) <= 2
    );
  }

  private tryMatchQueue(queueKey: string, nowMs: number): void {
    const list = (this.queues.get(queueKey) ?? []).filter((e) => e.socket.readyState === 1);
    if (list.length === 0) {
      this.queues.delete(queueKey);
      return;
    }
    this.queues.set(queueKey, list);

    const sample = list[0];
    const isMassStart = sample.distanceId === 'mass_start';

    if (isMassStart) {
      if (list.length >= 6) {
        this.launchRoom(list.slice(0, 6), queueKey, nowMs);
        return;
      }
      const oldestWait = nowMs - Math.min(...list.map((e) => e.joinedAtMs));
      if (oldestWait >= this.fallbackMs) {
        if (list.length >= 2) {
          this.launchRoom(list.slice(0, 6), queueKey, nowMs);
        } else {
          const solo = list.shift()!;
          this.socketToQueueKey.delete(solo.socket);
          this.queues.delete(queueKey);
          safeSend(solo.socket, { type: 'mm_fallback_bots', waitedMs: nowMs - solo.joinedAtMs });
        }
      }
      return;
    }

    // Paired or team_pursuit: match 2 compatible humans immediately
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        if (this.isCompatible(list[i], list[j], nowMs)) {
          this.launchRoom([list[i], list[j]], queueKey, nowMs);
          // Recurse in case more pairs remain
          this.tryMatchQueue(queueKey, nowMs);
          return;
        }
      }
    }

    // Fallback to bots for any solo waiter who exceeded fallbackMs
    const remaining: QueueEntry[] = [];
    for (const entry of list) {
      if (nowMs - entry.joinedAtMs >= this.fallbackMs) {
        this.socketToQueueKey.delete(entry.socket);
        safeSend(entry.socket, { type: 'mm_fallback_bots', waitedMs: nowMs - entry.joinedAtMs });
      } else {
        remaining.push(entry);
      }
    }
    if (remaining.length === 0) {
      this.queues.delete(queueKey);
    } else {
      this.queues.set(queueKey, remaining);
    }
  }

  private launchRoom(entries: QueueEntry[], queueKey: string, nowMs: number): void {
    const pickedSet = new Set(entries);
    const left = (this.queues.get(queueKey) ?? []).filter((e) => !pickedSet.has(e));
    if (left.length === 0) {
      this.queues.delete(queueKey);
    } else {
      this.queues.set(queueKey, left);
    }
    for (const e of entries) {
      this.socketToQueueKey.delete(e.socket);
    }

    const first = entries[0];
    const roomId = `rm_${crypto.randomBytes(6).toString('hex')}`;
    const seed = crypto.randomInt(1, 2_147_000_000);
    const startAtServerMs = nowMs + this.startLeadMs;

    const isMassStart = first.distanceId === 'mass_start';
    const isTeamPursuit = first.distanceId === 'team_pursuit';

    const pairedLanes = Math.random() < 0.5 ? (['inner', 'outer'] as const) : (['outer', 'inner'] as const);
    const straights = Math.random() < 0.5 ? (['finish', 'back'] as const) : (['back', 'finish'] as const);
    const packSlots = shuffle([0, 1, 2, 3, 4, 5]);

    const peersMap = new Map<string, RoomPeer>();
    entries.forEach((e, idx) => {
      const peerId = peersMap.has(e.playerId) ? `${e.playerId}#${idx + 1}` : e.playerId;
      const peer: RoomPeer = {
        socket: e.socket,
        playerId: peerId,
        name: e.name,
        faceId: e.faceId,
        suitColorHex: e.suitColorHex,
        lane: isMassStart || isTeamPursuit ? 'inner' : pairedLanes[idx % 2],
        packSlot: isMassStart ? packSlots[idx % packSlots.length] : undefined,
        startStraight: isTeamPursuit ? straights[idx % 2] : undefined,
        teamId: isTeamPursuit ? (idx % 2 === 0 ? 'player' : 'opponent') : undefined,
        connected: true,
        finished: false,
        stateTimestamps: [],
      };
      peersMap.set(peer.playerId, peer);
      this.socketToRoom.set(e.socket, { roomId, playerId: peer.playerId });
    });

    const room: ActiveRoom = {
      roomId,
      stadiumId: first.stadiumId,
      distanceId: first.distanceId,
      lapLengthM: first.lapLengthM,
      category: first.category,
      seed,
      startAtServerMs,
      peers: peersMap,
      cleanupTimer: null,
    };
    this.rooms.set(roomId, room);

    const allPeers = Array.from(peersMap.values());
    for (const selfPeer of allPeers) {
      const others = allPeers
        .filter((p) => p.playerId !== selfPeer.playerId)
        .map((p) => ({
          playerId: p.playerId,
          name: p.name,
          faceId: p.faceId,
          suitColorHex: p.suitColorHex,
          lane: p.lane,
          packSlot: p.packSlot,
          startStraight: p.startStraight,
          teamId: p.teamId,
        }));
      safeSend(selfPeer.socket, {
        type: 'room_start',
        roomId,
        stadiumId: room.stadiumId,
        distanceId: room.distanceId,
        lapLengthM: room.lapLengthM,
        category: room.category,
        seed,
        startAtServerMs,
        startInMs: this.startLeadMs,
        you: {
          playerId: selfPeer.playerId,
          name: selfPeer.name,
          lane: selfPeer.lane,
          packSlot: selfPeer.packSlot,
          startStraight: selfPeer.startStraight,
          teamId: selfPeer.teamId,
        },
        peers: others,
      });
    }
  }

  private handleRaceState(socket: MatchTransport, msg: Record<string, unknown>): void {
    const membership = this.socketToRoom.get(socket);
    if (!membership) return;
    const room = this.rooms.get(membership.roomId);
    if (!room) return;
    const sender = room.peers.get(membership.playerId);
    if (!sender) return;

    const now = Date.now();
    sender.stateTimestamps = sender.stateTimestamps.filter((ts) => now - ts < 1000);
    if (sender.stateTimestamps.length >= this.maxStateRatePerSec) return;
    sender.stateTimestamps.push(now);

    const relay = {
      type: 'race_state',
      roomId: room.roomId,
      fromPlayerId: sender.playerId,
      t: Number(msg.t) || 0,
      distanceM: Number(msg.distanceM) || 0,
      sAlongOval: Number(msg.sAlongOval) || 0,
      lateralOffsetM: Number(msg.lateralOffsetM) || 0,
      lane: msg.lane === 'outer' ? 'outer' : 'inner',
      speedMs: Number(msg.speedMs) || 0,
      fallRemaining: Number(msg.fallRemaining) || 0,
      finished: Boolean(msg.finished),
    };
    for (const peer of room.peers.values()) {
      if (peer.playerId !== sender.playerId && peer.connected) {
        safeSend(peer.socket, relay);
      }
    }
  }

  private handleKnockdown(socket: MatchTransport, msg: Record<string, unknown>): void {
    const membership = this.socketToRoom.get(socket);
    if (!membership) return;
    const room = this.rooms.get(membership.roomId);
    if (!room) return;
    const sender = room.peers.get(membership.playerId);
    if (!sender) return;

    const relay = {
      type: 'race_knockdown',
      roomId: room.roomId,
      fromPlayerId: sender.playerId,
      victimPlayerId: typeof msg.victimPlayerId === 'string' ? msg.victimPlayerId : undefined,
      victimSkaterId: typeof msg.victimSkaterId === 'string' ? msg.victimSkaterId : undefined,
      cause: typeof msg.cause === 'string' ? msg.cause : 'knockdown',
      atSec: Number(msg.atSec) || 0,
    };
    for (const peer of room.peers.values()) {
      if (peer.playerId !== sender.playerId && peer.connected) {
        safeSend(peer.socket, relay);
      }
    }
  }

  private handleFinish(socket: MatchTransport, msg: Record<string, unknown>): void {
    const membership = this.socketToRoom.get(socket);
    if (!membership) return;
    const room = this.rooms.get(membership.roomId);
    if (!room) return;
    const sender = room.peers.get(membership.playerId);
    if (!sender) return;

    sender.finished = true;
    const relay = {
      type: 'race_finish',
      roomId: room.roomId,
      fromPlayerId: sender.playerId,
      finishTimeSec: typeof msg.finishTimeSec === 'number' ? msg.finishTimeSec : null,
      disqualified: Boolean(msg.disqualified),
      sprintPoints: Number(msg.sprintPoints) || 0,
    };
    for (const peer of room.peers.values()) {
      if (peer.playerId !== sender.playerId && peer.connected) {
        safeSend(peer.socket, relay);
      }
    }

    const allDone = Array.from(room.peers.values()).every((p) => p.finished || !p.connected);
    if (allDone) {
      this.scheduleCleanup(room, this.cleanupDelayMs);
    }
  }

  private scheduleCleanup(room: ActiveRoom, delayMs: number): void {
    if (room.cleanupTimer) return;
    room.cleanupTimer = setTimeout(() => {
      for (const peer of room.peers.values()) {
        this.socketToRoom.delete(peer.socket);
      }
      this.rooms.delete(room.roomId);
    }, delayMs);
    room.cleanupTimer.unref?.();
  }
}
