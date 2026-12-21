import type { DistanceId, EvskRankId, LaneId, SkaterCategory } from '../types/domain';
import { backendClient, resolveWsUrl } from './backendClient';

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
  you: OnlinePeerInfo;
  peers: OnlinePeerInfo[];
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
  onSearching?: () => void;
  onRoomStart: (msg: RoomStartMessage) => void;
  onFallbackBots: () => void;
  onRaceState?: (msg: RemoteRaceStateMessage) => void;
  onKnockdown?: (msg: RemoteKnockdownMessage) => void;
  onPeerFinish?: (msg: { fromPlayerId: string; finishTimeSec: number | null; disqualified: boolean; sprintPoints: number }) => void;
  onPeerDisconnected?: (playerId: string) => void;
}

export class OnlineRaceClient {
  private ws: WebSocket | null = null;
  private roomId: string | null = null;
  private closed = false;
  private lastStateSentMs = 0;

  constructor(private readonly callbacks: OnlineRaceCallbacks) {}

  public connectAndJoin(params: {
    playerId?: string | null;
    name: string;
    faceId?: number;
    suitColorHex?: string;
    rank: EvskRankId;
    stadiumId: string;
    distanceId: DistanceId;
    lapLengthM: number;
    category: SkaterCategory;
  }): boolean {
    const url = resolveWsUrl(backendClient.getToken());
    if (!url || typeof WebSocket === 'undefined') {
      this.callbacks.onFallbackBots();
      return false;
    }

    try {
      const ws = new WebSocket(url);
      this.ws = ws;
      const openTimeout = window.setTimeout(() => {
        if (ws.readyState !== WebSocket.OPEN && !this.closed) {
          this.close();
          this.callbacks.onFallbackBots();
        }
      }, 2200);

      ws.onopen = () => {
        window.clearTimeout(openTimeout);
        if (this.closed) {
          ws.close();
          return;
        }
        ws.send(
          JSON.stringify({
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
          })
        );
      };

      ws.onmessage = (event) => {
        if (this.closed) return;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }
        const type = String(msg.type ?? '');
        if (type === 'mm_searching') {
          this.callbacks.onSearching?.();
        } else if (type === 'room_start') {
          this.roomId = String(msg.roomId ?? '');
          this.callbacks.onRoomStart(msg as unknown as RoomStartMessage);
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
            sprintPoints: Number(msg.sprintPoints) || 0,
          });
        } else if (type === 'peer_disconnected') {
          this.callbacks.onPeerDisconnected?.(String(msg.playerId ?? ''));
        }
      };

      ws.onerror = () => {
        window.clearTimeout(openTimeout);
        if (!this.roomId && !this.closed) {
          this.close();
          this.callbacks.onFallbackBots();
        }
      };

      ws.onclose = () => {
        window.clearTimeout(openTimeout);
        if (!this.roomId && !this.closed) {
          this.closed = true;
          this.callbacks.onFallbackBots();
        }
      };
      return true;
    } catch {
      this.callbacks.onFallbackBots();
      return false;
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
  }): void {
    if (!this.roomId || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const now = performance.now();
    if (now - this.lastStateSentMs < 66 && !state.finished) return;
    this.lastStateSentMs = now;
    this.ws.send(
      JSON.stringify({
        type: 'race_state',
        roomId: this.roomId,
        ...state,
      })
    );
  }

  public sendKnockdown(payload: {
    victimPlayerId?: string;
    victimSkaterId?: string;
    cause?: string;
    atSec: number;
  }): void {
    if (!this.roomId || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(
      JSON.stringify({
        type: 'race_knockdown',
        roomId: this.roomId,
        ...payload,
      })
    );
  }

  public sendFinish(payload: {
    finishTimeSec: number | null;
    disqualified: boolean;
    sprintPoints?: number;
  }): void {
    if (!this.roomId || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(
      JSON.stringify({
        type: 'race_finish',
        roomId: this.roomId,
        ...payload,
      })
    );
  }

  public cancel(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && !this.roomId) {
      try {
        this.ws.send(JSON.stringify({ type: 'mm_cancel' }));
      } catch {
        // Ignore
      }
    }
    this.close();
  }

  public close(): void {
    if (this.closed) return;
    this.closed = true;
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
}
