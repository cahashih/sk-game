import { useEffect, useState } from 'react';
import { Ghost, Share2, Trophy } from 'lucide-react';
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

export interface LeaderboardsProps {
  onRaceWithGhost: () => void;
}

export function Leaderboards({ onRaceWithGhost }: LeaderboardsProps) {
  const career = useGameStore((s) => s.career);
  const setActiveGhost = useGameStore((s) => s.setActiveGhost);
  const selectStadium = useGameStore((s) => s.selectStadium);
  const selectDistance = useGameStore((s) => s.selectDistance);

  const [stadiumId, setStadiumId] = useState(career.selectedStadiumId);
  const [distanceId, setDistanceId] = useState<DistanceId>(career.selectedDistanceId);
  const [category, setCategory] = useState<SkaterCategory>(career.category);
  const [entries, setEntries] = useState<LeaderboardRecord[]>(() =>
    leaderboardService.getSeededRivals(
      career.selectedStadiumId,
      career.selectedDistanceId,
      career.category
    )
  );

  const lang = career.lang;

  useEffect(() => {
    let active = true;
    void leaderboardService.getEntries(stadiumId, distanceId, category).then((rows) => {
      if (active) setEntries(rows);
    });
    return () => {
      active = false;
    };
  }, [stadiumId, distanceId, category, career.personalBests]);

  const savedGhost = career.savedGhosts[`${stadiumId}:${distanceId}`] ?? null;

  return (
    <div className="page-container">
      <section className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 800 }}>
            <Trophy size={18} color="#fbbf24" style={{ verticalAlign: 'middle', marginRight: '6px' }} />
            {t(lang, 'leaderboard.title')}
          </h1>

          {savedGhost && (
            <button
              type="button"
              className="btn-cyan"
              onClick={() => {
                soundEngine.unlock();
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
              <Share2 size={14} />
              {t(lang, 'leaderboard.inviteFriend')}
            </button>
          )}
        </div>

        <div className="grid-3">
          <select
            className="ice-select"
            value={stadiumId}
            onChange={(e) => setStadiumId(e.target.value)}
          >
            {STADIUMS_CONFIG.map((s) => (
              <option key={s.id} value={s.id}>
                {t(lang, s.nameKey)}
              </option>
            ))}
          </select>

          <select
            data-testid="leaderboard-distance-select"
            className="ice-select"
            value={distanceId}
            onChange={(e) => setDistanceId(e.target.value as DistanceId)}
          >
            {DISTANCE_ORDER.map((id) => (
              <option key={id} value={id}>
                {t(lang, DISTANCES_CONFIG[id].nameKey)}
              </option>
            ))}
          </select>

          <select
            className="ice-select"
            value={category}
            onChange={(e) => setCategory(e.target.value as SkaterCategory)}
          >
            <option value="men">{t(lang, 'common.men')}</option>
            <option value="women">{t(lang, 'common.women')}</option>
          </select>
        </div>

        {entries.length === 0 ? (
          <div style={{ padding: '16px', textAlign: 'center', color: '#94a3b8' }}>
            {t(lang, 'leaderboard.empty')}
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table data-testid="leaderboard-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
              <thead>
                <tr style={{ color: '#94a3b8', textAlign: 'left', borderBottom: '1px solid rgba(148,163,184,0.25)' }}>
                  <th style={{ padding: '8px' }}>{t(lang, 'leaderboard.rank')}</th>
                  <th style={{ padding: '8px' }}>{t(lang, 'leaderboard.skater')}</th>
                  <th style={{ padding: '8px' }}>{t(lang, 'leaderboard.time')}</th>
                  <th style={{ padding: '8px' }}>{t(lang, 'evsk.currentRank')}</th>
                  <th style={{ padding: '8px' }}></th>
                </tr>
              </thead>
              <tbody>
                {entries.map((row) => (
                  <tr
                    key={`${row.rank}-${row.playerName}-${row.timeSec}`}
                    style={{
                      borderBottom: '1px solid rgba(148,163,184,0.12)',
                      background: row.isCurrentPlayer ? 'rgba(8, 47, 73, 0.55)' : undefined,
                    }}
                  >
                    <td className="tabular-nums" style={{ padding: '8px', fontWeight: 800 }}>
                      {row.rank}
                    </td>
                    <td style={{ padding: '8px', fontWeight: 700 }}>
                      {row.playerName}{' '}
                      <span style={{ fontSize: '11px', color: row.isCurrentPlayer ? '#4ade80' : '#94a3b8' }}>
                        ({row.isCurrentPlayer ? t(lang, 'leaderboard.yourBest') : t(lang, 'leaderboard.rival')})
                      </span>
                    </td>
                    <td className="tabular-nums" style={{ padding: '8px', fontWeight: 800, color: '#38bdf8' }}>
                      {formatRaceTime(row.timeSec)}
                    </td>
                    <td style={{ padding: '8px' }}>
                      {t(lang, EVSK_RANKS[row.evskRank]?.shortKey ?? 'evsk.none_short')}
                    </td>
                    <td style={{ padding: '8px', textAlign: 'right' }}>
                      {row.ghost && (
                        <button
                          type="button"
                          className="btn-ghost"
                          style={{ padding: '5px 9px', fontSize: '11px' }}
                          onClick={() => {
                            soundEngine.unlock();
                            soundEngine.playUiClick();
                            if (career.unlockedStadiumIds.includes(stadiumId)) {
                              selectStadium(stadiumId);
                            }
                            selectDistance(distanceId);
                            setActiveGhost(row.ghost!);
                            onRaceWithGhost();
                          }}
                        >
                          <Ghost size={12} />
                          {t(lang, 'leaderboard.raceGhost')}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
