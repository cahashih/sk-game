import { CheckCircle2, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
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
import { ART } from '../art';
import { click } from '../click';
import { ArtIcon } from '../components/ArtIcon';
import { ScreenFrame } from '../components/ScreenFrame';
import { formatRaceTime } from '../format';

export interface EvskBookProps {
  onBack?: () => void;
  onOpenCareer?: () => void;
  onOpenEvsk?: () => void;
}

const noop = () => {};

const NORM_DISTANCES: readonly EvskNormDistance[] = [
  '500m',
  '1000m',
  '1500m',
  '3000m',
  '5000m',
  '10000m',
];

/** EVSK rank ladder in the hall of fame: glossy 3D shields + the norm table. */
export function EvskBook({ onBack, onOpenCareer, onOpenEvsk }: EvskBookProps) {
  const career = useGameStore((s) => s.career);
  const [selectedDist, setSelectedDist] = useState<EvskNormDistance>('500m');
  const [selectedCat, setSelectedCat] = useState<SkaterCategory>(career.category);

  const lang = career.lang;
  const stadium = getStadiumById(career.selectedStadiumId);
  const norms = EVSK_NORMS_SEC[selectedDist]?.[selectedCat];
  const pb = career.personalBests[selectedDist];

  return (
    <ScreenFrame
      testId="evsk-screen"
      background={ART.backgrounds.hallOfFame}
      title={t(lang, 'evsk.title')}
      onBack={onBack ?? noop}
      onOpenCareer={onOpenCareer ?? noop}
      onOpenEvsk={onOpenEvsk ?? noop}
      bodyClassName="evsk-body"
      scroll
    >
      <section className="panel evsk-ladder">
        <div className="evsk-current">
          <div className="evsk-current__rays" aria-hidden="true" />
          <ArtIcon src={ART.evskShield(career.currentRank)} alt="" className="evsk-current__shield" />
          <div>
            <div className="field-label">{t(lang, 'evsk.currentRank')}</div>
            <div className="evsk-current__name">
              {t(lang, EVSK_RANKS[career.currentRank]?.nameKey ?? 'evsk.none_name')}
            </div>
            <div className="evsk-current__sub tabular-nums">
              {t(lang, 'leaderboard.time')}: {selectedDist} —{' '}
              {pb && Number.isFinite(pb.timeSec) ? formatRaceTime(pb.timeSec) : '—'}
            </div>
          </div>
        </div>

        {!stadium.hasElectronicTiming && (
          <div className="alert-banner alert-banner--amber">
            <ShieldAlert size={16} strokeWidth={3} />
            <span>{t(lang, 'stadiums.timingCapNotice')}</span>
          </div>
        )}

        <h2 className="panel__title">{t(lang, 'evsk.earnedBadges')}</h2>
        <ol className="evsk-tiers">
          {EVSK_ORDER.map((rankId) => {
            const meta = EVSK_RANKS[rankId];
            const earned =
              rankId === 'none'
                ? career.currentRank === 'none'
                : career.earnedEvskBadges.includes(rankId);
            const current = career.currentRank === rankId;
            return (
              <li
                key={rankId}
                data-testid={`evsk-tier-${rankId}`}
                className={`evsk-tier${earned ? ' is-earned' : ''}${current ? ' is-current' : ''}`}
              >
                <ArtIcon src={ART.evskShield(rankId)} alt="" className="evsk-tier__shield" />
                <span className="evsk-tier__short">{t(lang, meta.shortKey)}</span>
                <span className="evsk-tier__name">{t(lang, meta.nameKey)}</span>
                {earned && <CheckCircle2 size={16} strokeWidth={3} className="evsk-tier__check" />}
              </li>
            );
          })}
        </ol>
      </section>

      <section className="panel evsk-norms">
        <div className="evsk-norms__filters">
          <div className="tile-row" role="group" aria-label={t(lang, 'evsk.distanceLabel')}>
            {NORM_DISTANCES.map((dist) => (
              <button
                key={dist}
                type="button"
                className="tile tile--sm"
                data-testid={`evsk-distance-${dist}`}
                aria-pressed={selectedDist === dist}
                onClick={click(() => setSelectedDist(dist))}
              >
                <span className="tile__label tabular-nums">
                  {dist.replace('m', '')}
                  {t(lang, 'common.metersShort')}
                </span>
              </button>
            ))}
          </div>
          <div className="tile-row" role="group" aria-label={t(lang, 'quickSetup.category')}>
            {(['men', 'women'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                className="tile tile--sm"
                data-testid={`evsk-category-${cat}`}
                aria-pressed={selectedCat === cat}
                onClick={click(() => setSelectedCat(cat))}
              >
                <span className="tile__label">
                  {t(lang, cat === 'men' ? 'common.men' : 'common.women')}
                </span>
              </button>
            ))}
          </div>
        </div>

        {!norms ? (
          <div className="alert-banner alert-banner--amber">
            <ShieldAlert size={16} strokeWidth={3} />
            <span>{t(lang, 'race.exhibitionNote')}</span>
          </div>
        ) : (
          <table className="glass-table evsk-table">
            <thead>
              <tr>
                <th>{t(lang, 'evsk.currentRank')}</th>
                <th>{t(lang, 'leaderboard.time')}</th>
                <th>{t(lang, 'stadiums.electronicTiming')}</th>
              </tr>
            </thead>
            <tbody>
              {EVSK_NORMS_TIERS.map((tierId, idx) => {
                const meta = EVSK_RANKS[tierId];
                const normSec = norms[idx];
                const metByPb = pb != null && pb.timeSec <= normSec;
                return (
                  <tr key={tierId} className={metByPb ? 'is-met' : undefined}>
                    <td>
                      <span className="evsk-table__rank">
                        <ArtIcon src={ART.evskShield(tierId)} alt="" className="evsk-table__shield" />
                        <span>
                          <b>{t(lang, meta.shortKey)}</b>
                          <small>{t(lang, meta.nameKey)}</small>
                        </span>
                      </span>
                    </td>
                    <td className="tabular-nums evsk-table__time">{formatRaceTime(normSec)}</td>
                    <td className={meta.requiresElectronicTiming ? 'is-warn' : 'is-ok'}>
                      {meta.requiresElectronicTiming
                        ? t(lang, 'evsk.official')
                        : t(lang, 'evsk.manualCap')}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </ScreenFrame>
  );
}
