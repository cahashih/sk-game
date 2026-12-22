import type { DistanceId, EvskRankId, LaneId, PaceMode, SkaterCategory } from '../types/domain';
import { backendClient, resolveApiBaseUrl, resolveWsUrl } from './backendClient';

export interface OnlinePeerInfo {
  playerId: string;
  name: string;
  faceId?: number;
  suitColorHex?: string;
  lane: LaneId;
  packSlot?: number;
  startStraight?: 'finish' | 'back';
  teamId?: 'player' | 'opponent';
}

export interface RoomStartMessage {
  roomId: string;
  stadiumId: string;
  distanceId: DistanceId;
  lapLengthM: number;
  category: SkaterCategory;
  seed: number;
  startAtServerMs: number;
  startInMs?: number;
  awaitReady?: boolean;
  you: OnlinePeerInfo;
  peers: OnlinePeerInfo[];
}

export interface RoomGoMessage {
  roomId: string;
  goAtServerMs: number;
  goInMs: number;
}

export interface RoomStandingEntry {
  rank: number;
  playerId: string;
  name: string;
  lane: LaneId;
  finishTimeSec: number | null;
  disqualified: boolean;
  disqualReason: string | null;
  sprintPoints: number;
  finished: boolean;
  disconnected: boolean;
  lastDistanceM: number;
  deltaSec: number | null;
}

export interface RoomResultsMessage {
  roomId: string;
  allFinished: boolean;
  winnerPlayerId: string | null;
  standings: RoomStandingEntry[];
}

export interface RemoteRaceStateMessage {
  roomId: string;
  fromPlayerId: string;
  t: number;
  distanceM: number;
  sAlongOval: number;
  lateralOffsetM: number;
  lane: LaneId;
  speedMs: number;
  fallRemaining: number;
  finished: boolean;
  boosting?: boolean;
  paceMode?: PaceMode;
  seq?: number;
}

export interface RemoteKnockdownMessage {
  roomId: string;
  fromPlayerId: string;
  victimPlayerId?: string;
  victimSkaterId?: string;
  cause?: string;
  atSec: number;
}

export interface OnlineRaceCallbacks {
  onSearching?: (queuedCount?: number) => void;
  onTransportReady?: (mode: 'ws' | 'sse') => void;
  onRoomStart: (msg: RoomStartMessage) => void;
  onRoomGo?: (msg: RoomGoMessage) => void;
  onRoomResults?: (msg: RoomResultsMessage) => void;
  onFallbackBots: () => void;
  onRaceState?: (msg: RemoteRaceStateMessage) => void;
  onKnockdown?: (msg: RemoteKnockdownMessage) => void;
  onPeerFinish?: (msg: {
    fromPlayerId: string;
    finishTimeSec: number | null;
    disqualified: boolean;
    disqualReason?: string | null;
    sprintPoints: number;
  }) => void;
  onPeerDisconnected?: (playerId: string) => void;
}

interface JoinParams {
  playerId?: string | null;
  name: string;
  faceId?: number;
  suitColorHex?: string;
  rank: EvskRankId;
  stadiumId: string;
  distanceId: DistanceId;
  lapLengthM: number;
  category: SkaterCategory;
}

function makeClientId(): string {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return `sse_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export class OnlineRaceClient {
  private ws: WebSocket | null = null;
  private sse: EventSource | null = null;
  private sseClientId: string | null = null;
  private transportMode: 'ws' | 'sse' | null = null;
  private roomId: string | null = null;
  private closed = false;
  private fellBackToSse = false;
  private lastStateSentMs = 0;
  private stateSeq = 0;
  private statePostInFlight = false;
  private joinPayload: Record<string, unknown> | null = null;
  private openTimer: number | null = null;

  constructor(private readonly callbacks: OnlineRaceCallbacks) {}

  public getTransportMode(): 'ws' | 'sse' | null {
    return this.transportMode;
  }

  public connectAndJoin(params: JoinParams): boolean {
    this.joinPayload = {
      type: 'mm_join',
      playerId: params.playerId || undefined,
      name: params.name,
      faceId: params.faceId,
      suitColorHex: params.suitColorHex,
      rank: params.rank,
      stadiumId: params.stadiumId,
      distanceId: params.distanceId,
      lapLengthM: params.lapLengthM,
      category: params.category,
    };

    const url = resolveWsUrl(backendClient.getToken());
    if (!url || typeof WebSocket === 'undefined') {
      return this.connectViaSse();
    }

    let wsOpened = false;
    try {
      const ws = new WebSocket(url);
      this.ws = ws;
      this.openTimer = window.setTimeout(() => {
        if (!wsOpened && !this.closed) {
          this.teardownWs();
          this.fallbackToSseOrBots();
        }
      }, 1500);

      ws.onopen = () => {
        wsOpened = true;
        this.clearOpenTimer();
        if (this.closed) {
          ws.close();
          return;
        }
        this.transportMode = 'ws';
        this.callbacks.onTransportReady?.('ws');
        if (this.joinPayload) {
          ws.send(JSON.stringify(this.joinPayload));
        }
      };

      ws.onmessage = (event) => {
        if (this.closed) return;
        this.handleIncomingRaw(String(event.data));
      };

      ws.onerror = () => {
        this.clearOpenTimer();
        if (!wsOpened && !this.closed) {
          this.teardownWs();
          this.fallbackToSseOrBots();
        } else if (!this.roomId && !this.closed) {
          this.close();
          this.callbacks.onFallbackBots();
        }
      };

      ws.onclose = () => {
        this.clearOpenTimer();
        if (!wsOpened && !this.closed) {
          this.teardownWs();
          this.fallbackToSseOrBots();
        } else if (!this.roomId && !this.closed) {
          this.closed = true;
          this.callbacks.onFallbackBots();
        }
      };
      return true;
    } catch {
      this.clearOpenTimer();
      return this.fallbackToSseOrBots();
    }
  }

  private fallbackToSseOrBots(): boolean {
    if (this.closed) return false;
    if (this.fellBackToSse) {
      this.close();
      this.callbacks.onFallbackBots();
      return false;
    }
    this.fellBackToSse = true;
    return this.connectViaSse();
  }

  private connectViaSse(): boolean {
    if (typeof EventSource === 'undefined' || typeof fetch === 'undefined') {
      this.close();
      this.callbacks.onFallbackBots();
      return false;
    }

    const clientId = makeClientId();
    this.sseClientId = clientId;
    const token = backendClient.getToken();
    const apiBase = resolveApiBaseUrl();
    const qs = new URLSearchParams({ clientId });
    if (token) qs.set('token', token);
    const streamUrl = `${apiBase}/api/online/stream?${qs.toString()}`;

    let opened = false;
    try {
      const es = new EventSource(streamUrl);
      this.sse = es;
      this.openTimer = window.setTimeout(() => {
        if (!opened && !this.closed) {
          this.close();
          this.callbacks.onFallbackBots();
        }
      }, 2500);

      es.onopen = () => {
        if (opened || this.closed) return;
        opened = true;
        this.clearOpenTimer();
        this.transportMode = 'sse';
        this.callbacks.onTransportReady?.('sse');
        if (this.joinPayload) {
          void this.postSseMessage(this.joinPayload).then((ok) => {
            if (!ok && !this.roomId && !this.closed) {
              this.close();
              this.callbacks.onFallbackBots();
            }
          });
        }
      };

      es.onmessage = (event) => {
        if (this.closed) return;
        this.handleIncomingRaw(String(event.data));
      };

      es.onerror = () => {
        this.clearOpenTimer();
        if (this.closed) return;
        // Close immediately on any SSE error so EventSource never spins in a 302 reconnect loop.
        const hadRoom = Boolean(this.roomId);
        this.close();
        if (!hadRoom) {
          this.callbacks.onFallbackBots();
        }
      };
      return true;
    } catch {
      this.clearOpenTimer();
      this.close();
      this.callbacks.onFallbackBots();
      return false;
    }
  }

  private async postSseMessage(
    message: Record<string, unknown>,
    keepalive = false
  ): Promise<boolean> {
    if (!this.sseClientId || this.closed) return false;
    const isState = message.type === 'race_state';
    if (isState && !message.finished && this.statePostInFlight) return true;
    if (isState) this.statePostInFlight = true;
    const token = backendClient.getToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers['X-SK-Token'] = token;
    try {
      const res = await fetch(`${resolveApiBaseUrl()}/api/online/send`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ clientId: this.sseClientId, message }),
        ...(keepalive ? { keepalive: true } : {}),
      });
      return res.ok;
    } catch {
      return false;
    } finally {
      if (isState) this.statePostInFlight = false;
    }
  }

  private sendPayload(message: Record<string, unknown>, keepalive = false): void {
    if (this.transportMode === 'ws' && this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(message));
    } else if (this.transportMode === 'sse' && this.sseClientId && !this.closed) {
      void this.postSseMessage(message, keepalive);
    }
  }

  private handleIncomingRaw(raw: string): void {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }
    const type = String(msg.type ?? '');
    if (type === 'mm_searching') {
      this.callbacks.onSearching?.(typeof msg.queuedCount === 'number' ? msg.queuedCount : undefined);
    } else if (type === 'room_start') {
      this.roomId = String(msg.roomId ?? '');
      this.callbacks.onRoomStart(msg as unknown as RoomStartMessage);
    } else if (type === 'room_go') {
      this.callbacks.onRoomGo?.({
        roomId: String(msg.roomId ?? ''),
        goAtServerMs: Number(msg.goAtServerMs) || Date.now(),
        goInMs: Math.max(0, Number(msg.goInMs) || 0),
      });
    } else if (type === 'room_results') {
      this.callbacks.onRoomResults?.(msg as unknown as RoomResultsMessage);
    } else if (type === 'mm_fallback_bots') {
      this.close();
      this.callbacks.onFallbackBots();
    } else if (type === 'race_state') {
      this.callbacks.onRaceState?.(msg as unknown as RemoteRaceStateMessage);
    } else if (type === 'race_knockdown') {
      this.callbacks.onKnockdown?.(msg as unknown as RemoteKnockdownMessage);
    } else if (type === 'race_finish') {
      this.callbacks.onPeerFinish?.({
        fromPlayerId: String(msg.fromPlayerId ?? ''),
        finishTimeSec: typeof msg.finishTimeSec === 'number' ? msg.finishTimeSec : null,
        disqualified: Boolean(msg.disqualified),
        disqualReason: typeof msg.disqualReason === 'string' ? msg.disqualReason : null,
        sprintPoints: Number(msg.sprintPoints) || 0,
      });
    } else if (type === 'peer_disconnected') {
      this.callbacks.onPeerDisconnected?.(String(msg.playerId ?? ''));
    }
  }

  public sendRoomReady(): void {
    if (!this.roomId || !this.transportMode || this.closed) return;
    const payload = { type: 'room_ready', roomId: this.roomId };
    if (this.transportMode === 'ws' && this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    } else if (this.transportMode === 'sse' && this.sseClientId) {
      void this.postSseMessage(payload).then((ok) => {
        if (!ok && !this.closed && this.transportMode === 'sse') {
          window.setTimeout(() => {
            if (!this.closed && this.transportMode === 'sse') {
              void this.postSseMessage(payload);
            }
          }, 200);
        }
      });
    }
  }

  public sendRaceState(state: {
    t: number;
    distanceM: number;
    sAlongOval: number;
    lateralOffsetM: number;
    lane: LaneId;
    speedMs: number;
    fallRemaining?: number;
    finished?: boolean;
    boosting?: boolean;
    paceMode?: PaceMode;
  }): void {
    if (!this.roomId || !this.transportMode) return;
    const now = performance.now();
    const minIntervalMs = this.transportMode === 'sse' ? 120 : 66;
    if (now - this.lastStateSentMs < minIntervalMs && !state.finished) return;
    this.lastStateSentMs = now;
    this.stateSeq += 1;
    this.sendPayload({
      type: 'race_state',
      roomId: this.roomId,
      seq: this.stateSeq,
      ...state,
    });
  }

  public sendKnockdown(payload: {
    victimPlayerId?: string;
    victimSkaterId?: string;
    cause?: string;
    atSec: number;
  }): void {
    if (!this.roomId || !this.transportMode) return;
    this.sendPayload({
      type: 'race_knockdown',
      roomId: this.roomId,
      ...payload,
    });
  }

  public sendFinish(payload: {
    finishTimeSec: number | null;
    disqualified: boolean;
    disqualReason?: string | null;
    sprintPoints?: number;
  }): void {
    if (!this.roomId || !this.transportMode || this.closed) return;
    const body = {
      type: 'race_finish',
      roomId: this.roomId,
      ...payload,
    };
    if (this.transportMode === 'ws' && this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(body));
    } else if (this.transportMode === 'sse' && this.sseClientId) {
      void this.postSseMessage(body, true).then((ok) => {
        if (!ok && !this.closed && this.transportMode === 'sse') {
          window.setTimeout(() => {
            if (!this.closed && this.transportMode === 'sse') {
              void this.postSseMessage(body, true);
            }
          }, 250);
        }
      });
    }
  }

  public cancel(): void {
    if (!this.roomId && this.transportMode) {
      try {
        this.sendPayload({ type: 'mm_cancel' }, true);
      } catch {
        // Ignore
      }
    }
    this.close();
  }

  private clearOpenTimer(): void {
    if (this.openTimer !== null) {
      window.clearTimeout(this.openTimer);
      this.openTimer = null;
    }
  }

  private teardownWs(): void {
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      try {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        ws.close();
      } catch {
        // Ignore close errors
      }
    }
  }

  public close(): void {
    if (this.closed) return;
    this.closed = true;
    this.clearOpenTimer();
    this.teardownWs();
    const es = this.sse;
    this.sse = null;
    this.sseClientId = null;
    this.transportMode = null;
    if (es) {
      try {
        es.onopen = null;
        es.onmessage = null;
        es.onerror = null;
        es.close();
      } catch {
        // Ignore
      }
    }
  }
}
