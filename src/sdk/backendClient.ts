import type {
  CareerState,
  DistanceId,
  EventRhythm,
  EvskRankId,
  GhostRun,
  LaneId,
  SkaterCategory,
} from '../types/domain';

export type CloudSyncStatus = 'saved' | 'syncing' | 'offline';

export interface EventAttemptSummary {
  status: 'started' | 'finished' | 'dq';
  startLane: LaneId;
  packSlot: number | null;
  startStraight: 'finish' | 'back' | null;
  startedAt: number;
  finishedAt: number | null;
  finishTimeSec: number | null;
  sprintPoints: number;
  disqualReason: string | null;
  finalRank: number | null;
  percentile: number | null;
  rewardTier: string | null;
  rewardCoins: number;
  rewardRating: number;
  rewardTrophyId: string | null;
  rewardClaimedAt: number | null;
}

export interface EventDto {
  eventId: string;
  templateId: string;
  nameKey: string;
  stadiumId: string;
  distanceId: DistanceId;
  lapLengthM: number;
  rhythm: EventRhythm;
  minRank: EvskRankId;
  startsAt: number;
  endsAt: number;
  finalizedAt: number | null;
  participantCount: number;
  leaderTimeSec: number | null;
  myAttempt: EventAttemptSummary | null;
}

export interface PendingAwardDto {
  eventId: string;
  templateId: string;
  nameKey: string;
  stadiumId: string;
  distanceId: DistanceId;
  rhythm: EventRhythm;
  rank: number;
  percentile: number;
  rewardTier: string;
  coins: number;
  rating: number;
  trophyId: string | null;
  endedAt: number;
}

export interface StadiumEventsBadge {
  activeEventIds: string[];
  upcomingEventIds: string[];
  hasAvailableAttempt: boolean;
}

export interface EventsCatalogPayload {
  ok: true;
  serverTimeMs: number;
  active: EventDto[];
  upcoming: EventDto[];
  finished: EventDto[];
  pendingAwards: PendingAwardDto[];
  byStadium: Record<string, StadiumEventsBadge>;
}

export interface EventLeaderboardEntry {
  rank: number;
  userId: string;
  playerName: string;
  avatarUrl: string | null;
  suitColorHex: string | null;
  finishTimeSec: number;
  sprintPoints: number;
  finishedAt: number;
  hasGhost: boolean;
  isMe: boolean;
}

export interface EventLeaderboardResponse {
  ok: true;
  serverTimeMs: number;
  event: EventDto;
  entries: EventLeaderboardEntry[];
  myAttempt: EventAttemptSummary | null;
  leaderGhost: GhostRun | null;
}

export interface EventStartResponse {
  ok: boolean;
  eventId?: string;
  attemptToken?: string;
  startLane?: LaneId;
  packSlot?: number | null;
  startStraight?: 'finish' | 'back' | null;
  opponentGhost?: GhostRun | null;
  opponentName?: string | null;
  opponentSuitColor?: string | null;
  serverStartedAt?: number;
  error?: string;
  minRank?: EvskRankId;
  offline?: boolean;
}

export interface EventFinishResponse {
  ok: boolean;
  status?: 'finished' | 'dq';
  finishTimeSec?: number | null;
  currentRank?: number | null;
  totalParticipants?: number;
  error?: string;
  offline?: boolean;
}

export interface ClaimAwardResponse {
  ok: boolean;
  eventId?: string;
  templateId?: string;
  stadiumId?: string;
  distanceId?: DistanceId;
  rhythm?: EventRhythm;
  rank?: number;
  percentile?: number;
  totalParticipants?: number;
  rewardTier?: string;
  coins?: number;
  rating?: number;
  trophyId?: string | null;
  claimedAt?: number;
  error?: string;
  offline?: boolean;
}

const TOKEN_STORAGE_KEY = 'sk_session_token_v1';
const REQUEST_TIMEOUT_MS = 4000;

function isTestOrSsr(): boolean {
  return typeof window === 'undefined' || import.meta.env.MODE === 'test';
}

export function resolveApiBaseUrl(): string {
  if (typeof window === 'undefined') return '';
  const explicit = import.meta.env.VITE_API_ORIGIN as string | undefined;
  if (explicit && explicit.trim()) return explicit.trim().replace(/\/+$/, '');
  const host = window.location.hostname;
  if (
    host === 'sk-test.pblaze.ru' ||
    host === 'sk-game.pblaze.ru' ||
    host === 'localhost' ||
    host === '127.0.0.1'
  ) {
    return '';
  }
  return 'https://sk-game.pblaze.ru';
}

export function resolveWsUrl(token?: string | null): string | null {
  if (typeof window === 'undefined' || typeof WebSocket === 'undefined') return null;
  const apiBase = resolveApiBaseUrl();
  let wsBase: string;
  if (apiBase) {
    wsBase = apiBase.replace(/^http/i, 'ws');
  } else {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    wsBase = `${proto}//${window.location.host}`;
  }
  const q = token ? `?token=${encodeURIComponent(token)}` : '';
  return `${wsBase}/ws${q}`;
}

function readStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStoredToken(token: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    // Ignore storage quota / sandbox issues
  }
}

async function requestJson<T>(
  path: string,
  options: { method?: 'GET' | 'POST' | 'PUT'; body?: unknown; token?: string | null } = {}
): Promise<{ status: number; data: T | null; offline: boolean }> {
  if (isTestOrSsr() || typeof fetch === 'undefined') {
    return { status: 0, data: null, offline: true };
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const headers: Record<string, string> = {};
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    const tok = options.token ?? readStoredToken();
    if (tok) {
      headers['X-SK-Token'] = tok;
    }
    const res = await fetch(`${resolveApiBaseUrl()}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
    const parsed = (await res.json().catch(() => null)) as (T & { offline?: boolean }) | null;
    if (parsed && parsed.offline === true) {
      return { status: res.status, data: null, offline: true };
    }
    return { status: res.status, data: parsed, offline: false };
  } catch {
    return { status: 0, data: null, offline: true };
  } finally {
    window.clearTimeout(timer);
  }
}

export interface OnlineStatusResponse {
  ok: true;
  onlinePlayers: number;
  queued: number;
  activeRooms: number;
  serverTimeMs: number;
}

function makePresenceId(): string {
  const bytes = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return `tab_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export class BackendClient {
  private token: string | null = readStoredToken();
  private userId: string | null = null;
  private readonly presenceId: string = makePresenceId();

  public getToken(): string | null {
    return this.token ?? readStoredToken();
  }

  public getUserId(): string | null {
    return this.userId;
  }

  public async initSession(opts: {
    vkQuery?: string;
    yandexUniqueId?: string | null;
    devUser?: string | null;
    displayName?: string | null;
    avatarUrl?: string | null;
  }): Promise<{ ok: boolean; userId?: string; platform?: string; token?: string; offline?: boolean }> {
    const res = await requestJson<{
      ok: boolean;
      userId: string;
      platform: string;
      token: string;
    }>('/api/auth/session', {
      method: 'POST',
      token: this.getToken(),
      body: {
        vkQuery: opts.vkQuery || undefined,
        yandexUniqueId: opts.yandexUniqueId || undefined,
        devUser: opts.devUser || undefined,
        existingToken: this.getToken() || undefined,
        displayName: opts.displayName || undefined,
        avatarUrl: opts.avatarUrl || undefined,
      },
    });
    if (res.offline || !res.data || !res.data.ok || !res.data.token) {
      return { ok: false, offline: true };
    }
    this.token = res.data.token;
    this.userId = res.data.userId;
    writeStoredToken(res.data.token);
    return {
      ok: true,
      userId: res.data.userId,
      platform: res.data.platform,
      token: res.data.token,
    };
  }

  public async loadCloudSave(): Promise<{
    ok: boolean;
    rev: number;
    updatedAt: number;
    state: CareerState | null;
    offline?: boolean;
  }> {
    const res = await requestJson<{
      ok: boolean;
      rev: number;
      updatedAt: number;
      state: CareerState | null;
    }>('/api/save', { method: 'GET', token: this.getToken() });
    if (res.offline || !res.data || !res.data.ok) {
      return { ok: false, rev: 0, updatedAt: 0, state: null, offline: true };
    }
    return {
      ok: true,
      rev: res.data.rev ?? 0,
      updatedAt: res.data.updatedAt ?? 0,
      state: res.data.state ?? null,
    };
  }

  public async putCloudSave(
    state: CareerState,
    clientUpdatedAt = Date.now(),
    forceReplace = false
  ): Promise<{
    ok: boolean;
    rev: number;
    updatedAt: number;
    merged: boolean;
    state: CareerState | null;
    offline?: boolean;
  }> {
    const res = await requestJson<{
      ok: boolean;
      rev: number;
      updatedAt: number;
      merged: boolean;
      state: CareerState;
    }>('/api/save', {
      method: 'PUT',
      token: this.getToken(),
      body: { state, clientUpdatedAt, forceReplace: forceReplace ? true : undefined },
    });
    if (res.offline || !res.data || !res.data.ok) {
      return { ok: false, rev: 0, updatedAt: 0, merged: false, state: null, offline: true };
    }
    return res.data;
  }

  public async fetchOnlineStatus(): Promise<OnlineStatusResponse | null> {
    const res = await requestJson<OnlineStatusResponse>(
      `/api/online/status?presence=1&pid=${encodeURIComponent(this.presenceId)}`,
      {
        method: 'GET',
        token: this.getToken(),
      }
    );
    if (res.offline || !res.data || !res.data.ok) return null;
    return res.data;
  }

  public async fetchEvents(): Promise<EventsCatalogPayload | null> {
    const res = await requestJson<EventsCatalogPayload>('/api/events', {
      method: 'GET',
      token: this.getToken(),
    });
    if (res.offline || !res.data || !res.data.ok) return null;
    return res.data;
  }

  public async fetchEventLeaderboard(eventId: string): Promise<EventLeaderboardResponse | null> {
    const res = await requestJson<EventLeaderboardResponse>(
      `/api/events/${encodeURIComponent(eventId)}/leaderboard`,
      { method: 'GET', token: this.getToken() }
    );
    if (res.offline || !res.data || !res.data.ok) return null;
    return res.data;
  }

  public async startEventAttempt(
    eventId: string,
    payload: {
      playerName: string;
      category: SkaterCategory;
      currentRank: EvskRankId;
      suitColorHex?: string;
      faceId?: number;
      avatarUrl?: string | null;
    }
  ): Promise<EventStartResponse> {
    const res = await requestJson<EventStartResponse>(
      `/api/events/${encodeURIComponent(eventId)}/start`,
      { method: 'POST', token: this.getToken(), body: payload }
    );
    if (res.offline || !res.data) {
      return { ok: false, offline: true, error: 'offline' };
    }
    return res.data;
  }

  public async startEventWarmup(eventId: string): Promise<EventStartResponse> {
    const res = await requestJson<EventStartResponse>(
      `/api/events/${encodeURIComponent(eventId)}/warmup`,
      { method: 'POST', token: this.getToken() }
    );
    if (res.offline || !res.data) {
      return { ok: false, offline: true, error: 'offline' };
    }
    return res.data;
  }

  public async finishEventAttempt(
    eventId: string,
    payload: {
      attemptToken: string;
      disqualified: boolean;
      disqualReason?: string;
      finishTimeSec: number | null;
      splitsSec?: number[];
      sprintPoints?: number;
      ghostRun?: GhostRun | null;
    }
  ): Promise<EventFinishResponse> {
    const res = await requestJson<EventFinishResponse>(
      `/api/events/${encodeURIComponent(eventId)}/finish`,
      { method: 'POST', token: this.getToken(), body: payload }
    );
    if (res.offline || !res.data) {
      return { ok: false, offline: true, error: 'offline' };
    }
    return res.data;
  }

  public async claimEventReward(eventId: string): Promise<ClaimAwardResponse> {
    const res = await requestJson<ClaimAwardResponse>(
      `/api/events/${encodeURIComponent(eventId)}/claim`,
      { method: 'POST', token: this.getToken() }
    );
    if (res.offline || !res.data) {
      return { ok: false, offline: true, error: 'offline' };
    }
    return res.data;
  }
}

export const backendClient = new BackendClient();
