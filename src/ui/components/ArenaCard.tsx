import { Lock, Play, Sparkles, Trophy } from 'lucide-react';
import { soundEngine } from '../../audio/SoundEngine';
import { EVENTS_CATALOG } from '../../config/eventsCatalog';
import {
  compareEvskRanks,
  EVSK_RANKS,
  EVSK_VENUE_CLASS_META,
  getEvskNormsForStadium,
  getStadiumEffectiveMaxRank,
  getStadiumEvskClass,
} from '../../config/evsk';
import { MAP_STADIUMS } from '../../config/stadiums';
import { formatRaceTime } from '../format';
import { t } from '../../i18n';
import { useGameStore } from '../../store/gameStore';
import type { StadiumConfig } from '../../types/domain';
import { ART } from '../art';
import { click } from '../click';
import { ArtIcon } from '../components/ArtIcon';

interface Props {
  stadium: StadiumConfig;
  src: string;
  onFailed: (id: string) => void;
  onSelectForRace: () => void;
  onQuickStartRace?: () => void;
  onFocusStadium?: (stadium: StadiumConfig) => void;
  onOpenEvents?: () => void;
}
function iceLabelKey(stadium: StadiumConfig): string {
  return `workshop.bend${stadium.iceHardness[0].toUpperCase()}${stadium.iceHardness.slice(1)}`;
}

export function ArenaCard({
  stadium,
  src,
  onFailed,
  onSelectForRace,
  onQuickStartRace,
  onFocusStadium,
  onOpenEvents,
}: Props) {
  const career = useGameStore((s) => s.career);
  const selectStadium = useGameStore((s) => s.selectStadium);
  const unlockStadium = useGameStore((s) => s.unlockStadium);
  const eventsCatalog = useGameStore((s) => s.eventsCatalog);
  const lang = career.lang;
  const unlocked = career.unlockedStadiumIds.includes(stadium.id);
  const selected = career.selectedStadiumId === stadium.id;
  const canUnlockNow =
    !unlocked &&
    compareEvskRanks(career.currentRank, stadium.requiredRank) >= 0 &&
    career.coins >= stadium.unlockCostCoins;
  const cityLabel = t(lang, stadium.cityKey);
  const sameCityArenas = MAP_STADIUMS.filter((s) => t(lang, s.cityKey) === cityLabel);
  const maxRank = getStadiumEffectiveMaxRank(stadium);
  const venueClass = getStadiumEvskClass(stadium);
  const venueClassMeta = EVSK_VENUE_CLASS_META[venueClass];
  const norms500 = getEvskNormsForStadium(stadium, '500m', career.category);
  const kms500 = norms500 ? formatRaceTime(norms500[6]) : '—';
  const ms500 = norms500 ? formatRaceTime(norms500[7]) : '—';
  const liveEvent = eventsCatalog?.active.find((e) => e.stadiumId === stadium.id);
  const upcomingEvent = eventsCatalog?.upcoming.find((e) => e.stadiumId === stadium.id);
  const homeTemplate = EVENTS_CATALOG.find((e) => e.stadiumId === stadium.id);
  const eventLabelKey = liveEvent?.nameKey ?? upcomingEvent?.nameKey ?? homeTemplate?.nameKey;
  return (
    <aside className="panel arena-card" data-testid="arena-preview-card">
      <div className="arena-card__photo">
        <img
          key={stadium.id}
          src={src}
          alt={t(lang, stadium.nameKey)}
          width={640}
          height={360}
          decoding="async"
          draggable={false}
          onError={() => onFailed(stadium.id)}
        />
        <span className="chip chip--rank">{t(lang, EVSK_RANKS[maxRank].shortKey)}</span>
        {canUnlockNow && (
          <span className="arena-card__ready-badge">
            <Sparkles size={11} />
            {t(lang, 'stadiums.canUnlockNow')}
          </span>
        )}
      </div>
      <div className="arena-card__title">
        {cityLabel} • {t(lang, stadium.nameKey)}
      </div>
      {sameCityArenas.length > 1 && onFocusStadium && (
        <div className="arena-cluster" role="group" aria-label={t(lang, 'stadiums.moscowCluster')}>
          {sameCityArenas.map((rink) => (
            <button
              key={rink.id}
              type="button"
              className={`arena-cluster__pill${rink.id === stadium.id ? ' is-active' : ''}`}
              aria-pressed={rink.id === stadium.id}
              onClick={click(() => onFocusStadium(rink))}
            >
              <span>{t(lang, rink.nameKey).replace(/^(Каток |ЛД |Овал на )/, '')}</span>
              <small className="tabular-nums">{rink.lapLengthM}м</small>
            </button>
          ))}
        </div>
      )}
      <div className="arena-card__stars" aria-label={`${stadium.iceQualityStars}/5`}>
        {Array.from({ length: stadium.iceQualityStars }, (_, idx) => (
          <svg key={idx} viewBox="0 0 24 24" className="star" aria-hidden="true">
            <path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4 6.1 20.5l1.2-6.5L2.5 9.4l6.6-.9z" />
          </svg>
        ))}
      </div>

      <div className="arena-card__stats">
        <span className="stat-tile">
          <ArtIcon src={ART.icon('snowflake')} alt="" className="stat-tile__art" />
          <b className="tabular-nums">{stadium.iceTempC}°C</b>
        </span>
        <span className="stat-tile">
          <ArtIcon src={ART.icon('wind')} alt="" className="stat-tile__art" />
          <b className="tabular-nums">
            {stadium.baseWindMs.toFixed(1)} {t(lang, 'common.metersShort')}/
            {t(lang, 'common.secondsShort')}
          </b>
        </span>
        <span className="stat-tile stat-tile--oval">
          <span className="oval-glyph" aria-hidden="true" />
          <b className="tabular-nums">
            {stadium.lapLengthM}{' '}
            {t(lang, 'common.metersShort')}
          </b>
        </span>
        <span className="stat-tile stat-tile--rank">
          <ArtIcon src={ART.evskShield(maxRank)} alt="" className="stat-tile__art stat-tile__art--lg" />
          <b>{t(lang, EVSK_RANKS[maxRank].shortKey)}</b>
        </span>
      </div>

      <dl className="arena-facts">
        <div>
          <dt>{t(lang, 'stadiums.altitudeShort')}</dt>
          <dd className="tabular-nums">
            {stadium.altitudeM} {t(lang, 'common.metersShort')}
          </dd>
        </div>
        <div>
          <dt>{t(lang, 'stadiums.roofShort')}</dt>
          <dd>{t(lang, stadium.indoor ? 'stadiums.indoorShort' : 'stadiums.outdoorShort')}</dd>
        </div>
        <div>
          <dt>{t(lang, 'stadiums.iceShort')}</dt>
          <dd>{t(lang, iceLabelKey(stadium))}</dd>
        </div>
        <div>
          <dt>{t(lang, 'stadiums.timingShort')}</dt>
          <dd className={stadium.hasElectronicTiming ? 'is-ok' : 'is-warn'}>
            {t(
              lang,
              stadium.hasElectronicTiming
                ? 'stadiums.electronicTimingShort'
                : 'stadiums.manualTimingShort'
            )}
          </dd>
        </div>
      </dl>

      <div className="arena-card__license arena-card__evsk" data-testid="arena-evsk-class">
        <b>{t(lang, venueClassMeta.labelKey)}</b> ·{' '}
        {t(lang, 'evsk.normPreview500', {
          cat: t(lang, career.category === 'men' ? 'common.men' : 'common.women'),
          kms: kms500,
          ms: ms500,
        })}
      </div>

      <div className="arena-card__license">
        {t(lang, 'stadiums.licenseCredit', {
          author: stadium.media.author,
          license: stadium.media.license,
        })}
      </div>

      {eventLabelKey && (
        <div className="arena-event-strip" data-testid="arena-event-strip">
          <div className="arena-event-strip__info">
            <small>
              {t(lang, liveEvent ? 'events.badgeLiveHere' : upcomingEvent ? 'events.badgeSoonHere' : 'events.homeCup')}
            </small>
            <b>{t(lang, eventLabelKey)}</b>
          </div>
          {onOpenEvents && (
            <button
              type="button"
              className="gbtn gbtn--gold gbtn--sm"
              onClick={click(onOpenEvents)}
            >
              <Trophy size={13} />
              {t(lang, 'nav.events')}
            </button>
          )}
        </div>
      )}

      {unlocked ? (
        <div className="arena-card__cta-row">
          <button
            type="button"
            className={`gbtn gbtn--md arena-card__cta${selected ? ' gbtn--glass' : ' gbtn--teal'}`}
            data-testid="select-arena-current"
            onClick={() => {
              soundEngine.unlock();
              soundEngine.playUiConfirm();
              selectStadium(stadium.id);
              onSelectForRace();
            }}
          >
            <ArtIcon src={ART.icon('workshop')} alt="" className="gbtn__art" />
            <span>{selected ? t(lang, 'stadiums.selected') : t(lang, 'stadiums.select')}</span>
          </button>
          {onQuickStartRace && (
            <button
              type="button"
              className="gbtn gbtn--green gbtn--md arena-card__cta arena-card__cta--race"
              data-testid="quick-start-arena"
              onClick={() => {
                soundEngine.unlock();
                soundEngine.playUiConfirm();
                selectStadium(stadium.id);
                onQuickStartRace();
              }}
            >
              <Play size={16} fill="currentColor" />
              <span>{t(lang, 'stadiums.raceNow')}</span>
            </button>
          )}
        </div>
      ) : (
        <button
          type="button"
          className={`gbtn gbtn--gold gbtn--lg arena-card__cta arena-card__cta--locked${
            canUnlockNow ? ' is-ready' : ''
          }`}
          data-testid="unlock-arena-current"
          onClick={click(() => {
            const res = unlockStadium(stadium.id);
            if (res.ok) soundEngine.playUiConfirm();
          })}
        >
          <span className="arena-card__cta-main">
            <Lock strokeWidth={3} />
            {t(lang, 'stadiums.unlock', { coins: stadium.unlockCostCoins })}
          </span>
          <small>
            {t(lang, 'stadiums.requiredRank', {
              rank: t(lang, EVSK_RANKS[stadium.requiredRank].shortKey),
            })}
          </small>
        </button>
      )}
    </aside>
  );
}
