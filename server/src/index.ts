import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import { getEventTemplate } from '../../src/config/eventsCatalog';
import { compareEvskRanks } from '../../src/config/evsk';
import { mergeCareerStates } from '../../src/meta/careerMerge';
import type { CareerState, DistanceId, EvskRankId, GhostRun, LaneId, SkaterCategory } from '../../src/types/domain';
import { validateEventFinish } from './antiCheat';
import {
  loadOrCreateSessionSecret,
  resolveSessionIdentity,
  verifySessionToken,
  type SessionPayload,
} from './auth';
import { openDatabase, type DbContext } from './db';
import { ensureScheduledEvents, finalizeEvent, type EventInstanceRow } from './eventScheduler';
import { Matchmaker, type MatchmakerOptions, type MatchTransport } from './matchmaker';

const MAX_BODY_BYTES = 512 * 1024;
const ALLOWED_ORIGIN_RE =
  /^https?:\/\/([a-z0-9-]+\.)*(pblaze\.ru|yandex\.net|yandex\.ru|vk\.com|vk\.ru|localhost|127\.0\.0\.1)(:\d+)?$/i;

export interface ServerOptions {
  port?: number;
  host?: string;
  dataDir?: string;
  envName?: string;
  vkAppSecret?: string;
  sessionSecret?: string;
  allowDevBypass?: boolean;
  enforceWallClock?: boolean;
  matchmaker?: MatchmakerOptions;
  schedulerIntervalMs?: number;
}

interface AttemptRow {
  event_id: string;
  user_id: string;
  attempt_token: string;
  status: string;
  player_name: string;
  avatar_url: string | null;
  suit_color_hex: string | null;
  face_id: number | null;
  category: string;
  start_lane: string;
  pack_slot: number | null;
  start_straight: string | null;
  started_at: number;
  finished_at: number | null;
  finish_time_sec: number | null;
  sprint_points: number;
  splits_json: string | null;
  ghost_json: string | null;
  disqual_reason: string | null;
  final_rank: number | null;
  percentile: number | null;
  reward_tier: string | null;
  reward_coins: number;
  reward_rating: number;
  reward_trophy_id: string | null;
  reward_claimed_at: number | null;
}

function sendJson(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  status: number,
  body: Record<string, unknown>
): void {
  applyCors(req, res);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function applyCors(req: http.IncomingMessage, res: http.ServerResponse): void {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && ALLOWED_ORIGIN_RE.test(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-SK-Token');
  res.setHeader('Access-Control-Max-Age', '86400');
}

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        req.destroy();
        reject(new Error('payload_too_large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {});
      } catch {
        reject(new Error('invalid_json'));
      }
    });
    req.on('error', reject);
  });
}

function extractToken(req: http.IncomingMessage): string | null {
  const xToken = req.headers['x-sk-token'];
  if (typeof xToken === 'string' && xToken.trim()) return xToken.trim();
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  return null;
}

function safeParseJson<T>(raw: string | null | undefined): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function formatAttemptSummary(row: AttemptRow | undefined) {
  if (!row) return null;
  return {
    status: row.status,
    startLane: row.start_lane,
    packSlot: row.pack_slot,
    startStraight: row.start_straight,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    finishTimeSec: row.finish_time_sec,
    sprintPoints: row.sprint_points,
    disqualReason: row.disqual_reason,
    finalRank: row.final_rank,
    percentile: row.percentile,
    rewardTier: row.reward_tier,
    rewardCoins: row.reward_coins,
    rewardRating: row.reward_rating,
    rewardTrophyId: row.reward_trophy_id,
    rewardClaimedAt: row.reward_claimed_at,
  };
}

function pickRivalGhost(
  dbCtx: DbContext,
  event: EventInstanceRow,
  excludeUserId?: string | null
): { ghost: GhostRun | null; name: string | null; suitColorHex: string | null } {
  const isMassStart = event.distance_id === 'mass_start';
  const rows = dbCtx.db
    .prepare(
      isMassStart
        ? `SELECT user_id, player_name, suit_color_hex, ghost_json FROM event_attempts
           WHERE event_id = ? AND status = 'finished' AND ghost_json IS NOT NULL
           ORDER BY sprint_points DESC, finish_time_sec ASC
           LIMIT 25`
        : `SELECT user_id, player_name, suit_color_hex, ghost_json FROM event_attempts
           WHERE event_id = ? AND status = 'finished' AND ghost_json IS NOT NULL
           ORDER BY finish_time_sec ASC
           LIMIT 25`
    )
    .all(event.event_id) as Array<{
    user_id: string;
    player_name: string;
    suit_color_hex: string | null;
    ghost_json: string;
  }>;

  const candidates = excludeUserId ? rows.filter((r) => r.user_id !== excludeUserId) : rows;
  if (candidates.length === 0) {
    return { ghost: null, name: null, suitColorHex: null };
  }
  // Pick leader for top challenge when only 1-2 ghosts exist, otherwise median for fair duel
  const chosen = candidates.length <= 2 ? candidates[0] : candidates[Math.floor(candidates.length / 2)];
  return {
    ghost: safeParseJson<GhostRun>(chosen.ghost_json),
    name: chosen.player_name,
    suitColorHex: chosen.suit_color_hex,
  };
}

function formatEventDto(
  dbCtx: DbContext,
  ev: EventInstanceRow,
  userId: string | null
): Record<string, unknown> {
  const tpl = getEventTemplate(ev.template_id);
  const stats = dbCtx.db
    .prepare(
      `SELECT COUNT(*) AS cnt, MIN(finish_time_sec) AS best_time
       FROM event_attempts WHERE event_id = ? AND status = 'finished' AND finish_time_sec IS NOT NULL`
    )
    .get(ev.event_id) as { cnt: number; best_time: number | null };

  const myRow = userId
    ? (dbCtx.db
        .prepare(`SELECT * FROM event_attempts WHERE event_id = ? AND user_id = ?`)
        .get(ev.event_id, userId) as AttemptRow | undefined)
    : undefined;

  return {
    eventId: ev.event_id,
    templateId: ev.template_id,
    nameKey: tpl?.nameKey ?? `eventsCatalog.${ev.template_id}`,
    stadiumId: ev.stadium_id,
    distanceId: ev.distance_id,
    lapLengthM: ev.lap_length_m,
    rhythm: ev.rhythm,
    minRank: ev.min_rank,
    startsAt: ev.starts_at,
    endsAt: ev.ends_at,
    finalizedAt: ev.finalized_at,
    participantCount: stats?.cnt ?? 0,
    leaderTimeSec: stats?.best_time ?? null,
    myAttempt: formatAttemptSummary(myRow),
  };
}

function isRankSufficient(playerRank: string | undefined, minRank: string): boolean {
  if (!minRank || minRank === 'none') return true;
  if (!playerRank) return false;
  return compareEvskRanks(playerRank as EvskRankId, minRank as EvskRankId) >= 0;
}

export async function createSkatingServer(opts: ServerOptions = {}) {
  const envName = opts.envName ?? process.env.ENV_NAME ?? 'dev';
  const host = opts.host ?? process.env.HOST ?? '127.0.0.1';
  const requestedPort = opts.port ?? Number(process.env.PORT ?? 8103);
  const dataDir = opts.dataDir ?? process.env.DATA_DIR ?? path.resolve('data-server');
  const vkAppSecret = opts.vkAppSecret ?? process.env.VK_APP_SECRET ?? '';
  const allowDevBypass =
    opts.allowDevBypass ?? (process.env.DEV_BYPASS_AUTH === '1' || envName === 'dev');
  const enforceWallClock = opts.enforceWallClock ?? envName !== 'test';
  const startedAtMs = Date.now();

  const dbCtx = openDatabase(dataDir);
  const sessionSecret = loadOrCreateSessionSecret(
    dataDir,
    opts.sessionSecret ?? process.env.SESSION_SECRET
  );

  ensureScheduledEvents(dbCtx.db, Date.now());
  const schedulerInterval = setInterval(
    () => ensureScheduledEvents(dbCtx.db, Date.now()),
    opts.schedulerIntervalMs ?? 60_000
  );
  schedulerInterval.unref?.();

  const matchmaker = new Matchmaker(opts.matchmaker);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });

  interface SseClientRecord {
    adapter: MatchTransport;
    res: http.ServerResponse;
    userId?: string;
    keepAliveTimer: ReturnType<typeof setInterval>;
    closed: boolean;
  }
  const sseClients = new Map<string, SseClientRecord>();
  const recentLobbyClients = new Map<string, number>();
  const LOBBY_PRESENCE_TTL_MS = 45_000;
  const pruneLobbyClients = (nowMs: number): number => {
    for (const [key, lastSeen] of recentLobbyClients.entries()) {
      if (nowMs - lastSeen > LOBBY_PRESENCE_TTL_MS) {
        recentLobbyClients.delete(key);
      }
    }
    return recentLobbyClients.size;
  };
  const getOnlineCount = (): number => {
    const activeLobbyCount = pruneLobbyClients(Date.now());
    const stats = matchmaker.getStats();
    return Math.max(
      wss.clients.size + sseClients.size,
      stats.queued + stats.activeRoomPeers,
      activeLobbyCount
    );
  };

  wss.on('connection', (socket, req) => {
    const reqUrl = new URL(req.url ?? '/ws', 'http://localhost');
    const qToken = reqUrl.searchParams.get('token');
    const session = verifySessionToken(qToken, sessionSecret);
    socket.on('message', (data) => {
      matchmaker.handleMessage(socket, data.toString(), session?.userId);
    });
    socket.on('close', () => {
      matchmaker.handleDisconnect(socket);
    });
    socket.on('error', () => {
      matchmaker.handleDisconnect(socket);
    });
  });

  function getAuth(req: http.IncomingMessage): SessionPayload | null {
    return verifySessionToken(extractToken(req), sessionSecret);
  }

  function ensureUserRow(userId: string, platform: string, displayName: string, avatarUrl: string | null): void {
    const now = Date.now();
    dbCtx.db
      .prepare(
        `INSERT INTO users (user_id, platform, display_name, avatar_url, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           display_name = excluded.display_name,
           avatar_url = COALESCE(excluded.avatar_url, users.avatar_url),
           updated_at = excluded.updated_at`
      )
      .run(userId, platform, displayName, avatarUrl, now, now);
  }

  const server = http.createServer(async (req, res) => {
    try {
      if (req.method === 'OPTIONS') {
        applyCors(req, res);
        res.statusCode = 204;
        res.end();
        return;
      }

      const parsedUrl = new URL(req.url ?? '/', 'http://localhost');
      const pathname = parsedUrl.pathname;
      const method = req.method ?? 'GET';

      if (method === 'GET' && pathname === '/api/health') {
        const now = Date.now();
        const activeRow = dbCtx.db
          .prepare(`SELECT COUNT(*) AS cnt FROM event_instances WHERE starts_at <= ? AND ends_at > ?`)
          .get(now, now) as { cnt: number };
        sendJson(req, res, 200, {
          ok: true,
          env: envName,
          serverTimeMs: now,
          activeEvents: activeRow?.cnt ?? 0,
          wsClients: wss.clients.size,
          sseClients: sseClients.size,
          onlinePlayers: getOnlineCount(),
          matchmaker: matchmaker.getStats(),
          uptimeSec: Math.floor((now - startedAtMs) / 1000),
        });
        return;
      }

      if (method === 'GET' && pathname === '/api/online/status') {
        const now = Date.now();
        const presence = parsedUrl.searchParams.get('presence');
        const session = getAuth(req);
        if (presence === '1' || session) {
          const rawPid = parsedUrl.searchParams.get('pid') ?? '';
          const cleanPid = /^[a-zA-Z0-9_-]{1,64}$/.test(rawPid) ? rawPid : '';
          const presenceKey =
            cleanPid ||
            session?.userId ||
            `${req.socket.remoteAddress ?? 'anon'}|${String(req.headers['user-agent'] ?? '').slice(0, 40)}`;
          recentLobbyClients.set(presenceKey, now);
        }
        const stats = matchmaker.getStats();
        sendJson(req, res, 200, {
          ok: true,
          onlinePlayers: getOnlineCount(),
          queued: stats.queued,
          activeRooms: stats.rooms,
          serverTimeMs: now,
        });
        return;
      }

      if (method === 'GET' && pathname === '/api/online/stream') {
        const rawClientId = parsedUrl.searchParams.get('clientId') ?? '';
        const clientId = rawClientId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
        if (!clientId) {
          sendJson(req, res, 400, { ok: false, error: 'missing_client_id' });
          return;
        }
        const qToken = parsedUrl.searchParams.get('token') ?? extractToken(req);
        const session = verifySessionToken(qToken, sessionSecret);

        const prev = sseClients.get(clientId);
        if (prev) {
          prev.closed = true;
          clearInterval(prev.keepAliveTimer);
          matchmaker.handleDisconnect(prev.adapter);
          try {
            prev.res.end();
          } catch {
            // Ignore
          }
          sseClients.delete(clientId);
        }

        applyCors(req, res);
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        res.flushHeaders?.();
        res.write(': connected\n\n');

        const record: SseClientRecord = {
          res,
          userId: session?.userId,
          closed: false,
          adapter: {
            id: clientId,
            get readyState() {
              return record.closed || res.writableEnded || res.destroyed ? 3 : 1;
            },
            send(data: string) {
              if (record.closed || res.writableEnded || res.destroyed) return;
              try {
                res.write(`data: ${data}\n\n`);
              } catch {
                record.closed = true;
              }
            },
          },
          keepAliveTimer: setInterval(() => {
            if (record.closed || res.writableEnded || res.destroyed) {
              clearInterval(record.keepAliveTimer);
              return;
            }
            try {
              res.write(': ping\n\n');
            } catch {
              record.closed = true;
            }
          }, 15_000),
        };
        record.keepAliveTimer.unref?.();
        sseClients.set(clientId, record);

        const cleanup = () => {
          if (record.closed) return;
          record.closed = true;
          clearInterval(record.keepAliveTimer);
          if (sseClients.get(clientId) === record) {
            sseClients.delete(clientId);
          }
          matchmaker.handleDisconnect(record.adapter);
        };
        req.on('close', cleanup);
        res.on('close', cleanup);
        return;
      }

      if (method === 'POST' && pathname === '/api/online/send') {
        const body = await readJsonBody(req);
        const rawClientId = typeof body.clientId === 'string' ? body.clientId : '';
        const clientId = rawClientId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
        const message = body.message;
        if (!clientId || !message || typeof message !== 'object') {
          sendJson(req, res, 400, { ok: false, error: 'invalid_payload' });
          return;
        }
        const record = sseClients.get(clientId);
        if (!record || record.closed) {
          sendJson(req, res, 404, { ok: false, error: 'stream_not_found' });
          return;
        }
        const session = getAuth(req);
        const resolvedUserId = session?.userId ?? record.userId;
        matchmaker.handleMessage(record.adapter, JSON.stringify(message), resolvedUserId);
        sendJson(req, res, 200, { ok: true });
        return;
      }

      if (method === 'POST' && pathname === '/api/auth/session') {
        const body = await readJsonBody(req);
        const identity = resolveSessionIdentity({
          rawVkQuery: typeof body.vkQuery === 'string' ? body.vkQuery : undefined,
          yandexUniqueId: typeof body.yandexUniqueId === 'string' ? body.yandexUniqueId : undefined,
          devUser: typeof body.devUser === 'string' ? body.devUser : undefined,
          existingToken: extractToken(req) ?? (typeof body.existingToken === 'string' ? body.existingToken : undefined),
          displayName: typeof body.displayName === 'string' ? body.displayName : undefined,
          avatarUrl: typeof body.avatarUrl === 'string' ? body.avatarUrl : undefined,
          vkAppSecret,
          allowDevBypass,
          sessionSecret,
        });
        ensureUserRow(identity.userId, identity.platform, identity.displayName, identity.avatarUrl);
        sendJson(req, res, 200, {
          ok: true,
          ...identity,
          serverTimeMs: Date.now(),
        });
        return;
      }

      if (pathname === '/api/save') {
        const auth = getAuth(req);
        if (!auth) {
          sendJson(req, res, 401, { ok: false, error: 'unauthorized' });
          return;
        }
        if (method === 'GET') {
          const row = dbCtx.db
            .prepare(`SELECT rev, updated_at, payload_json FROM player_saves WHERE user_id = ?`)
            .get(auth.userId) as { rev: number; updated_at: number; payload_json: string } | undefined;
          if (!row) {
            sendJson(req, res, 200, { ok: true, rev: 0, updatedAt: 0, state: null });
            return;
          }
          sendJson(req, res, 200, {
            ok: true,
            rev: row.rev,
            updatedAt: row.updated_at,
            state: safeParseJson<CareerState>(row.payload_json),
          });
          return;
        }
        if (method === 'PUT') {
          const body = await readJsonBody(req);
          const clientState = body.state as CareerState | undefined;
          if (!clientState || typeof clientState !== 'object') {
            sendJson(req, res, 400, { ok: false, error: 'invalid_state' });
            return;
          }
          const now = Date.now();
          const clientUpdatedAt =
            typeof body.clientUpdatedAt === 'number' && Number.isFinite(body.clientUpdatedAt)
              ? body.clientUpdatedAt
              : now;
          const existing = dbCtx.db
            .prepare(`SELECT rev, updated_at, payload_json FROM player_saves WHERE user_id = ?`)
            .get(auth.userId) as { rev: number; updated_at: number; payload_json: string } | undefined;

          ensureUserRow(auth.userId, auth.platform, 'Skater', null);
          const forceReplace = body.forceReplace === true;
          let finalState: CareerState = clientState;
          let nextRev = 1;
          let merged = false;
          if (existing) {
            if (!forceReplace) {
              const serverState = safeParseJson<CareerState>(existing.payload_json);
              if (serverState) {
                // Active PUT represents an explicit client edit; clamp timestamp so
                // client clock lag cannot revert equippedGear or user selections.
                finalState = mergeCareerStates(
                  serverState,
                  clientState,
                  existing.updated_at,
                  Math.max(existing.updated_at, clientUpdatedAt)
                );
                merged = true;
              }
            }
            nextRev = existing.rev + 1;
            dbCtx.db
              .prepare(`UPDATE player_saves SET rev = ?, updated_at = ?, payload_json = ? WHERE user_id = ?`)
              .run(nextRev, now, JSON.stringify(finalState), auth.userId);
          } else {
            dbCtx.db
              .prepare(`INSERT INTO player_saves (user_id, rev, updated_at, payload_json) VALUES (?, ?, ?, ?)`)
              .run(auth.userId, nextRev, now, JSON.stringify(finalState));
          }
          sendJson(req, res, 200, {
            ok: true,
            rev: nextRev,
            updatedAt: now,
            merged,
            state: finalState,
          });
          return;
        }
      }

      if (method === 'GET' && pathname === '/api/events') {
        const now = Date.now();
        ensureScheduledEvents(dbCtx.db, now);
        const auth = getAuth(req);
        const userId = auth?.userId ?? null;

        const rows = dbCtx.db
          .prepare(
            `SELECT * FROM event_instances
             WHERE ends_at > ? OR (finalized_at IS NOT NULL AND ends_at > ?)
             ORDER BY starts_at ASC, rhythm DESC`
          )
          .all(now, now - 14 * 86_400_000) as unknown as EventInstanceRow[];

        const active: Record<string, unknown>[] = [];
        const upcoming: Record<string, unknown>[] = [];
        const finished: Record<string, unknown>[] = [];
        const byStadium: Record<string, { activeEventIds: string[]; upcomingEventIds: string[]; hasAvailableAttempt: boolean }> = {};

        for (const ev of rows) {
          const dto = formatEventDto(dbCtx, ev, userId);
          const myAttempt = dto.myAttempt as { status?: string } | null;
          if (!byStadium[ev.stadium_id]) {
            byStadium[ev.stadium_id] = { activeEventIds: [], upcomingEventIds: [], hasAvailableAttempt: false };
          }
          if (ev.starts_at <= now && ev.ends_at > now) {
            active.push(dto);
            byStadium[ev.stadium_id].activeEventIds.push(ev.event_id);
            if (!myAttempt) byStadium[ev.stadium_id].hasAvailableAttempt = true;
          } else if (ev.starts_at > now) {
            upcoming.push(dto);
            byStadium[ev.stadium_id].upcomingEventIds.push(ev.event_id);
          } else {
            finished.push(dto);
          }
        }

        const pendingAwards: Record<string, unknown>[] = [];
        if (userId) {
          const unclaimed = dbCtx.db
            .prepare(
              `SELECT a.*, e.template_id, e.stadium_id, e.distance_id, e.rhythm, e.lap_length_m, e.ends_at
               FROM event_attempts a
               JOIN event_instances e ON e.event_id = a.event_id
               WHERE a.user_id = ? AND a.status = 'finished' AND a.reward_claimed_at IS NULL AND e.finalized_at IS NOT NULL
               ORDER BY e.ends_at DESC`
            )
            .all(userId) as unknown as Array<
            AttemptRow & {
              template_id: string;
              stadium_id: string;
              distance_id: string;
              rhythm: string;
              lap_length_m: number;
              ends_at: number;
            }
          >;
          for (const row of unclaimed) {
            const tpl = getEventTemplate(row.template_id);
            pendingAwards.push({
              eventId: row.event_id,
              templateId: row.template_id,
              nameKey: tpl?.nameKey ?? `eventsCatalog.${row.template_id}`,
              stadiumId: row.stadium_id,
              distanceId: row.distance_id,
              rhythm: row.rhythm,
              rank: row.final_rank ?? 1,
              percentile: row.percentile ?? 1,
              rewardTier: row.reward_tier ?? 'participant',
              coins: row.reward_coins,
              rating: row.reward_rating,
              trophyId: row.reward_trophy_id,
              endedAt: row.ends_at,
            });
          }
        }

        sendJson(req, res, 200, {
          ok: true,
          serverTimeMs: now,
          active,
          upcoming,
          finished: finished.slice(-20).reverse(),
          pendingAwards,
          byStadium,
        });
        return;
      }

      const lbMatch = pathname.match(/^\/api\/events\/([^/]+)\/leaderboard$/);
      if (method === 'GET' && lbMatch) {
        const eventId = decodeURIComponent(lbMatch[1]);
        const ev = dbCtx.db
          .prepare(`SELECT * FROM event_instances WHERE event_id = ?`)
          .get(eventId) as EventInstanceRow | undefined;
        if (!ev) {
          sendJson(req, res, 404, { ok: false, error: 'event_not_found' });
          return;
        }
        const auth = getAuth(req);
        const isMassStart = ev.distance_id === 'mass_start';
        const rows = dbCtx.db
          .prepare(
            isMassStart
              ? `SELECT user_id, player_name, avatar_url, suit_color_hex, finish_time_sec, sprint_points, finished_at, final_rank, ghost_json
                 FROM event_attempts WHERE event_id = ? AND status = 'finished' AND finish_time_sec IS NOT NULL
                 ORDER BY sprint_points DESC, finish_time_sec ASC, finished_at ASC LIMIT 100`
              : `SELECT user_id, player_name, avatar_url, suit_color_hex, finish_time_sec, sprint_points, finished_at, final_rank, ghost_json
                 FROM event_attempts WHERE event_id = ? AND status = 'finished' AND finish_time_sec IS NOT NULL
                 ORDER BY finish_time_sec ASC, finished_at ASC LIMIT 100`
          )
          .all(eventId) as Array<{
          user_id: string;
          player_name: string;
          avatar_url: string | null;
          suit_color_hex: string | null;
          finish_time_sec: number;
          sprint_points: number;
          finished_at: number;
          final_rank: number | null;
          ghost_json: string | null;
        }>;

        const entries = rows.map((r, idx) => ({
          rank: r.final_rank ?? idx + 1,
          userId: r.user_id,
          playerName: r.player_name,
          avatarUrl: r.avatar_url,
          suitColorHex: r.suit_color_hex,
          finishTimeSec: r.finish_time_sec,
          sprintPoints: r.sprint_points,
          finishedAt: r.finished_at,
          hasGhost: Boolean(r.ghost_json),
          isMe: Boolean(auth && auth.userId === r.user_id),
        }));

        const leaderGhostRow = rows.find((r) => Boolean(r.ghost_json));
        const myRow = auth
          ? (dbCtx.db
              .prepare(`SELECT * FROM event_attempts WHERE event_id = ? AND user_id = ?`)
              .get(eventId, auth.userId) as AttemptRow | undefined)
          : undefined;

        sendJson(req, res, 200, {
          ok: true,
          serverTimeMs: Date.now(),
          event: formatEventDto(dbCtx, ev, auth?.userId ?? null),
          entries,
          myAttempt: formatAttemptSummary(myRow),
          leaderGhost: leaderGhostRow ? safeParseJson<GhostRun>(leaderGhostRow.ghost_json) : null,
        });
        return;
      }

      const startMatch = pathname.match(/^\/api\/events\/([^/]+)\/start$/);
      if (method === 'POST' && startMatch) {
        const auth = getAuth(req);
        if (!auth) {
          sendJson(req, res, 401, { ok: false, error: 'unauthorized' });
          return;
        }
        const eventId = decodeURIComponent(startMatch[1]);
        const now = Date.now();
        ensureScheduledEvents(dbCtx.db, now);
        const ev = dbCtx.db
          .prepare(`SELECT * FROM event_instances WHERE event_id = ?`)
          .get(eventId) as EventInstanceRow | undefined;
        if (!ev) {
          sendJson(req, res, 404, { ok: false, error: 'event_not_found' });
          return;
        }
        if (ev.starts_at > now || ev.ends_at <= now || ev.finalized_at !== null) {
          sendJson(req, res, 409, { ok: false, error: 'event_not_active' });
          return;
        }

        const body = await readJsonBody(req);
        const saveRow = dbCtx.db
          .prepare(`SELECT payload_json FROM player_saves WHERE user_id = ?`)
          .get(auth.userId) as { payload_json: string } | undefined;
        const savedRank = saveRow ? safeParseJson<CareerState>(saveRow.payload_json)?.currentRank : undefined;
        const effectiveRank =
          typeof body.currentRank === 'string' && body.currentRank
            ? body.currentRank
            : savedRank ?? 'none';

        if (!isRankSufficient(effectiveRank, ev.min_rank)) {
          sendJson(req, res, 403, { ok: false, error: 'rank_too_low', minRank: ev.min_rank });
          return;
        }

        const playerName = (typeof body.playerName === 'string' ? body.playerName.trim() : '').slice(0, 24) || 'Skater';
        const category: SkaterCategory = body.category === 'women' ? 'women' : 'men';
        const suitColorHex =
          typeof body.suitColorHex === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.suitColorHex)
            ? body.suitColorHex
            : null;
        const faceId =
          typeof body.faceId === 'number' && Number.isFinite(body.faceId) ? Math.floor(body.faceId) : null;
        const avatarUrl =
          typeof body.avatarUrl === 'string' && /^https:\/\//i.test(body.avatarUrl)
            ? body.avatarUrl.slice(0, 256)
            : null;

        ensureUserRow(auth.userId, auth.platform, playerName, avatarUrl);

        const attemptToken = crypto.randomBytes(18).toString('base64url');
        const startLane: LaneId =
          ev.distance_id === 'mass_start' || ev.distance_id === 'team_pursuit'
            ? 'inner'
            : Math.random() < 0.5
              ? 'inner'
              : 'outer';
        const packSlot = ev.distance_id === 'mass_start' ? crypto.randomInt(0, 6) : null;
        const startStraight =
          ev.distance_id === 'team_pursuit' ? (Math.random() < 0.5 ? 'finish' : 'back') : null;

        const insertRes = dbCtx.db
          .prepare(
            `INSERT OR IGNORE INTO event_attempts (
               event_id, user_id, attempt_token, status, player_name, avatar_url, suit_color_hex, face_id,
               category, start_lane, pack_slot, start_straight, started_at
             ) VALUES (?, ?, ?, 'started', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            ev.event_id,
            auth.userId,
            attemptToken,
            playerName,
            avatarUrl,
            suitColorHex,
            faceId,
            category,
            startLane,
            packSlot,
            startStraight,
            now
          );

        if (Number(insertRes.changes) === 0) {
          sendJson(req, res, 409, { ok: false, error: 'attempt_already_used' });
          return;
        }

        const rival = pickRivalGhost(dbCtx, ev, auth.userId);
        sendJson(req, res, 200, {
          ok: true,
          eventId: ev.event_id,
          attemptToken,
          startLane,
          packSlot,
          startStraight,
          opponentGhost: rival.ghost,
          opponentName: rival.name,
          opponentSuitColor: rival.suitColorHex,
          serverStartedAt: now,
        });
        return;
      }

      const warmupMatch = pathname.match(/^\/api\/events\/([^/]+)\/warmup$/);
      if (method === 'POST' && warmupMatch) {
        const eventId = decodeURIComponent(warmupMatch[1]);
        const ev = dbCtx.db
          .prepare(`SELECT * FROM event_instances WHERE event_id = ?`)
          .get(eventId) as EventInstanceRow | undefined;
        if (!ev) {
          sendJson(req, res, 404, { ok: false, error: 'event_not_found' });
          return;
        }
        const auth = getAuth(req);
        const startLane: LaneId =
          ev.distance_id === 'mass_start' || ev.distance_id === 'team_pursuit'
            ? 'inner'
            : Math.random() < 0.5
              ? 'inner'
              : 'outer';
        const packSlot = ev.distance_id === 'mass_start' ? crypto.randomInt(0, 6) : null;
        const startStraight =
          ev.distance_id === 'team_pursuit' ? (Math.random() < 0.5 ? 'finish' : 'back') : null;
        const rival = pickRivalGhost(dbCtx, ev, auth?.userId ?? null);
        sendJson(req, res, 200, {
          ok: true,
          eventId: ev.event_id,
          startLane,
          packSlot,
          startStraight,
          opponentGhost: rival.ghost,
          opponentName: rival.name,
          opponentSuitColor: rival.suitColorHex,
        });
        return;
      }

      const finishMatch = pathname.match(/^\/api\/events\/([^/]+)\/finish$/);
      if (method === 'POST' && finishMatch) {
        const auth = getAuth(req);
        if (!auth) {
          sendJson(req, res, 401, { ok: false, error: 'unauthorized' });
          return;
        }
        const eventId = decodeURIComponent(finishMatch[1]);
        const body = await readJsonBody(req);
        const attemptToken = typeof body.attemptToken === 'string' ? body.attemptToken : '';
        const ev = dbCtx.db
          .prepare(`SELECT * FROM event_instances WHERE event_id = ?`)
          .get(eventId) as EventInstanceRow | undefined;
        if (!ev) {
          sendJson(req, res, 404, { ok: false, error: 'event_not_found' });
          return;
        }
        const attempt = dbCtx.db
          .prepare(`SELECT * FROM event_attempts WHERE event_id = ? AND user_id = ?`)
          .get(eventId, auth.userId) as AttemptRow | undefined;
        if (!attempt || attempt.attempt_token !== attemptToken) {
          sendJson(req, res, 403, { ok: false, error: 'invalid_attempt_token' });
          return;
        }
        if (attempt.status !== 'started') {
          sendJson(req, res, 409, { ok: false, error: 'attempt_already_finished' });
          return;
        }

        const disqualified = Boolean(body.disqualified);
        const finishTimeSec =
          typeof body.finishTimeSec === 'number' && Number.isFinite(body.finishTimeSec)
            ? body.finishTimeSec
            : null;
        const splitsSec = Array.isArray(body.splitsSec)
          ? (body.splitsSec.filter((x) => typeof x === 'number') as number[])
          : undefined;
        const ghostRun = (body.ghostRun && typeof body.ghostRun === 'object' ? body.ghostRun : null) as GhostRun | null;
        const sprintPoints = Math.max(0, Math.min(500, Math.floor(Number(body.sprintPoints) || 0)));
        const now = Date.now();

        const check = validateEventFinish({
          eventStadiumId: ev.stadium_id,
          eventDistanceId: ev.distance_id as DistanceId,
          eventLapLengthM: ev.lap_length_m,
          eventEndsAt: ev.ends_at,
          attemptStartedAt: attempt.started_at,
          nowMs: now,
          disqualified,
          finishTimeSec,
          splitsSec,
          ghostRun,
          enforceWallClock,
        });

        if (!check.ok) {
          dbCtx.db
            .prepare(
              `UPDATE event_attempts SET status = 'dq', finished_at = ?, disqual_reason = ? WHERE event_id = ? AND user_id = ?`
            )
            .run(now, check.reason ?? 'invalid_submission', eventId, auth.userId);
          sendJson(req, res, 422, { ok: false, error: check.reason ?? 'invalid_submission' });
          return;
        }

        const newStatus = disqualified ? 'dq' : 'finished';
        dbCtx.db
          .prepare(
            `UPDATE event_attempts
             SET status = ?, finished_at = ?, finish_time_sec = ?, sprint_points = ?, splits_json = ?, ghost_json = ?, disqual_reason = ?
             WHERE event_id = ? AND user_id = ?`
          )
          .run(
            newStatus,
            now,
            disqualified ? null : finishTimeSec,
            sprintPoints,
            splitsSec ? JSON.stringify(splitsSec) : null,
            !disqualified && ghostRun ? JSON.stringify(ghostRun) : null,
            disqualified ? String(body.disqualReason ?? 'dq').slice(0, 64) : null,
            eventId,
            auth.userId
          );

        const rankRows = dbCtx.db
          .prepare(
            ev.distance_id === 'mass_start'
              ? `SELECT user_id FROM event_attempts WHERE event_id = ? AND status = 'finished' AND finish_time_sec IS NOT NULL ORDER BY sprint_points DESC, finish_time_sec ASC, finished_at ASC`
              : `SELECT user_id FROM event_attempts WHERE event_id = ? AND status = 'finished' AND finish_time_sec IS NOT NULL ORDER BY finish_time_sec ASC, finished_at ASC`
          )
          .all(eventId) as Array<{ user_id: string }>;
        const rankIdx = rankRows.findIndex((r) => r.user_id === auth.userId);

        sendJson(req, res, 200, {
          ok: true,
          status: newStatus,
          finishTimeSec: disqualified ? null : finishTimeSec,
          currentRank: rankIdx >= 0 ? rankIdx + 1 : null,
          totalParticipants: rankRows.length,
        });
        return;
      }

      const claimMatch = pathname.match(/^\/api\/events\/([^/]+)\/claim$/);
      if (method === 'POST' && claimMatch) {
        const auth = getAuth(req);
        if (!auth) {
          sendJson(req, res, 401, { ok: false, error: 'unauthorized' });
          return;
        }
        const eventId = decodeURIComponent(claimMatch[1]);
        const ev = dbCtx.db
          .prepare(`SELECT * FROM event_instances WHERE event_id = ?`)
          .get(eventId) as EventInstanceRow | undefined;
        if (!ev) {
          sendJson(req, res, 404, { ok: false, error: 'event_not_found' });
          return;
        }
        if (ev.finalized_at === null) {
          sendJson(req, res, 409, { ok: false, error: 'event_not_finalized' });
          return;
        }
        const now = Date.now();
        const upd = dbCtx.db
          .prepare(
            `UPDATE event_attempts SET reward_claimed_at = ?
             WHERE event_id = ? AND user_id = ? AND status = 'finished' AND reward_claimed_at IS NULL`
          )
          .run(now, eventId, auth.userId);

        if (Number(upd.changes) === 0) {
          const existing = dbCtx.db
            .prepare(`SELECT reward_claimed_at, status FROM event_attempts WHERE event_id = ? AND user_id = ?`)
            .get(eventId, auth.userId) as { reward_claimed_at: number | null; status: string } | undefined;
          if (!existing || existing.status !== 'finished') {
            sendJson(req, res, 404, { ok: false, error: 'reward_not_found' });
            return;
          }
          sendJson(req, res, 409, { ok: false, error: 'already_claimed' });
          return;
        }

        const attempt = dbCtx.db
          .prepare(`SELECT * FROM event_attempts WHERE event_id = ? AND user_id = ?`)
          .get(eventId, auth.userId) as unknown as AttemptRow;
        const totalRow = dbCtx.db
          .prepare(`SELECT COUNT(*) AS cnt FROM event_attempts WHERE event_id = ? AND status = 'finished'`)
          .get(eventId) as { cnt: number };

        sendJson(req, res, 200, {
          ok: true,
          eventId,
          templateId: ev.template_id,
          stadiumId: ev.stadium_id,
          distanceId: ev.distance_id,
          rhythm: ev.rhythm,
          rank: attempt.final_rank ?? 1,
          percentile: attempt.percentile ?? 1,
          totalParticipants: totalRow?.cnt ?? 1,
          rewardTier: attempt.reward_tier ?? 'participant',
          coins: attempt.reward_coins,
          rating: attempt.reward_rating,
          trophyId: attempt.reward_trophy_id,
          claimedAt: now,
        });
        return;
      }

      if (
        method === 'POST' &&
        pathname === '/api/staging/finalize-now' &&
        (envName === 'staging' || envName === 'test') &&
        allowDevBypass
      ) {
        const body = await readJsonBody(req);
        const now = Date.now();
        if (typeof body.eventId === 'string' && body.eventId) {
          dbCtx.db.prepare(`UPDATE event_instances SET ends_at = ? WHERE event_id = ?`).run(now - 1, body.eventId);
          const ok = finalizeEvent(dbCtx.db, body.eventId, now);
          sendJson(req, res, 200, { ok, eventId: body.eventId });
          return;
        }
        const activeIds = dbCtx.db
          .prepare(`SELECT event_id FROM event_instances WHERE finalized_at IS NULL AND starts_at <= ?`)
          .all(now) as Array<{ event_id: string }>;
        let count = 0;
        for (const r of activeIds) {
          dbCtx.db.prepare(`UPDATE event_instances SET ends_at = ? WHERE event_id = ?`).run(now - 1, r.event_id);
          if (finalizeEvent(dbCtx.db, r.event_id, now)) count += 1;
        }
        sendJson(req, res, 200, { ok: true, finalizedCount: count });
        return;
      }

      sendJson(req, res, 404, { ok: false, error: 'not_found' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'internal_error';
      if (msg === 'payload_too_large') {
        sendJson(req, res, 413, { ok: false, error: 'payload_too_large' });
        return;
      }
      if (msg === 'invalid_json') {
        sendJson(req, res, 400, { ok: false, error: 'invalid_json' });
        return;
      }
      console.error('[sk-server] request error:', err);
      sendJson(req, res, 500, { ok: false, error: 'internal_error' });
    }
  });

  server.on('upgrade', (req, socket, head) => {
    const pathname = (req.url ?? '').split('?')[0];
    if (pathname !== '/ws') {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(requestedPort, host, () => resolve());
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : requestedPort;

  const close = async (): Promise<void> => {
    clearInterval(schedulerInterval);
    for (const rec of sseClients.values()) {
      rec.closed = true;
      clearInterval(rec.keepAliveTimer);
      try {
        rec.res.end();
      } catch {
        // Ignore
      }
    }
    sseClients.clear();
    matchmaker.destroy();
    for (const client of wss.clients) {
      try {
        client.terminate();
      } catch {
        // Ignore
      }
    }
    await new Promise<void>((resolve) => wss.close(() => resolve()));
    await new Promise<void>((resolve) => server.close(() => resolve()));
    dbCtx.close();
  };

  return { server, wss, db: dbCtx.db, matchmaker, port: actualPort, close };
}

const isMainEntry =
  typeof process.argv[1] === 'string' &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isMainEntry && !process.env.VITEST) {
  createSkatingServer()
    .then(({ port }) => {
      console.log(`[sk-server] Listening on http://127.0.0.1:${port}`);
    })
    .catch((err) => {
      console.error('[sk-server] Fatal startup error:', err);
      process.exit(1);
    });
}
