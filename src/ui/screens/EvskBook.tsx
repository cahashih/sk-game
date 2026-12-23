import { CheckCircle2, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import {
  EVSK_NORMS_TIERS,
  EVSK_ORDER,
  EVSK_RANKS,
  EVSK_VENUE_CLASS_META,
  EVSK_VENUE_CLASSES,
  getEvskNormsForClass,
  getStadiumEvskClass,
  type EvskNormDistance,
} from '../../config/evsk';
import { DISTANCES_CONFIG } from '../../config/distances';
import { getStadiumById, STADIUMS_CONFIG } from '../../config/stadiums';
import { t } from '../../i18n';
import { useGameStore } from '../../store/gameStore';
import type { EvskVenueClass, SkaterCategory } from '../../types/domain';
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

/** EVSK rank ladder in the hall of fame: glossy 3D shields + 4-class norm tables. */
export function EvskBook({ onBack, onOpenCareer, onOpenEvsk }: EvskBookProps) {
  const career = useGameStore((s) => s.career);
  const stadium = getStadiumById(career.selectedStadiumId);
  const activeStadiumClass = getStadiumEvskClass(stadium);
  const [selectedDist, setSelectedDist] = useState<EvskNormDistance>('500m');
  const [selectedCat, setSelectedCat] = useState<SkaterCategory>(career.category);
  const [selectedClass, setSelectedClass] = useState<EvskVenueClass>(activeStadiumClass);

  const lang = career.lang;
  const norms = getEvskNormsForClass(selectedClass, selectedDist, selectedCat);
  const pb = career.personalBests[selectedDist];
  const classMeta = EVSK_VENUE_CLASS_META[selectedClass];
  const classStadiums = STADIUMS_CONFIG.filter((s) => getStadiumEvskClass(s) === selectedClass);
  const uniqueCities = Array.from(new Set(classStadiums.map((s) => t(lang, s.cityKey))));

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
              {t(lang, 'leaderboard.time')}: {t(lang, DISTANCES_CONFIG[selectedDist].nameKey)} —{' '}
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
          <div className="evsk-class-tabs" role="tablist" aria-label={t(lang, 'evsk.venueClassLabel')}>
            {EVSK_VENUE_CLASSES.map((cls) => {
              const meta = EVSK_VENUE_CLASS_META[cls];
              const isCurrent = cls === activeStadiumClass;
              return (
                <button
                  key={cls}
                  type="button"
                  role="tab"
                  aria-selected={selectedClass === cls}
                  className={`filter-pill evsk-class-pill${selectedClass === cls ? ' is-active' : ''}${isCurrent ? ' is-home' : ''}`}
                  data-testid={`evsk-class-${cls}`}
                  onClick={click(() => setSelectedClass(cls))}
                >
                  {t(lang, meta.shortKey)}
                  {isCurrent && <span className="evsk-class-dot" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
          <div className="evsk-class-summary" data-testid="evsk-class-summary">
            <b>{t(lang, classMeta.labelKey)}</b>
            <span>{t(lang, classMeta.descKey)}</span>
            <small>
              {t(lang, 'evsk.arenasInClass', { count: classStadiums.length })}:{' '}
              {uniqueCities.slice(0, 4).join(', ')}
              {uniqueCities.length > 4 ? '…' : ''}
            </small>
          </div>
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
                  {dist.replace('m', '')}{' '}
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
          <div className="table-scroll">
            <table className="glass-table evsk-table">
              <thead>
                <tr>
                  <th>{t(lang, 'evsk.rankCol')}</th>
                  <th>{t(lang, 'leaderboard.time')}</th>
                  <th>{t(lang, 'stadiums.electronicTiming')}</th>
                </tr>
              </thead>
              <tbody>
                {EVSK_NORMS_TIERS.map((tierId, idx) => {
                  const meta = EVSK_RANKS[tierId];
                  const normSec = norms[idx];
                  const pbMatchesClass =
                    selectedCat === career.category &&
                    pb != null &&
                    getStadiumEvskClass(getStadiumById(pb.stadiumId)) === selectedClass;
                  const metByPb = pbMatchesClass && pb.timeSec <= normSec;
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
          </div>
        )}
      </section>
    </ScreenFrame>
  );
}
