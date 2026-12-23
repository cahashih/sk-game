import { click } from '../click';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Lock, Share2 } from 'lucide-react';
import { DISTANCE_ORDER, DISTANCES_CONFIG } from '../../config/distances';
import { EVSK_RANKS } from '../../config/evsk';
import { STADIUMS_CONFIG } from '../../config/stadiums';
import { soundEngine } from '../../audio/SoundEngine';
import { t } from '../../i18n';
import { encodeGhostRun } from '../../sdk/ghostShare';
import { leaderboardService, type LeaderboardRecord } from '../../sdk/leaderboard';
import { platformService } from '../../sdk/platform';
import { useGameStore } from '../../store/gameStore';
import type { DistanceId, SkaterCategory } from '../../types/domain';
import { formatRaceTime } from '../format';
import { distanceTileLabel } from '../labels';
import { ART } from '../art';
import { ArtIcon } from '../components/ArtIcon';
import { ScreenFrame } from '../components/ScreenFrame';

export interface LeaderboardsProps {
  onRaceWithGhost: () => void;
  onBack?: () => void;
  onOpenCareer?: () => void;
  onOpenEvsk?: () => void;
}

const noop = () => {};

/** Record table in the hall of fame: distance / division tiles, medals and ghost duels. */
export function Leaderboards({ onRaceWithGhost, onBack, onOpenCareer, onOpenEvsk }: LeaderboardsProps) {
  const career = useGameStore((s) => s.career);
  const setActiveGhost = useGameStore((s) => s.setActiveGhost);
  const selectStadium = useGameStore((s) => s.selectStadium);
  const selectDistance = useGameStore((s) => s.selectDistance);
  const setCategory = useGameStore((s) => s.setCategory);

  const [stadiumId, setStadiumId] = useState(career.selectedStadiumId);
  const [distanceId, setDistanceId] = useState<DistanceId>(career.selectedDistanceId);
  const [category, setCategoryFilter] = useState<SkaterCategory>(career.category);
  const lang = career.lang;
  const [entries, setEntries] = useState<LeaderboardRecord[]>(() =>
    leaderboardService.getSeededRivals(
      career.selectedStadiumId,
      career.selectedDistanceId,
      career.category,
      lang
    )
  );

  const stadiumStripRef = useRef<HTMLDivElement | null>(null);
  const isStadiumUnlocked = career.unlockedStadiumIds.includes(stadiumId);

  const duplicateCityCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of STADIUMS_CONFIG) {
      const city = t(lang, s.cityKey);
      counts.set(city, (counts.get(city) ?? 0) + 1);
    }
    return counts;
  }, [lang]);

  const stadiumPillLabel = (s: (typeof STADIUMS_CONFIG)[number]) => {
    const city = t(lang, s.cityKey);
    if ((duplicateCityCounts.get(city) ?? 0) > 1) {
      return t(lang, s.nameKey);
    }
    return city;
  };

  const scrollStadiumStrip = (dir: -1 | 1) => {
    const el = stadiumStripRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(220, el.clientWidth * 0.6), behavior: 'smooth' });
  };

  useEffect(() => {
    let active = true;
    void leaderboardService.getEntries(stadiumId, distanceId, category, lang).then((rows) => {
      if (active) setEntries(rows);
    });
    return () => {
      active = false;
    };
  }, [stadiumId, distanceId, category, lang, career.personalBests]);

  const savedGhost = career.savedGhosts[`${stadiumId}:${distanceId}`] ?? null;
  const stadium = STADIUMS_CONFIG.find((s) => s.id === stadiumId) ?? STADIUMS_CONFIG[0];



  const medalFor = (rank: number) =>
    rank === 1 ? ART.medal('gold') : rank === 2 ? ART.medal('silver') : rank === 3 ? ART.medal('bronze') : null;

  return (
    <ScreenFrame
      testId="leaderboards-screen"
      background={ART.backgrounds.hallOfFame}
      title={t(lang, 'leaderboard.title')}
      onBack={onBack ?? noop}
      onOpenCareer={onOpenCareer ?? noop}
      onOpenEvsk={onOpenEvsk ?? noop}
      bodyClassName="lb-body"
      scroll
    >
      <section className="panel lb-panel">
        <div className="lb-filters">
          <div className="tile-row" role="group" aria-label={t(lang, 'quickSetup.distance')}>
            {DISTANCE_ORDER.map((id) => (
              <button
                key={id}
                type="button"
                className="tile tile--sm"
                data-testid={`leaderboard-distance-btn-${id}`}
                aria-pressed={distanceId === id}
                onClick={click(() => setDistanceId(id))}
              >
                <span className="tile__label">{distanceTileLabel(lang, id)}</span>
              </button>
            ))}
          </div>
          <div className="tile-row" role="group" aria-label={t(lang, 'quickSetup.category')}>
            {(['men', 'women'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                className="tile tile--sm"
                data-testid={`leaderboard-category-${cat}`}
                aria-pressed={category === cat}
                onClick={click(() => setCategoryFilter(cat))}
              >
                <span className="tile__label">{t(lang, cat === 'men' ? 'common.men' : 'common.women')}</span>
              </button>
            ))}
          </div>

          <div className="lb-stadiums-wrap">
            <button
              type="button"
              className="round-btn round-btn--sm lb-stadiums__arrow"
              aria-label={t(lang, 'stadiums.scrollBack')}
              onClick={() => scrollStadiumStrip(-1)}
            >
              <ChevronLeft strokeWidth={3} />
            </button>
            <div
              className="lb-stadiums"
              ref={stadiumStripRef}
              role="group"
              aria-label={t(lang, 'quickSetup.stadium')}
            >
              {STADIUMS_CONFIG.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={`filter-pill lb-stadium${stadiumId === s.id ? ' is-active' : ''}`}
                  data-testid={`leaderboard-stadium-btn-${s.id}`}
                  aria-pressed={stadiumId === s.id}
                  title={`${t(lang, s.cityKey)} • ${t(lang, s.nameKey)}`}
                  onClick={click(() => setStadiumId(s.id))}
                >
                  {stadiumPillLabel(s)}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="round-btn round-btn--sm lb-stadiums__arrow"
              aria-label={t(lang, 'stadiums.scrollForward')}
              onClick={() => scrollStadiumStrip(1)}
            >
              <ChevronRight strokeWidth={3} />
            </button>
          </div>

          {/* Hidden mirrors of the filters (automation / assistive tooling) */}
          <label className="sr-only" htmlFor="leaderboard-distance-select">
            {t(lang, 'quickSetup.distance')}
          </label>
          <select
            id="leaderboard-distance-select"
            data-testid="leaderboard-distance-select"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            value={distanceId}
            onChange={(e) => setDistanceId(e.target.value as DistanceId)}
          >
            {DISTANCE_ORDER.map((id) => (
              <option key={id} value={id}>
                {t(lang, DISTANCES_CONFIG[id].nameKey)}
              </option>
            ))}
          </select>
        </div>

        {entries.length === 0 ? (
          <div className="empty-note"><ArtIcon src="./race/props/prop_podium.webp" className="lb-podium" />{t(lang, 'leaderboard.empty')}</div>
        ) : (
          <div className="lb-table-wrap">
            <table className="glass-table lb-table" data-testid="leaderboard-table">
              <thead>
                <tr>
                  <th>{t(lang, 'leaderboard.rank')}</th>
                  <th>{t(lang, 'leaderboard.skater')}</th>
                  <th>{t(lang, 'leaderboard.time')}</th>
                  <th>{t(lang, 'evsk.rankCol')}</th>
                  <th className="lb-actions">{t(lang, 'leaderboard.actionCol')}</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((row) => {
                  const medal = medalFor(row.rank);
                  return (
                    <tr key={`${row.rank}-${row.playerName}-${row.timeSec}`} className={row.isCurrentPlayer ? 'is-me' : undefined}>
                      <td className="lb-rank">
                        {medal ? (
                          <ArtIcon src={medal} alt="" className="lb-medal" />
                        ) : (
                          <span className="lb-rank__num tabular-nums">{row.rank}</span>
                        )}
                      </td>
                      <td className="lb-skater">
                        <b>{row.playerName}</b>
                        <small>
                          {row.isCurrentPlayer ? t(lang, 'leaderboard.yourBest') : t(lang, 'leaderboard.rival')}
                        </small>
                      </td>
                      <td className="tabular-nums lb-time">{formatRaceTime(row.timeSec)}</td>
                      <td>
                        <span className="lb-evsk">
                          <ArtIcon src={ART.evskShield(row.evskRank)} alt="" className="lb-evsk__art" />
                          {t(lang, EVSK_RANKS[row.evskRank]?.shortKey ?? 'evsk.none_short')}
                        </span>
                      </td>
                      <td className="lb-actions">
                        {row.ghost && (
                          <button
                            type="button"
                            className="gbtn gbtn--sm"
                            disabled={!isStadiumUnlocked}
                            title={
                              isStadiumUnlocked
                                ? t(lang, 'leaderboard.raceGhost')
                                : t(lang, 'leaderboard.unlockStadiumFirst')
                            }
                            aria-label={
                              isStadiumUnlocked
                                ? t(lang, 'leaderboard.raceGhost')
                                : t(lang, 'leaderboard.unlockStadiumFirst')
                            }
                            onClick={() => {
                              if (!isStadiumUnlocked) return;
                              soundEngine.unlock();
                              soundEngine.playUiClick();
                              selectStadium(stadiumId);
                              selectDistance(distanceId);
                              setCategory(category);
                              setActiveGhost(row.ghost!);
                              onRaceWithGhost();
                            }}
                          >
                            {!isStadiumUnlocked && <Lock size={12} />}
                            <span className="lb-ghost-full">{t(lang, 'leaderboard.raceGhost')}</span>
                            <span className="lb-ghost-short">{t(lang, 'leaderboard.raceGhostShort')}</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {savedGhost && (
          <button
            type="button"
            className="gbtn gbtn--md lb-invite"
            onClick={() => {
              soundEngine.unlock();
              soundEngine.playUiClick();
              const encoded = encodeGhostRun(savedGhost);
              void platformService.inviteWithGhost(encoded, {
                lang,
                playerName: career.playerName,
                distanceId,
                stadiumId,
                finishTimeCs: savedGhost.finishTimeCs,
              });
            }}
          >
            <Share2 strokeWidth={3} />
            {t(lang, 'leaderboard.inviteFriend')}
          </button>
        )}

        <div className="lb-context">
          <span className="chip">{t(lang, stadium.cityKey)} • {t(lang, stadium.nameKey)}</span>
          <span className="chip">{t(lang, DISTANCES_CONFIG[distanceId].nameKey)}</span>
        </div>
      </section>
    </ScreenFrame>
  );
}
