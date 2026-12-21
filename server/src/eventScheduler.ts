import type { DatabaseSync } from 'node:sqlite';
import {
  EVENTS_CATALOG,
  type EventTemplate,
  resolveEventReward,
} from '../../src/config/eventsCatalog';

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const WEEK_MS = 7 * DAY_MS;
// 1970-01-05T00:00:00Z was Monday 00:00 UTC
const MONDAY_EPOCH_MS = 4 * DAY_MS;

export interface EventInstanceRow {
  event_id: string;
  template_id: string;
  stadium_id: string;
  distance_id: string;
  lap_length_m: number;
  rhythm: string;
  min_rank: string;
  starts_at: number;
  ends_at: number;
  finalized_at: number | null;
}

function getUtcDayIndex(nowMs: number): number {
  return Math.floor(nowMs / DAY_MS);
}

function getUtcWeekIndex(nowMs: number): number {
  return Math.floor((nowMs - MONDAY_EPOCH_MS) / WEEK_MS);
}

function rotatePick<T>(list: readonly T[], startIdx: number, count: number): T[] {
  if (list.length === 0) return [];
  const out: T[] = [];
  const actual = Math.min(count, list.length);
  for (let i = 0; i < actual; i += 1) {
    out.push(list[(startIdx + i + list.length * 100) % list.length]);
  }
  return out;
}

function upsertEvent(
  db: DatabaseSync,
  tpl: EventTemplate,
  windowKey: string,
  distanceIndex: number,
  startsAt: number,
  endsAt: number
): void {
  const distanceId = tpl.distances[((distanceIndex % tpl.distances.length) + tpl.distances.length) % tpl.distances.length];
  const eventId = `${tpl.templateId}__${windowKey}`;
  db.prepare(
    `INSERT OR IGNORE INTO event_instances
      (event_id, template_id, stadium_id, distance_id, lap_length_m, rhythm, min_rank, starts_at, ends_at, finalized_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
  ).run(
    eventId,
    tpl.templateId,
    tpl.stadiumId,
    distanceId,
    tpl.lapLengthM,
    tpl.rhythm,
    tpl.minRank,
    startsAt,
    endsAt
  );
}

/**
 * Deterministically schedules Daily (4/day at 00:00 UTC), Weekend (2/week from Fri 12:00 UTC),
 * and Major (1/week from Mon 00:00 UTC) events across ALL 35 templates (34 stadiums),
 * and finalizes any event whose window has ended.
 */
export function ensureScheduledEvents(db: DatabaseSync, nowMs: number): void {
  const dailyPool = EVENTS_CATALOG.filter((e) => e.rhythm === 'daily_24h');
  const weekend48Pool = EVENTS_CATALOG.filter((e) => e.rhythm === 'weekend_48h');
  const weekend72Pool = EVENTS_CATALOG.filter((e) => e.rhythm === 'weekend_72h');
  const majorPool = EVENTS_CATALOG.filter((e) => e.rhythm === 'major_7d');

  const dayIdx = getUtcDayIndex(nowMs);
  const rookieDaily = dailyPool.filter((e) => e.minRank === 'none');
  const otherDaily = dailyPool.filter((e) => e.minRank !== 'none');
  for (let dOff = 0; dOff <= 1; dOff += 1) {
    const d = dayIdx + dOff;
    const startsAt = d * DAY_MS;
    const endsAt = startsAt + DAY_MS;
    const guaranteed = rookieDaily.length > 0 ? rotatePick(rookieDaily, d, 1) : [];
    const remainingSlots = Math.max(0, 4 - guaranteed.length);
    const rotated = rotatePick(otherDaily.length > 0 ? otherDaily : dailyPool, d * 3, remainingSlots);
    [...guaranteed, ...rotated].forEach((tpl, slot) => {
      upsertEvent(db, tpl, `d${d}`, d + slot, startsAt, endsAt);
    });
  }

  const weekIdx = getUtcWeekIndex(nowMs);
  for (let wOff = 0; wOff <= 1; wOff += 1) {
    const w = weekIdx + wOff;
    const monStart = MONDAY_EPOCH_MS + w * WEEK_MS;
    const friNoon = monStart + 4 * DAY_MS + 12 * HOUR_MS;

    const w48 = rotatePick(weekend48Pool, w, 1)[0];
    if (w48) upsertEvent(db, w48, `w${w}`, w, friNoon, friNoon + 48 * HOUR_MS);

    const w72 = rotatePick(weekend72Pool, w, 1)[0];
    if (w72) upsertEvent(db, w72, `w${w}`, w + 1, friNoon, friNoon + 72 * HOUR_MS);

    const maj = rotatePick(majorPool, w, 1)[0];
    if (maj) upsertEvent(db, maj, `w${w}`, w, monStart, monStart + WEEK_MS);
  }

  const expired = db
    .prepare(
      `SELECT event_id FROM event_instances WHERE ends_at <= ? AND finalized_at IS NULL`
    )
    .all(nowMs) as Array<{ event_id: string }>;

  for (const row of expired) {
    finalizeEvent(db, row.event_id, nowMs);
  }
}

export function finalizeEvent(db: DatabaseSync, eventId: string, nowMs: number): boolean {
  const ev = db
    .prepare(`SELECT * FROM event_instances WHERE event_id = ?`)
    .get(eventId) as EventInstanceRow | undefined;
  if (!ev || ev.finalized_at !== null) return false;

  const isMassStart = ev.distance_id === 'mass_start';
  const rows = db
    .prepare(
      isMassStart
        ? `SELECT user_id, finish_time_sec, sprint_points FROM event_attempts
           WHERE event_id = ? AND status = 'finished' AND finish_time_sec IS NOT NULL
           ORDER BY sprint_points DESC, finish_time_sec ASC, finished_at ASC`
        : `SELECT user_id, finish_time_sec, sprint_points FROM event_attempts
           WHERE event_id = ? AND status = 'finished' AND finish_time_sec IS NOT NULL
           ORDER BY finish_time_sec ASC, finished_at ASC`
    )
    .all(eventId) as Array<{ user_id: string; finish_time_sec: number; sprint_points: number }>;

  const total = rows.length;
  const updateAttempt = db.prepare(
    `UPDATE event_attempts
     SET final_rank = ?, percentile = ?, reward_tier = ?, reward_coins = ?, reward_rating = ?, reward_trophy_id = ?
     WHERE event_id = ? AND user_id = ?`
  );

  rows.forEach((row, idx) => {
    const rank = idx + 1;
    const percentile = total > 0 ? rank / total : 1;
    const reward = resolveEventReward(
      ev.rhythm as 'daily_24h' | 'weekend_48h' | 'weekend_72h' | 'major_7d',
      rank,
      total
    );
    updateAttempt.run(
      rank,
      percentile,
      reward.tierId,
      reward.coins,
      reward.rating,
      reward.trophyId ?? null,
      eventId,
      row.user_id
    );
  });

  db.prepare(`UPDATE event_instances SET finalized_at = ? WHERE event_id = ?`).run(nowMs, eventId);
  return true;
}
