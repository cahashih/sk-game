import { useMemo, useState } from 'react';
import { soundEngine } from '../../audio/SoundEngine';
import { MAP_STADIUMS } from '../../config/stadiums';
import { t } from '../../i18n';
import { useGameStore } from '../../store/gameStore';
import type { StadiumConfig, StadiumRegionId } from '../../types/domain';
import { ART, arenaMediaUrl } from '../art';
import { click } from '../click';
import { ArenaCard } from '../components/ArenaCard';
import { ArenaRibbon } from '../components/ArenaRibbon';
import { ScreenFrame } from '../components/ScreenFrame';

export interface StadiumsMapProps {
  onSelectForRace: () => void;
  onOpenEvents?: () => void;
  onBack?: () => void;
  onOpenCareer?: () => void;
  onOpenEvsk?: () => void;
}

type RegionFilter = 'all' | StadiumRegionId;

const noop = () => {};

const REGION_TABS: ReadonlyArray<{ id: RegionFilter; labelKey: string }> = [
  { id: 'all', labelKey: 'stadiums.filterAll' },
  { id: 'nw', labelKey: 'stadiums.filterNw' },
  { id: 'center', labelKey: 'stadiums.filterCenter' },
  { id: 'ural_siberia', labelKey: 'stadiums.filterSiberia' },
  { id: 'fareast', labelKey: 'stadiums.filterFarEast' },
  { id: 'world', labelKey: 'stadiums.regionWorld' },
];

/** Pin spacing in percent of the map art (1376x768): wide enough for distinct clickable pins. */
const PIN_MIN_GAP_X_PCT = 2.65;
const PIN_MIN_GAP_Y_PCT = 3.9;

/**
 * Pushes overlapping pins apart along X so crowded clusters (Moscow, the Golden
 * Ring) stay individually clickable. Returns the display coordinates per stadium id.
 */
export function declutterPinPositions(
  pins: ReadonlyArray<{ id: string; x: number; y: number }>
): Record<string, { x: number; y: number }> {
  const pts = pins.map((p) => ({ ...p }));
  for (let iter = 0; iter < 22; iter += 1) {
    for (let i = 0; i < pts.length; i += 1) {
      for (let j = i + 1; j < pts.length; j += 1) {
        const a = pts[i];
        const b = pts[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        if (Math.abs(dy) >= PIN_MIN_GAP_Y_PCT || Math.abs(dx) >= PIN_MIN_GAP_X_PCT) continue;
        const dirX = dx === 0 ? (a.id < b.id ? -1 : 1) : Math.sign(dx);
        const pushX = (PIN_MIN_GAP_X_PCT - Math.abs(dx)) / 2;
        a.x -= pushX * dirX;
        b.x += pushX * dirX;
        if (Math.abs(dy) < 0.65) {
          const dirY = dy === 0 ? (a.id < b.id ? -1 : 1) : Math.sign(dy);
          const pushY = (1.4 - Math.abs(dy)) / 2;
          a.y -= pushY * dirY;
          b.y += pushY * dirY;
        }
      }
    }
  }
  const out: Record<string, { x: number; y: number }> = {};
  for (const p of pts) {
    out[p.id] = { x: Math.max(0.8, Math.min(99.2, p.x)), y: Math.max(3, Math.min(99, p.y)) };
  }
  return out;
}

/** Screen 5 — interactive map of all 34 rinks with the glossy arena card (VISUAL_SPEC §4). */
export function StadiumsMap({ onSelectForRace, onOpenEvents, onBack, onOpenCareer, onOpenEvsk }: StadiumsMapProps) {
  const career = useGameStore((s) => s.career);
  const selectStadium = useGameStore((s) => s.selectStadium);
  const byStadium = useGameStore((s) => s.eventsCatalog?.byStadium);

  const [regionFilter, setRegionFilter] = useState<RegionFilter>('all');
  const [focusedId, setFocusedId] = useState<string>(career.selectedStadiumId);
  const [failedMedia, setFailedMedia] = useState<Record<string, boolean>>({});

  const lang = career.lang;

  const rfArenas = useMemo(() => MAP_STADIUMS.filter((s) => s.region !== 'world'), []);
  const worldArenas = useMemo(() => MAP_STADIUMS.filter((s) => s.region === 'world'), []);
  // World arenas lie outside the map sheet: they get the plaque instead of map pins.
  const pinnedArenas =
    regionFilter === 'all'
      ? rfArenas
      : regionFilter === 'world'
        ? []
        : rfArenas.filter((s) => (s.region ?? 'center') === regionFilter);

  const pinPositions = useMemo(
    () => declutterPinPositions(pinnedArenas.map((s) => ({ id: s.id, ...s.mapCoords }))),
    [pinnedArenas]
  );

  const previewStadium =
    MAP_STADIUMS.find((s) => s.id === focusedId) ??
    MAP_STADIUMS.find((s) => s.id === career.selectedStadiumId) ??
    MAP_STADIUMS[0];

  const mediaSrc = (stadium: StadiumConfig): string =>
    arenaMediaUrl(failedMedia[stadium.id] ? stadium.media.fallbackSvgPath : stadium.media.localPath);

  const onFailed = (id: string) =>
    setFailedMedia((prev) => (prev[id] ? prev : { ...prev, [id]: true }));

  const focusArena = (stadium: StadiumConfig) => {
    setFocusedId(stadium.id);
    if (career.unlockedStadiumIds.includes(stadium.id)) {
      selectStadium(stadium.id);
    }
  };

  return (
    <ScreenFrame
      testId="stadiums-screen"
      background={ART.backgrounds.russiaMap}
      backgroundPosition="center"
      title={t(lang, 'stadiums.mapTitle')}
      onBack={onBack ?? noop}
      onOpenCareer={onOpenCareer ?? noop}
      onOpenEvsk={onOpenEvsk ?? noop}
      bodyClassName={regionFilter === 'fareast' ? 'map-body map-body--fareast' : 'map-body'}
      compactHud
      header={
        <div className="filter-pills" role="tablist" aria-label={t(lang, 'stadiums.regionLabel')}>
          {REGION_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={regionFilter === tab.id}
              data-testid={`region-filter-${tab.id}`}
              className={`filter-pill${regionFilter === tab.id ? ' is-active' : ''}`}
              onClick={click(() => setRegionFilter(tab.id))}
            >
              {t(lang, tab.labelKey)}
            </button>
          ))}
        </div>
      }
    >
      {/* Map scene keeps the art's proportions so pin coordinates always match the drawing. */}
      <div className="map-scene">
        <img
          className="map-scene__img"
          src={ART.backgrounds.russiaMap}
          alt={t(lang, 'stadiums.mapTitle')}
          draggable={false}
        />
        {regionFilter !== 'world' &&
          pinnedArenas.map((stadium) => {
            const pos = pinPositions[stadium.id];
            const unlocked = career.unlockedStadiumIds.includes(stadium.id);
            const selected = career.selectedStadiumId === stadium.id;
            const focused = previewStadium.id === stadium.id;
            const evBadge = byStadium?.[stadium.id];
            const hasActiveEv = Boolean(evBadge && evBadge.activeEventIds.length > 0);
            const hasUpcomingEv = Boolean(evBadge && evBadge.upcomingEventIds.length > 0);
            return (
              <button
                key={stadium.id}
                type="button"
                className={`pin${selected ? ' pin--selected' : ''}${focused ? ' is-focused' : ''}${
                  unlocked ? '' : ' pin--locked'
                }`}
                data-testid={`map-pin-${stadium.id}`}
                style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
                aria-label={`${t(lang, stadium.cityKey)} — ${t(lang, stadium.nameKey)}`}
                aria-pressed={focused}
                onClick={() => {
                  soundEngine.unlock();
                  soundEngine.playUiClick();
                  focusArena(stadium);
                }}
              >
                <svg className="pin__shape" viewBox="0 0 24 32" aria-hidden="true">
                  <path
                    d="M12 1C5.9 1 1 5.9 1 12c0 4.6 2.6 7.6 5.2 10.9L12 31l5.8-8.1C20.4 19.6 23 16.6 23 12 23 5.9 18.1 1 12 1z"
                    className="pin__body"
                  />
                  <circle cx="12" cy="12" r="4.6" className="pin__dot" />
                </svg>
                {hasActiveEv ? (
                  <span className="pin__event-dot" data-testid={`pin-event-active-${stadium.id}`} aria-hidden="true" />
                ) : hasUpcomingEv ? (
                  <span className="pin__event-dot pin__event-dot--upcoming" aria-hidden="true" />
                ) : null}
                <span className="pin__label">{t(lang, stadium.cityKey)}</span>
              </button>
            );
          })}

        {regionFilter === 'world' && (
          <div className="world-plaque world-plaque--center">
            <div className="world-plaque__title">{t(lang, 'stadiums.worldArenas')}</div>
            <div className="world-plaque__list">
              {worldArenas.map((stadium) => (
                <button
                  key={stadium.id}
                  type="button"
                  className={`world-chip${previewStadium.id === stadium.id ? ' is-focused' : ''}`}
                  data-testid={`map-pin-${stadium.id}`}
                  onClick={click(() => focusArena(stadium))}
                >
                  <img
                    src={mediaSrc(stadium)}
                    alt=""
                    width={640}
                    height={360}
                    decoding="async"
                    draggable={false}
                    onError={() => onFailed(stadium.id)}
                  />
                  <span>
                    <b>{t(lang, stadium.cityKey)}</b>
                    <small className="tabular-nums">
                      {stadium.altitudeM} {t(lang, 'common.metersShort')}
                    </small>
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {regionFilter !== 'world' && (
        <div className="world-plaque">
          <span className="world-plaque__title">{t(lang, 'stadiums.worldArenas')}</span>
          {worldArenas.map((stadium) => (
            <button
              key={stadium.id}
              type="button"
              className={`chip world-chip--mini${previewStadium.id === stadium.id ? ' is-focused' : ''}`}
              onClick={click(() => focusArena(stadium))}
            >
              <img
                src={mediaSrc(stadium)}
                alt=""
                width={640}
                height={360}
                decoding="async"
                draggable={false}
                onError={() => onFailed(stadium.id)}
              />
              {t(lang, stadium.cityKey)}
            </button>
          ))}
        </div>
      )}

      {/* Glossy card of the focused arena */}
      <ArenaCard
        stadium={previewStadium}
        src={mediaSrc(previewStadium)}
        onFailed={onFailed}
        onSelectForRace={onSelectForRace}
        onOpenEvents={onOpenEvents}
      />

      <ArenaRibbon focusedId={previewStadium.id} {...{ focusArena, mediaSrc, onFailed }} />
    </ScreenFrame>
  );
}
