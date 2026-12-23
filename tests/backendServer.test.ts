import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { EVENTS_CATALOG } from '../src/config/eventsCatalog';
import { STADIUMS_CONFIG } from '../src/config/stadiums';
import { createInitialCareerState } from '../src/config/athlete';
import { createSkatingServer } from '../server/src/index';
import { ensureScheduledEvents } from '../server/src/eventScheduler';
import type { GhostRun } from '../src/types/domain';

function signVkQuery(params: Record<string, string>, secret: string): string {
  const entries = Object.entries(params)
    .filter(([k]) => k.startsWith('vk_'))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const checkStr = entries
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
  const sign = crypto
    .createHmac('sha256', secret)
    .update(checkStr)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return new URLSearchParams({ ...params, sign }).toString();
}

function makeGhost(stadiumId: string, distanceId: GhostRun['distanceId'], lapLengthM: number, timeSec: number): GhostRun {
  return {
    v: 1,
    playerName: 'Tester',
    stadiumId,
    distanceId,
    lapLengthM,
    finishTimeCs: Math.round(timeSec * 100),
    splitsCs: [Math.round(timeSec * 50), Math.round(timeSec * 100)],
    samples: [0, 100, 200, 300, 500],
  };
}

function wsOpen(url: string): Promise<{ ws: WebSocket; msgs: Record<string, unknown>[]; waitFor: (type: string, timeoutMs?: number) => Promise<Record<string, unknown>> }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const msgs: Record<string, unknown>[] = [];
    const waiters: Array<{ type: string; res: (m: Record<string, unknown>) => void; rej: (e: Error) => void }> = [];

    ws.on('message', (data) => {
      const parsed = JSON.parse(data.toString()) as Record<string, unknown>;
      msgs.push(parsed);
      for (let i = waiters.length - 1; i >= 0; i -= 1) {
        if (waiters[i].type === parsed.type) {
          const w = waiters.splice(i, 1)[0];
          w.res(parsed);
        }
      }
    });

    const waitFor = (type: string, timeoutMs = 4000) => {
      const existing = msgs.find((m) => m.type === type);
      if (existing) return Promise.resolve(existing);
      return new Promise<Record<string, unknown>>((res, rej) => {
        const timer = setTimeout(() => rej(new Error(`Timeout waiting for ${type}; got ${msgs.map((x) => x.type).join(',')}`)), timeoutMs);
        waiters.push({
          type,
          res: (m) => {
            clearTimeout(timer);
            res(m);
          },
          rej: (e) => {
            clearTimeout(timer);
            rej(e);
          },
        });
      });
    };

    ws.on('open', () => resolve({ ws, msgs, waitFor }));
    ws.on('error', reject);
  });
}

describe('backendServer (REST, SQLite, Events, Anti-Cheat, Live WS Matchmaking)', () => {
  const VK_SECRET = 'super_secret_test_key_12345';
  let ctx: Awaited<ReturnType<typeof createSkatingServer>>;
  let baseUrl: string;
  let wsUrl: string;

  beforeEach(async () => {
    ctx = await createSkatingServer({
      port: 0,
      host: '127.0.0.1',
      dataDir: ':memory:',
      envName: 'test',
      vkAppSecret: VK_SECRET,
      allowDevBypass: true,
      enforceWallClock: false,
      matchmaker: {
        rankExpandMs: 120,
        fallbackMs: 350,
        tickMs: 40,
        startLeadMs: 100,
      },
    });
    baseUrl = `http://127.0.0.1:${ctx.port}`;
    wsUrl = `ws://127.0.0.1:${ctx.port}/ws`;
  });

  afterEach(async () => {
    await ctx.close();
  });

  it('covers all 34 stadiums across the 35-template event catalog and rotates schedule across UTC days/weeks', () => {
    const stadiumSet = new Set(STADIUMS_CONFIG.map((s) => s.id));
    const covered = new Set(EVENTS_CATALOG.map((e) => e.stadiumId));
    expect(EVENTS_CATALOG.length).toBe(35);
    expect(covered.size).toBe(stadiumSet.size);
    for (const id of stadiumSet) {
      expect(covered.has(id)).toBe(true);
    }

    // Advance over 14 days and 12 weeks -> every template gets scheduled
    const baseMs = Date.UTC(2026, 0, 5, 1, 0, 0);
    for (let d = 0; d < 85; d += 1) {
      ensureScheduledEvents(ctx.db, baseMs + d * 86_400_000);
    }
    const scheduledTemplates = ctx.db
      .prepare(`SELECT DISTINCT template_id FROM event_instances`)
      .all() as Array<{ template_id: string }>;
    expect(scheduledTemplates.length).toBe(EVENTS_CATALOG.length);
  });

  it('authenticates VK HMAC, rejects tampered VK sign, hashes Yandex ID, and issues guest tokens', async () => {
    const validVk = signVkQuery({ vk_user_id: '424242', vk_app_id: '999', vk_ts: '1700000000' }, VK_SECRET);
    const vkRes = await fetch(`${baseUrl}/api/auth/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ vkQuery: validVk, displayName: 'Ivan' }),
    }).then((r) => r.json());
    expect(vkRes.ok).toBe(true);
    expect(vkRes.platform).toBe('vk');
    expect(vkRes.userId).toBe('vk_424242');

    // Tampered query must NOT authenticate as vk_424242
    const badVk = validVk.replace('424242', '111111');
    const badRes = await fetch(`${baseUrl}/api/auth/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ vkQuery: badVk }),
    }).then((r) => r.json());
    expect(badRes.platform).toBe('guest');
    expect(badRes.userId).not.toBe('vk_111111');

    // Yandex uniqueId produces deterministic ya_* hash
    const ya1 = await fetch(`${baseUrl}/api/auth/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ yandexUniqueId: 'yandex_player_abc123' }),
    }).then((r) => r.json());
    const ya2 = await fetch(`${baseUrl}/api/auth/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ yandexUniqueId: 'yandex_player_abc123' }),
    }).then((r) => r.json());
    expect(ya1.platform).toBe('yandex');
    expect(ya1.userId).toBe(ya2.userId);
    expect(ya1.userId.startsWith('ya_')).toBe(true);
  });

  it('persists cloud saves and merges concurrent device edits monotonically without losing progress', async () => {
    const auth = await fetch(`${baseUrl}/api/auth/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ devUser: 'merge_user' }),
    }).then((r) => r.json());
    const headers = { 'Content-Type': 'application/json', 'X-SK-Token': auth.token };

    const deviceA = createInitialCareerState();
    deviceA.coins = 500;
    deviceA.unlockedStadiumIds = ['yard_sshor', 'vologda_lokomotiv'];
    deviceA.stats.pushPower = 4;
    deviceA.personalBests['500m'] = {
      timeSec: 42.5,
      stadiumId: 'yard_sshor',
      lapLengthM: 333,
      achievedAt: 100,
      evskRank: '3_adult',
    };

    const putA = await fetch(`${baseUrl}/api/save`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ state: deviceA, clientUpdatedAt: 1000 }),
    }).then((r) => r.json());
    expect(putA.ok).toBe(true);
    expect(putA.rev).toBe(1);

    const deviceB = createInitialCareerState();
    deviceB.coins = 300;
    deviceB.unlockedStadiumIds = ['yard_sshor', 'kolomna_center'];
    deviceB.stats.curveTech = 5;
    deviceB.personalBests['500m'] = {
      timeSec: 41.1,
      stadiumId: 'kolomna_center',
      lapLengthM: 400,
      achievedAt: 200,
      evskRank: '2_adult',
    };

    const putB = await fetch(`${baseUrl}/api/save`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ state: deviceB, clientUpdatedAt: 2000 }),
    }).then((r) => r.json());
    expect(putB.ok).toBe(true);
    expect(putB.merged).toBe(true);
    expect(putB.rev).toBe(2);
    expect(putB.state.coins).toBe(500);
    expect(putB.state.unlockedStadiumIds).toContain('vologda_lokomotiv');
    expect(putB.state.unlockedStadiumIds).toContain('kolomna_center');
    expect(putB.state.stats.pushPower).toBe(4);
    expect(putB.state.stats.curveTech).toBe(5);
    expect(putB.state.personalBests['500m'].timeSec).toBe(41.1);

    // Clock-skew protection: explicit client PUT with clientUpdatedAt < server updated_at
    // must keep the newly equipped boots while unioning owned gear monotonically.
    const skewedEquip = {
      ...putB.state,
      ownedGearIds: Array.from(new Set([...putB.state.ownedGearIds, 'boots_t2_thermo'])),
      equippedGear: { ...putB.state.equippedGear, boots: 'boots_t2_thermo' },
    };
    const putSkew = await fetch(`${baseUrl}/api/save`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ state: skewedEquip, clientUpdatedAt: 1 }),
    }).then((r) => r.json());
    expect(putSkew.ok).toBe(true);
    expect(putSkew.state.ownedGearIds).toContain('boots_t2_thermo');
    expect(putSkew.state.equippedGear.boots).toBe('boots_t2_thermo');

    // Explicit career reset (forceReplace: true) must overwrite old server state cleanly.
    const freshReset = createInitialCareerState();
    const putReset = await fetch(`${baseUrl}/api/save`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ state: freshReset, clientUpdatedAt: Date.now(), forceReplace: true }),
    }).then((r) => r.json());
    expect(putReset.ok).toBe(true);
    expect(putReset.merged).toBe(false);
    expect(putReset.rev).toBe(putSkew.rev + 1);
    expect(putReset.state.coins).toBe(300);
    expect(putReset.state.currentRank).toBe('none');
    expect(putReset.state.personalBests).toEqual({});
  });

  it('enforces strict 1 official attempt (409 lock), free warmup, anti-cheat checks, finalization & single-claim reward (409)', async () => {
    const u1 = await fetch(`${baseUrl}/api/auth/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ devUser: 'racer_one', displayName: 'One' }),
    }).then((r) => r.json());
    const u2 = await fetch(`${baseUrl}/api/auth/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ devUser: 'racer_two', displayName: 'Two' }),
    }).then((r) => r.json());

    const eventsRes = await fetch(`${baseUrl}/api/events`, {
      headers: { 'X-SK-Token': u1.token },
    }).then((r) => r.json());
    expect(eventsRes.ok).toBe(true);
    expect(eventsRes.active.length).toBeGreaterThanOrEqual(4);

    // Pick an event with minRank === 'none' or pass a high rank
    const ev = eventsRes.active.find((e: { distanceId: string }) => e.distanceId === '500m') ?? eventsRes.active[0];
    const validTime = ev.distanceId === '500m' ? 40.5 : ev.distanceId === '1000m' ? 82.0 : ev.distanceId === '1500m' ? 122.0 : ev.distanceId === '3000m' ? 245.0 : ev.distanceId === '5000m' ? 410.0 : ev.distanceId === '10000m' ? 820.0 : 220.0;

    // Warmup must NOT lock attempt
    const warm = await fetch(`${baseUrl}/api/events/${ev.eventId}/warmup`, { method: 'POST' });
    expect(warm.status).toBe(200);
    const warm2 = await fetch(`${baseUrl}/api/events/${ev.eventId}/warmup`, { method: 'POST' });
    expect(warm2.status).toBe(200);

    // Official start locks 1 attempt
    const start1 = await fetch(`${baseUrl}/api/events/${ev.eventId}/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-SK-Token': u1.token },
      body: JSON.stringify({ playerName: 'One', currentRank: 'msmk' }),
    });
    expect(start1.status).toBe(200);
    const s1Body = await start1.json();
    expect(s1Body.attemptToken).toBeTruthy();

    // 2nd official start MUST return 409 Conflict
    const startDup = await fetch(`${baseUrl}/api/events/${ev.eventId}/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-SK-Token': u1.token },
      body: JSON.stringify({ playerName: 'One', currentRank: 'msmk' }),
    });
    expect(startDup.status).toBe(409);

    // Anti-cheat rejects impossible time
    const badStart = await fetch(`${baseUrl}/api/events/${ev.eventId}/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-SK-Token': u2.token },
      body: JSON.stringify({ playerName: 'Two', currentRank: 'msmk' }),
    }).then((r) => r.json());
    const badFinish = await fetch(`${baseUrl}/api/events/${ev.eventId}/finish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-SK-Token': u2.token },
      body: JSON.stringify({ attemptToken: badStart.attemptToken, disqualified: false, finishTimeSec: 5.0 }),
    });
    expect(badFinish.status).toBe(422);

    // Valid finish with ghost for player 1
    const fin1 = await fetch(`${baseUrl}/api/events/${ev.eventId}/finish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-SK-Token': u1.token },
      body: JSON.stringify({
        attemptToken: s1Body.attemptToken,
        disqualified: false,
        finishTimeSec: validTime,
        splitsSec: [validTime / 2, validTime],
        ghostRun: makeGhost(ev.stadiumId, ev.distanceId, ev.lapLengthM, validTime),
      }),
    });
    expect(fin1.status).toBe(200);
    const fin1Body = await fin1.json();
    expect(fin1Body.currentRank).toBe(1);

    // Duplicate finish rejected with 409
    const finDup = await fetch(`${baseUrl}/api/events/${ev.eventId}/finish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-SK-Token': u1.token },
      body: JSON.stringify({ attemptToken: s1Body.attemptToken, disqualified: false, finishTimeSec: validTime }),
    });
    expect(finDup.status).toBe(409);

    // Finalize event and verify single-claim reward
    const finEv = await fetch(`${baseUrl}/api/staging/finalize-now`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventId: ev.eventId }),
    }).then((r) => r.json());
    expect(finEv.ok).toBe(true);

    const claim1 = await fetch(`${baseUrl}/api/events/${ev.eventId}/claim`, {
      method: 'POST',
      headers: { 'X-SK-Token': u1.token },
    });
    expect(claim1.status).toBe(200);
    const claimBody = await claim1.json();
    expect(claimBody.rank).toBe(1);
    expect(claimBody.coins).toBeGreaterThan(0);

    const claim2 = await fetch(`${baseUrl}/api/events/${ev.eventId}/claim`, {
      method: 'POST',
      headers: { 'X-SK-Token': u1.token },
    });
    expect(claim2.status).toBe(409);
  });

  it('matches 2 live WS players in opposite lanes, relays race_state/knockdown, handles disconnect, and falls back solo to bots', async () => {
    const c1 = await wsOpen(wsUrl);
    const c2 = await wsOpen(wsUrl);
    const solo = await wsOpen(wsUrl);

    c1.ws.send(JSON.stringify({
      type: 'mm_join',
      playerId: 'p1',
      name: 'Alice',
      rank: '1_jun',
      stadiumId: 'yard_sshor',
      distanceId: '500m',
      lapLengthM: 400,
      category: 'women',
    }));
    c2.ws.send(JSON.stringify({
      type: 'mm_join',
      playerId: 'p2',
      name: 'Kate',
      rank: '2_jun',
      stadiumId: 'yard_sshor',
      distanceId: '500m',
      lapLengthM: 400,
      category: 'women',
    }));
    solo.ws.send(JSON.stringify({
      type: 'mm_join',
      playerId: 'solo',
      name: 'Solo',
      rank: 'ms',
      stadiumId: 'almaty_medeo',
      distanceId: '1500m',
      lapLengthM: 400,
      category: 'men',
    }));

    const r1 = await c1.waitFor('room_start');
    const r2 = await c2.waitFor('room_start');
    expect(r1.roomId).toBe(r2.roomId);
    expect(r1.seed).toBe(r2.seed);
    const lane1 = (r1.you as { lane: string }).lane;
    const lane2 = (r2.you as { lane: string }).lane;
    expect(lane1).not.toBe(lane2);

    // Relay state
    c1.ws.send(JSON.stringify({ type: 'race_state', roomId: r1.roomId, t: 1.2, distanceM: 18.5, sAlongOval: 18.5, lateralOffsetM: 0, lane: lane1, speedMs: 12.1 }));
    const relayedState = await c2.waitFor('race_state');
    expect(relayedState.fromPlayerId).toBe('p1');
    expect(relayedState.distanceM).toBe(18.5);

    // Relay knockdown
    c1.ws.send(JSON.stringify({ type: 'race_knockdown', roomId: r1.roomId, victimPlayerId: 'p2', cause: 'knockdown', atSec: 2.0 }));
    const relayedKd = await c2.waitFor('race_knockdown');
    expect(relayedKd.victimPlayerId).toBe('p2');

    // Solo fallback to bots
    const fb = await solo.waitFor('mm_fallback_bots');
    expect(fb.type).toBe('mm_fallback_bots');

    // Disconnect triggers peer_disconnected
    c1.ws.close();
    const disc = await c2.waitFor('peer_disconnected');
    expect(disc.playerId).toBe('p1');

    c2.ws.close();
    solo.ws.close();
  });

  it('matches 2 live players over SSE + HTTP POST fallback, relays state/knockdown, reports status, and notifies disconnect', async () => {
    const openSse = async (clientId: string) => {
      const controller = new AbortController();
      const res = await fetch(`${baseUrl}/api/online/stream?clientId=${encodeURIComponent(clientId)}`, {
        signal: controller.signal,
      });
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('text/event-stream');
      expect(res.headers.get('x-accel-buffering')).toBe('no');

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
                if (line.startsWith('data:')) {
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
              }
              idx = buf.indexOf('\n\n');
            }
          }
        } catch {
          // Stream aborted on cleanup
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
    };

    const s1 = await openSse('sse_p1');
    const s2 = await openSse('sse_p2');

    const statusBefore = await fetch(`${baseUrl}/api/online/status`).then((r) => r.json());
    expect(statusBefore.ok).toBe(true);
    expect(statusBefore.onlinePlayers).toBeGreaterThanOrEqual(2);

    await s1.send({
      type: 'mm_join',
      playerId: 'sp1',
      name: 'Elena',
      rank: '1_jun',
      stadiumId: 'vologda_lokomotiv',
      distanceId: '500m',
      lapLengthM: 400,
      category: 'women',
    });
    await s2.send({
      type: 'mm_join',
      playerId: 'sp2',
      name: 'Daria',
      rank: '2_jun',
      stadiumId: 'vologda_lokomotiv',
      distanceId: '500m',
      lapLengthM: 400,
      category: 'women',
    });

    const r1 = await s1.waitFor('room_start');
    const r2 = await s2.waitFor('room_start');
    expect(r1.roomId).toBe(r2.roomId);
    const lane1 = (r1.you as { lane: string }).lane;
    const lane2 = (r2.you as { lane: string }).lane;
    expect(lane1).not.toBe(lane2);

    await s1.send({
      type: 'race_state',
      roomId: r1.roomId,
      t: 2.1,
      distanceM: 29.4,
      sAlongOval: 29.4,
      lateralOffsetM: 0,
      lane: lane1,
      speedMs: 13.0,
    });
    const st = await s2.waitFor('race_state');
    expect(st.fromPlayerId).toBe('sp1');
    expect(st.distanceM).toBe(29.4);

    await s1.send({
      type: 'race_knockdown',
      roomId: r1.roomId,
      victimPlayerId: 'sp2',
      cause: 'knockdown',
      atSec: 3.0,
    });
    const kd = await s2.waitFor('race_knockdown');
    expect(kd.victimPlayerId).toBe('sp2');

    await s1.close();
    const disc = await s2.waitFor('peer_disconnected');
    expect(disc.playerId).toBe('sp1');

    await s2.close();
  });
});
