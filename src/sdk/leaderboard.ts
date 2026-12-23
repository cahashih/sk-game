import { HybridCloudStorage } from '@yandex-sdk';
import { DISTANCES_CONFIG } from '../config/distances';
import {
  EVSK_NORMS_TIERS,
  getEvskNormsForStadium,
  getStadiumEffectiveMaxRank,
  minEvskRank,
} from '../config/evsk';
import { getStadiumById } from '../config/stadiums';
import type { SupportedLang } from '../i18n';
import type { DistanceId, EvskRankId, GhostRun, SkaterCategory } from '../types/domain';
import { createSeededRivalGhost } from './ghostShare';
import { type PlatformService, platformService } from './platform';

export interface LeaderboardRecord {
  rank: number;
  score: number;
  timeSec: number;
  playerName: string;
  stadiumId: string;
  distanceId: DistanceId;
  lapLengthM: number;
  evskRank: EvskRankId;
  isCurrentPlayer: boolean;
  isRival: boolean;
  ghost?: GhostRun;
}

interface StoredPlayerEntry {
  timeSec: number;
  score: number;
  playerName: string;
  stadiumId: string;
  distanceId: DistanceId;
  lapLengthM: number;
  evskRank: EvskRankId;
  category: SkaterCategory;
  updatedAt: number;
}

const LEADERBOARD_STORAGE_KEY = 'lb_v1';

const SEEDED_RIVAL_PROFILES_MEN: ReadonlyArray<{
  name: string;
  nameRu: string;
  factor: number;
  preferredTierIdx: number;
}> = [
  { name: 'P. Kulizhnikov', nameRu: 'П. Кулижников', factor: 0.96, preferredTierIdx: 7 },
  { name: 'R. Zakharov', nameRu: 'Р. Захаров', factor: 1.0, preferredTierIdx: 6 },
  { name: 'D. Yuskov', nameRu: 'Д. Юсков', factor: 1.04, preferredTierIdx: 5 },
  { name: 'A. Rumyantsev', nameRu: 'А. Румянцев', factor: 1.09, preferredTierIdx: 4 },
  { name: 'M. Trofimov', nameRu: 'М. Трофимов', factor: 1.15, preferredTierIdx: 3 },
  { name: 'K. Voronin', nameRu: 'К. Воронин', factor: 1.22, preferredTierIdx: 2 },
];

const SEEDED_RIVAL_PROFILES_WOMEN: ReadonlyArray<{
  name: string;
  nameRu: string;
  factor: number;
  preferredTierIdx: number;
}> = [
  { name: 'O. Fatkulina', nameRu: 'О. Фаткулина', factor: 0.96, preferredTierIdx: 7 },
  { name: 'N. Voronina', nameRu: 'Н. Воронина', factor: 1.0, preferredTierIdx: 6 },
  { name: 'E. Golubeva', nameRu: 'Е. Голубева', factor: 1.04, preferredTierIdx: 5 },
  { name: 'D. Kachanova', nameRu: 'Д. Качанова', factor: 1.09, preferredTierIdx: 4 },
  { name: 'A. Golikova', nameRu: 'А. Голикова', factor: 1.15, preferredTierIdx: 3 },
  { name: 'E. Lalenkova', nameRu: 'Е. Лаленкова', factor: 1.22, preferredTierIdx: 2 },
];

function computeSeededTimeSec(
  stadiumId: string,
  distanceId: DistanceId,
  category: SkaterCategory,
  tierIdx: number,
  factor: number
): number {
  const stadium = getStadiumById(stadiumId);
  const distCfg = DISTANCES_CONFIG[distanceId];
  const nominalM = category === 'men' ? distCfg.nominalMetersMen : distCfg.nominalMetersWomen;

  const altBonus = 1 - Math.min(0.045, stadium.altitudeM / 45000);
  const iceFactor = 1 + (5 - stadium.iceQualityStars) * 0.015;

  const norms =
    getEvskNormsForStadium(stadium, distanceId, category) ??
    getEvskNormsForStadium(stadium, distanceId, 'men');

  if (norms && norms.length > 0) {
    const safeIdx = Math.min(norms.length - 1, Math.max(0, tierIdx));
    return Number((norms[safeIdx] * factor * altBonus * iceFactor).toFixed(2));
  }

  const baseSpeed = distanceId === 'team_pursuit' ? 13.5 : 12.6;
  return Number(((nominalM / baseSpeed) * factor * altBonus * iceFactor).toFixed(2));
}

function inferEvskRankForTime(
  stadiumId: string,
  distanceId: DistanceId,
  category: SkaterCategory,
  timeSec: number
): EvskRankId {
  const stadium = getStadiumById(stadiumId);
  const distCfg = DISTANCES_CONFIG[distanceId];
  const norms = getEvskNormsForStadium(stadium, distanceId, category);
  if (!distCfg.officialEvskCategories.includes(category) || !norms) {
    return 'none';
  }
  let uncapped: EvskRankId = 'none';
  for (let i = norms.length - 1; i >= 0; i -= 1) {
    if (timeSec <= norms[i]) {
      uncapped = EVSK_NORMS_TIERS[i];
      break;
    }
  }
  return minEvskRank(uncapped, getStadiumEffectiveMaxRank(stadium));
}

export class LeaderboardService {
  private storage: HybridCloudStorage;
  private platform: PlatformService;

  constructor(storage?: HybridCloudStorage, platform: PlatformService = platformService) {
    this.platform = platform;
    this.storage = storage ?? platform.getBridge().storage;
  }

  public getSeededRivals(
    stadiumId: string,
    distanceId: DistanceId,
    category: SkaterCategory = 'men',
    lang: SupportedLang = 'en'
  ): LeaderboardRecord[] {
    const stadium = getStadiumById(stadiumId);
    const profiles =
      category === 'women' ? SEEDED_RIVAL_PROFILES_WOMEN : SEEDED_RIVAL_PROFILES_MEN;
    const records: LeaderboardRecord[] = profiles.map((profile, idx) => {
      const displayName = lang === 'ru' ? profile.nameRu : profile.name;
      const timeSec = computeSeededTimeSec(
        stadium.id,
        distanceId,
        category,
        profile.preferredTierIdx,
        profile.factor
      );
      const finishTimeCs = Math.round(timeSec * 100);
      const baseGhost = createSeededRivalGhost(
        stadium.id,
        distanceId,
        stadium.lapLengthM,
        category,
        displayName
      );
      const ghost: GhostRun = {
        ...baseGhost,
        finishTimeCs,
      };
      return {
        rank: idx + 1,
        score: finishTimeCs,
        timeSec,
        playerName: displayName,
        stadiumId: stadium.id,
        distanceId,
        lapLengthM: stadium.lapLengthM,
        evskRank: inferEvskRankForTime(stadium.id, distanceId, category, timeSec),
        isCurrentPlayer: false,
        isRival: true,
        ghost,
      };
    });

    records.sort((a, b) => a.timeSec - b.timeSec);
    return records.map((rec, i) => ({ ...rec, rank: i + 1 }));
  }

  private async loadStoredMap(): Promise<Record<string, StoredPlayerEntry>> {
    const loaded = await this.storage.load<unknown>(LEADERBOARD_STORAGE_KEY, {});
    if (!loaded || typeof loaded !== 'object' || Array.isArray(loaded)) {
      return {};
    }
    return { ...(loaded as Record<string, StoredPlayerEntry>) };
  }

  public async getEntries(
    stadiumId: string,
    distanceId: DistanceId,
    category: SkaterCategory = 'men',
    lang: SupportedLang = 'en'
  ): Promise<LeaderboardRecord[]> {
    const rivals = this.getSeededRivals(stadiumId, distanceId, category, lang);
    const storedMap = await this.loadStoredMap();
    const key = `${stadiumId}:${distanceId}:${category}`;
    const playerBest = storedMap[key];

    const combined: LeaderboardRecord[] = [...rivals];

    if (
      playerBest &&
      typeof playerBest.timeSec === 'number' &&
      Number.isFinite(playerBest.timeSec) &&
      playerBest.timeSec > 0
    ) {
      combined.push({
        rank: 0,
        score: playerBest.score,
        timeSec: playerBest.timeSec,
        playerName: playerBest.playerName,
        stadiumId: playerBest.stadiumId,
        distanceId: playerBest.distanceId,
        lapLengthM: playerBest.lapLengthM,
        evskRank: playerBest.evskRank,
        isCurrentPlayer: true,
        isRival: false,
      });
    }

    if (!this.platform.isMock()) {
      try {
        const nativeEntries = await this.platform.getNativeLeaderboard(stadiumId, distanceId, 10);
        for (const entry of nativeEntries) {
          if (entry.isCurrentPlayer) continue;
          const timeSec = Number((entry.score / 1000).toFixed(2));
          if (timeSec <= 0) continue;
          combined.push({
            rank: entry.rank,
            score: entry.score,
            timeSec,
            playerName: entry.playerName,
            stadiumId,
            distanceId,
            lapLengthM: getStadiumById(stadiumId).lapLengthM,
            evskRank: inferEvskRankForTime(stadiumId, distanceId, category, timeSec),
            isCurrentPlayer: false,
            isRival: false,
          });
        }
      } catch {
        // Native leaderboard lookup is optional
      }
    }

    combined.sort((a, b) => a.timeSec - b.timeSec);
    return combined.map((entry, idx) => ({
      ...entry,
      rank: idx + 1,
    }));
  }

  public async submitScore(params: {
    stadiumId: string;
    distanceId: DistanceId;
    lapLengthM: number;
    timeSec: number;
    playerName: string;
    evskRank: EvskRankId;
    category?: SkaterCategory;
  }): Promise<{ isNewStadiumBest: boolean; entries: LeaderboardRecord[] }> {
    const category = params.category ?? 'men';
    const roundedTimeSec = Number(params.timeSec.toFixed(2));

    if (!Number.isFinite(roundedTimeSec) || roundedTimeSec <= 0) {
      return {
        isNewStadiumBest: false,
        entries: await this.getEntries(params.stadiumId, params.distanceId, category),
      };
    }

    const storedMap = await this.loadStoredMap();
    const key = `${params.stadiumId}:${params.distanceId}:${category}`;
    const prev = storedMap[key];
    const isNewStadiumBest = !prev || roundedTimeSec < prev.timeSec;

    if (isNewStadiumBest) {
      storedMap[key] = {
        timeSec: roundedTimeSec,
        score: Math.round(roundedTimeSec * 100),
        playerName: (params.playerName || 'Skater').trim().slice(0, 24) || 'Skater',
        stadiumId: params.stadiumId,
        distanceId: params.distanceId,
        lapLengthM: params.lapLengthM,
        evskRank: params.evskRank,
        category,
        updatedAt: Date.now(),
      };
      await this.storage.save(LEADERBOARD_STORAGE_KEY, storedMap, false);
    }

    void this.platform
      .submitLeaderboard(params.stadiumId, params.distanceId, Math.round(roundedTimeSec * 1000))
      .catch(() => {});

    const entries = await this.getEntries(params.stadiumId, params.distanceId, category);
    return { isNewStadiumBest, entries };
  }
}

export const leaderboardService = new LeaderboardService();
