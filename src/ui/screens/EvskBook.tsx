import { useState } from 'react';
import { Award, CheckCircle2, ShieldAlert } from 'lucide-react';
import {
  EVSK_NORMS_SEC,
  EVSK_NORMS_TIERS,
  EVSK_ORDER,
  EVSK_RANKS,
  type EvskNormDistance,
} from '../../config/evsk';
import { getStadiumById } from '../../config/stadiums';
import { t } from '../../i18n';
import { useGameStore } from '../../store/gameStore';
import type { SkaterCategory } from '../../types/domain';
import { formatRaceTime } from '../format';

const NORM_DISTANCES: readonly EvskNormDistance[] = [
  '500m',
  '1000m',
  '1500m',
  '3000m',
  '5000m',
  '10000m',
];

export function EvskBook() {
  const career = useGameStore((s) => s.career);
  const [selectedDist, setSelectedDist] = useState<EvskNormDistance>('500m');
  const [selectedCat, setSelectedCat] = useState<SkaterCategory>(career.category);

  const lang = career.lang;
  const stadium = getStadiumById(career.selectedStadiumId);
  const norms = EVSK_NORMS_SEC[selectedDist]?.[selectedCat];
  const pb = career.personalBests[selectedDist];

  return (
    <div className="page-container">
      <section className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 800 }}>{t(lang, 'evsk.title')}</h1>
          <span className="badge-pill" style={{ background: 'rgba(34, 197, 94, 0.22)', border: '1px solid #4ade80', color: '#dcfce7' }}>
            <Award size={14} />
            {t(lang, 'evsk.currentRank')}: {t(lang, EVSK_RANKS[career.currentRank]?.nameKey ?? 'evsk.none_name')}
          </span>
        </div>

        {!stadium.hasElectronicTiming && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '8px 11px',
              borderRadius: '9px',
              background: 'rgba(180, 83, 9, 0.25)',
              border: '1px solid rgba(251, 191, 36, 0.45)',
              fontSize: '12px',
              color: '#fde68a',
              fontWeight: 700,
            }}
          >
            <ShieldAlert size={15} />
            {t(lang, 'stadiums.timingCapNotice')}
          </div>
        )}

        <div className="field-label">{t(lang, 'evsk.earnedBadges')}</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {EVSK_ORDER.map((rankId) => {
            const meta = EVSK_RANKS[rankId];
            const earned =
              rankId === 'none'
                ? career.currentRank === 'none'
                : career.earnedEvskBadges.includes(rankId);
            return (
              <span
                key={rankId}
                data-testid={`evsk-tier-${rankId}`}
                className="badge-pill"
                style={{
                  background: earned ? 'rgba(22, 163, 74, 0.35)' : 'rgba(15, 23, 42, 0.72)',
                  border: `1px solid ${earned ? '#4ade80' : 'rgba(148, 163, 184, 0.25)'}`,
                  color: earned ? '#dcfce7' : '#94a3b8',
                }}
              >
                {earned && <CheckCircle2 size={12} />}
                {t(lang, meta.shortKey)} — {t(lang, meta.nameKey)}
              </span>
            );
          })}
        </div>
      </section>

      <section className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
          <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>{t(lang, 'evsk.distanceLabel')}</h2>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <select
              className="ice-select"
              style={{ width: 'auto' }}
              value={selectedDist}
              onChange={(e) => setSelectedDist(e.target.value as EvskNormDistance)}
            >
              {NORM_DISTANCES.map((d) => (
                <option key={d} value={d}>
                  {t(lang, `distances.${d}`)}
                </option>
              ))}
            </select>

            <select
              className="ice-select"
              style={{ width: 'auto' }}
              value={selectedCat}
              onChange={(e) => setSelectedCat(e.target.value as SkaterCategory)}
            >
              <option value="men">{t(lang, 'common.men')}</option>
              <option value="women">{t(lang, 'common.women')}</option>
            </select>
          </div>
        </div>

        {!norms ? (
          <div style={{ padding: '12px', borderRadius: '10px', background: 'rgba(180, 83, 9, 0.2)', color: '#fde68a', fontSize: '13px', fontWeight: 700 }}>
            {t(lang, 'race.exhibitionNote')}
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
              <thead>
                <tr style={{ color: '#94a3b8', textAlign: 'left', borderBottom: '1px solid rgba(148,163,184,0.25)' }}>
                  <th style={{ padding: '7px 8px' }}>{t(lang, 'evsk.currentRank')}</th>
                  <th style={{ padding: '7px 8px' }}>{t(lang, 'leaderboard.time')}</th>
                  <th style={{ padding: '7px 8px' }}>{t(lang, 'stadiums.electronicTiming')}</th>
                </tr>
              </thead>
              <tbody>
                {EVSK_NORMS_TIERS.map((tierId, idx) => {
                  const meta = EVSK_RANKS[tierId];
                  const normSec = norms[idx];
                  const metByPb = pb != null && pb.timeSec <= normSec;
                  return (
                    <tr key={tierId} style={{ borderBottom: '1px solid rgba(148,163,184,0.12)' }}>
                      <td style={{ padding: '7px 8px', fontWeight: 800, color: metByPb ? '#4ade80' : '#f8fafc' }}>
                        {t(lang, meta.shortKey)} ({t(lang, meta.nameKey)})
                      </td>
                      <td className="tabular-nums" style={{ padding: '7px 8px', fontWeight: 700, color: '#38bdf8' }}>
                        {formatRaceTime(normSec)}
                      </td>
                      <td style={{ padding: '7px 8px', fontSize: '12px', color: meta.requiresElectronicTiming ? '#fbbf24' : '#4ade80' }}>
                        {meta.requiresElectronicTiming ? t(lang, 'evsk.official') : t(lang, 'evsk.manualCap')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
