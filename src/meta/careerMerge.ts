import { compareEvskRanks } from '../config/evsk';
import type {
  AthleteStatKey,
  CareerState,
  DistanceId,
  EventTrophyRecord,
  EvskRankId,
  GearSlot,
  GhostRun,
  PersonalBestRecord,
} from '../types/domain';

const MAX_MERGED_GHOSTS = 20;
const GEAR_SLOTS: readonly GearSlot[] = ['blades', 'boots', 'suit', 'visor'];

function unionStrings<T extends string>(a: readonly T[] = [], b: readonly T[] = []): T[] {
  return Array.from(new Set<T>([...a, ...b]));
}

function mergePersonalBests(
  a: Partial<Record<DistanceId, PersonalBestRecord>>,
  b: Partial<Record<DistanceId, PersonalBestRecord>>
): Partial<Record<DistanceId, PersonalBestRecord>> {
  const out: Partial<Record<DistanceId, PersonalBestRecord>> = { ...a };
  for (const [distKey, recB] of Object.entries(b) as Array<[DistanceId, PersonalBestRecord | undefined]>) {
    if (!recB || !Number.isFinite(recB.timeSec) || recB.timeSec <= 0) continue;
    const recA = out[distKey];
    if (!recA || !Number.isFinite(recA.timeSec) || recB.timeSec < recA.timeSec) {
      out[distKey] = recB;
    }
  }
  return out;
}

function mergeStadiumRecords(
  a: Record<string, Partial<Record<DistanceId, number>>>,
  b: Record<string, Partial<Record<DistanceId, number>>>
): Record<string, Partial<Record<DistanceId, number>>> {
  const out: Record<string, Partial<Record<DistanceId, number>>> = {};
  const stadiumIds = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const stadiumId of stadiumIds) {
    const mapA = a[stadiumId] ?? {};
    const mapB = b[stadiumId] ?? {};
    const merged: Partial<Record<DistanceId, number>> = { ...mapA };
    for (const [distKey, timeB] of Object.entries(mapB) as Array<[DistanceId, number | undefined]>) {
      if (typeof timeB !== 'number' || !Number.isFinite(timeB) || timeB <= 0) continue;
      const timeA = merged[distKey];
      if (typeof timeA !== 'number' || !Number.isFinite(timeA) || timeB < timeA) {
        merged[distKey] = timeB;
      }
    }
    if (Object.keys(merged).length > 0) {
      out[stadiumId] = merged;
    }
  }
  return out;
}

function mergeSavedGhosts(
  a: Record<string, GhostRun>,
  b: Record<string, GhostRun>
): Record<string, GhostRun> {
  const out: Record<string, GhostRun> = { ...a };
  for (const [key, ghostB] of Object.entries(b)) {
    if (!ghostB || ghostB.finishTimeCs <= 0) continue;
    const ghostA = out[key];
    if (!ghostA || ghostB.finishTimeCs < ghostA.finishTimeCs) {
      out[key] = ghostB;
    }
  }
  const keys = Object.keys(out);
  if (keys.length > MAX_MERGED_GHOSTS) {
    const keep = new Set(
      keys
        .sort((ka, kb) => out[ka].finishTimeCs - out[kb].finishTimeCs)
        .slice(0, MAX_MERGED_GHOSTS)
    );
    const trimmed: Record<string, GhostRun> = {};
    for (const k of keys) {
      if (keep.has(k)) trimmed[k] = out[k];
    }
    return trimmed;
  }
  return out;
}

function mergeEventTrophies(
  a: readonly EventTrophyRecord[] = [],
  b: readonly EventTrophyRecord[] = []
): EventTrophyRecord[] {
  const byEvent = new Map<string, EventTrophyRecord>();
  for (const t of [...a, ...b]) {
    if (!t || !t.eventId) continue;
    const prev = byEvent.get(t.eventId);
    if (!prev || t.rank < prev.rank) {
      byEvent.set(t.eventId, t);
    }
  }
  return Array.from(byEvent.values()).sort((x, y) => y.awardedAt - x.awardedAt);
}

/**
 * Deterministic conflict-free monotonic merge used identically by both the backend
 * cloud-save endpoint and the client during hydration/reconciliation.
 */
export function mergeCareerStates(
  serverState: CareerState,
  clientState: CareerState,
  serverUpdatedAt: number,
  clientUpdatedAt: number
): CareerState {
  const preferClient = clientUpdatedAt >= serverUpdatedAt;
  const newer = preferClient ? clientState : serverState;
  const older = preferClient ? serverState : clientState;

  const unlockedStadiumIds = unionStrings(
    serverState.unlockedStadiumIds,
    clientState.unlockedStadiumIds
  );
  const ownedGearIds = unionStrings(serverState.ownedGearIds, clientState.ownedGearIds);
  const earnedEvskBadges = unionStrings<EvskRankId>(
    serverState.earnedEvskBadges,
    clientState.earnedEvskBadges
  );
  const claimedEventRewardIds = unionStrings(
    serverState.claimedEventRewardIds ?? [],
    clientState.claimedEventRewardIds ?? []
  );
  const eventTrophies = mergeEventTrophies(
    serverState.eventTrophies ?? [],
    clientState.eventTrophies ?? []
  );

  const stats = { ...older.stats };
  const statXp = { ...older.statXp };
  for (const key of Object.keys(serverState.stats) as AthleteStatKey[]) {
    const sLv = serverState.stats[key] ?? 1;
    const cLv = clientState.stats[key] ?? 1;
    if (cLv > sLv) {
      stats[key] = cLv;
      statXp[key] = clientState.statXp[key] ?? 0;
    } else if (sLv > cLv) {
      stats[key] = sLv;
      statXp[key] = serverState.statXp[key] ?? 0;
    } else {
      stats[key] = sLv;
      statXp[key] = Math.max(serverState.statXp[key] ?? 0, clientState.statXp[key] ?? 0);
    }
  }

  const equippedGear: Record<GearSlot, string> = { ...older.equippedGear };
  for (const slot of GEAR_SLOTS) {
    const chosen = newer.equippedGear[slot];
    if (chosen && ownedGearIds.includes(chosen)) {
      equippedGear[slot] = chosen;
    } else if (older.equippedGear[slot] && ownedGearIds.includes(older.equippedGear[slot])) {
      equippedGear[slot] = older.equippedGear[slot];
    }
  }

  const selectedStadiumId = unlockedStadiumIds.includes(newer.selectedStadiumId)
    ? newer.selectedStadiumId
    : unlockedStadiumIds.includes(older.selectedStadiumId)
      ? older.selectedStadiumId
      : unlockedStadiumIds[0] ?? 'yard_sshor';

  const currentRank: EvskRankId =
    compareEvskRanks(clientState.currentRank, serverState.currentRank) >= 0
      ? clientState.currentRank
      : serverState.currentRank;

  return {
    ...older,
    ...newer,
    version: 1,
    currentRank,
    coins: Math.max(serverState.coins ?? 0, clientState.coins ?? 0),
    ratingPoints: Math.max(serverState.ratingPoints ?? 0, clientState.ratingPoints ?? 0),
    day: Math.max(serverState.day ?? 1, clientState.day ?? 1),
    secondCoachSlotUnlocked: Boolean(
      serverState.secondCoachSlotUnlocked || clientState.secondCoachSlotUnlocked
    ),
    noAdsOwned: Boolean(serverState.noAdsOwned || clientState.noAdsOwned),
    stats,
    statXp,
    unlockedStadiumIds,
    selectedStadiumId,
    ownedGearIds,
    equippedGear,
    earnedEvskBadges,
    personalBests: mergePersonalBests(serverState.personalBests, clientState.personalBests),
    stadiumRecords: mergeStadiumRecords(serverState.stadiumRecords, clientState.stadiumRecords),
    savedGhosts: mergeSavedGhosts(serverState.savedGhosts, clientState.savedGhosts),
    eventTrophies,
    claimedEventRewardIds,
  };
}
