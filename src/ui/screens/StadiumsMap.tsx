import { Check, List, Lock, Map as MapIcon, Search, Sparkles, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { soundEngine } from '../../audio/SoundEngine';
import { compareEvskRanks, EVSK_RANKS, getStadiumEffectiveMaxRank } from '../../config/evsk';
import { MAP_STADIUMS } from '../../config/stadiums';
import { t } from '../../i18n';
import { useGameStore } from '../../store/gameStore';
import type { StadiumConfig, StadiumRegionId } from '../../types/domain';
import { ART, arenaMediaUrl } from '../art';
import { click } from '../click';
import { ArenaCard } from '../components/ArenaCard';
import { GeoVectorMap } from '../components/GeoVectorMap';
import { ScreenFrame } from '../components/ScreenFrame';

export interface StadiumsMapProps {
  onOpenEvents?: () => void;
  onBack?: () => void;
  showBack?: boolean;
  onOpenCareer?: () => void;
  onOpenEvsk?: () => void;
}

type RegionFilter = 'all' | StadiumRegionId;
type StatusFilter = 'all' | 'unlocked' | 'indoor' | 'events';
type ViewMode = 'map' | 'list';

const noop = () => {};

const REGION_TABS: ReadonlyArray<{ id: RegionFilter; labelKey: string }> = [
  { id: 'all', labelKey: 'stadiums.filterAll' },
  { id: 'nw', labelKey: 'stadiums.filterNw' },
  { id: 'center', labelKey: 'stadiums.filterCenter' },
  { id: 'ural_siberia', labelKey: 'stadiums.filterSiberia' },
  { id: 'fareast', labelKey: 'stadiums.filterFarEast' },
  { id: 'world', labelKey: 'stadiums.regionWorld' },
];

/** Screen 5 — Real Natural Earth vector atlas + streamlined searchable arena selector. */
export function StadiumsMap({
  onOpenEvents,
  onBack,
  showBack = true,
  onOpenCareer,
  onOpenEvsk,
}: StadiumsMapProps) {
  const career = useGameStore((s) => s.career);
  const selectStadium = useGameStore((s) => s.selectStadium);
  const unlockStadium = useGameStore((s) => s.unlockStadium);
  const byStadium = useGameStore((s) => s.eventsCatalog?.byStadium);

  const [regionFilter, setRegionFilter] = useState<RegionFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('map');
  const [focusedId, setFocusedId] = useState<string>(career.selectedStadiumId);
  const [focusRequest, setFocusRequest] = useState<{ id: string; seq: number } | null>(null);
  const [failedMedia, setFailedMedia] = useState<Record<string, boolean>>({});

  const lang = career.lang;
  const mapMode = regionFilter === 'world' ? 'world' : 'russia';
  const normalizedQuery = searchQuery.trim().toLowerCase();

  const matchesStatus = (stadium: StadiumConfig): boolean => {
    if (statusFilter === 'unlocked') return career.unlockedStadiumIds.includes(stadium.id);
    if (statusFilter === 'indoor') return stadium.indoor;
    if (statusFilter === 'events') {
      const ev = byStadium?.[stadium.id];
      return Boolean(ev && (ev.activeEventIds.length > 0 || ev.upcomingEventIds.length > 0));
    }
    return true;
  };

  const matchesQuery = (stadium: StadiumConfig): boolean => {
    if (!normalizedQuery) return true;
    const city = t(lang, stadium.cityKey).toLowerCase();
    const name = t(lang, stadium.nameKey).toLowerCase();
    const country = t(lang, stadium.countryKey).toLowerCase();
    return city.includes(normalizedQuery) || name.includes(normalizedQuery) || country.includes(normalizedQuery);
  };

  const mapArenas = useMemo(
    () =>
      MAP_STADIUMS.filter((s) => {
        if (regionFilter === 'world') return s.region === 'world' && matchesStatus(s);
        if (s.region === 'world') return false;
        const regOk = regionFilter === 'all' || (s.region ?? 'center') === regionFilter;
        return regOk && matchesStatus(s);
      }),
    [regionFilter, statusFilter, career.unlockedStadiumIds, byStadium]
  );

  const directoryArenas = useMemo(
    () =>
      MAP_STADIUMS.filter((s) => {
        const regOk =
          regionFilter === 'all' ||
          (regionFilter === 'world' ? s.region === 'world' : (s.region ?? 'center') === regionFilter);
        return regOk && matchesStatus(s) && matchesQuery(s);
      }),
    [regionFilter, statusFilter, normalizedQuery, career.unlockedStadiumIds, byStadium, lang]
  );

  const worldArenas = useMemo(() => MAP_STADIUMS.filter((s) => s.region === 'world'), []);

  const unlockedCount = career.unlockedStadiumIds.length;
  const totalCount = MAP_STADIUMS.length;
  const progressPct = Math.round((unlockedCount / Math.max(1, totalCount)) * 100);

  const previewStadium =
    MAP_STADIUMS.find((s) => s.id === focusedId) ??
    MAP_STADIUMS.find((s) => s.id === career.selectedStadiumId) ??
    MAP_STADIUMS[0];

  const mediaSrc = (stadium: StadiumConfig): string =>
    arenaMediaUrl(failedMedia[stadium.id] ? stadium.media.fallbackSvgPath : stadium.media.localPath);

  const onFailed = (id: string) =>
    setFailedMedia((prev) => (prev[id] ? prev : { ...prev, [id]: true }));

  /** Clicking a pin or row ONLY inspects the arena without overwriting the active race rink. */
  const focusArena = (stadium: StadiumConfig, flyCamera = false) => {
    setFocusedId(stadium.id);
    if (stadium.region === 'world' && regionFilter !== 'world') {
      setRegionFilter('world');
      return;
    }
    if (stadium.region !== 'world' && regionFilter === 'world') {
      setRegionFilter('all');
    }
    if (flyCamera) {
      setFocusRequest((prev) => ({ id: stadium.id, seq: (prev?.seq ?? 0) + 1 }));
    }
  };

  const hasActiveFilters = regionFilter !== 'all' || statusFilter !== 'all' || normalizedQuery.length > 0;

  return (
    <ScreenFrame
      testId="stadiums-screen"
      background={ART.backgrounds.russiaMap}
      backgroundPosition="center"
      title={t(lang, 'stadiums.mapTitle')}
      onBack={onBack ?? noop}
      showBack={showBack}
      onOpenCareer={onOpenCareer ?? noop}
      onOpenEvsk={onOpenEvsk ?? noop}
      bodyClassName={`map-body map-body--${viewMode}`}
      compactHud
      header={
        <div className="map-toolbar">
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

          <div className="map-toolbar__meta">
            <div className="map-progress" data-testid="map-tour-progress">
              <span className="tabular-nums">
                {t(lang, 'stadiums.tourProgress', { unlocked: unlockedCount, total: totalCount })}
              </span>
              <span className="map-progress__track" aria-hidden="true">
                <i style={{ width: `${progressPct}%` }} />
              </span>
            </div>

            <div className="map-view-toggle" role="group">
              <button
                type="button"
                data-testid="map-view-map"
                className={`map-view-btn${viewMode === 'map' ? ' is-active' : ''}`}
                aria-pressed={viewMode === 'map'}
                onClick={click(() => setViewMode('map'))}
              >
                <MapIcon size={14} />
                {t(lang, 'stadiums.viewMap')}
              </button>
              <button
                type="button"
                data-testid="map-view-list"
                className={`map-view-btn${viewMode === 'list' ? ' is-active' : ''}`}
                aria-pressed={viewMode === 'list'}
                onClick={click(() => setViewMode('list'))}
              >
                <List size={14} />
                {t(lang, 'stadiums.viewList')}
              </button>
            </div>
          </div>
        </div>
      }
    >
      {/* Left column: Real Natural Earth SVG vector map */}
      <div className="map-stage">
        <div className="map-status-chips">
          {(
            [
              ['all', 'stadiums.filterAll'],
              ['unlocked', 'stadiums.filterUnlocked'],
              ['indoor', 'stadiums.filterIndoor'],
              ['events', 'stadiums.filterEvents'],
            ] as const
          ).map(([id, key]) => (
            <button
              key={id}
              type="button"
              data-testid={`map-status-${id}`}
              className={`map-status-chip${statusFilter === id ? ' is-active' : ''}`}
              aria-pressed={statusFilter === id}
              onClick={click(() => setStatusFilter(id))}
            >
              {t(lang, key)}
            </button>
          ))}
        </div>

        <GeoVectorMap
          mode={mapMode}
          regionFilter={regionFilter}
          arenas={mapArenas}
          allArenas={MAP_STADIUMS}
          career={career}
          focusedId={previewStadium.id}
          lang={lang}
          byStadium={byStadium}
          onFocusArena={(s) => focusArena(s, false)}
          focusRequest={focusRequest}
        />

        {mapMode === 'russia' && (
          <div className="world-plaque">
            <span className="world-plaque__title">{t(lang, 'stadiums.worldArenas')}</span>
            {worldArenas.map((stadium) => (
              <button
                key={stadium.id}
                type="button"
                className={`chip world-chip--mini${previewStadium.id === stadium.id ? ' is-focused' : ''}`}
                onClick={click(() => focusArena(stadium, true))}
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
      </div>

      {/* Right column on Desktop (and split below/list on Mobile): Compact Inspector + Searchable Directory */}
      <aside className="panel arena-side-rail">
        <ArenaCard
          stadium={previewStadium}
          src={mediaSrc(previewStadium)}
          onFailed={onFailed}
          onFocusStadium={(s) => focusArena(s, true)}
          onOpenEvents={onOpenEvents}
        />

        <div className="arena-dir-wrap" data-testid="stadiums-list-view">
          <div className="arena-dir-search">
            <Search size={14} className="arena-dir-search__icon" aria-hidden="true" />
            <input
              type="search"
              data-testid="map-search-input"
              className="arena-dir-search__input"
              value={searchQuery}
              placeholder={t(lang, 'stadiums.searchPlaceholder')}
              aria-label={t(lang, 'stadiums.searchPlaceholder')}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <button
                type="button"
                className="arena-dir-search__clear"
                aria-label={t(lang, 'stadiums.resetFilters')}
                onClick={() => setSearchQuery('')}
              >
                <X size={13} />
              </button>
            )}
            <span className="arena-dir-search__count tabular-nums">{directoryArenas.length}</span>
          </div>

          <div className="arena-directory">
            {directoryArenas.length === 0 ? (
              <div className="arena-dir-empty">
                <span>{t(lang, 'stadiums.emptySearch')}</span>
                {hasActiveFilters && (
                  <button
                    type="button"
                    className="gbtn gbtn--glass gbtn--sm"
                    onClick={click(() => {
                      setRegionFilter('all');
                      setStatusFilter('all');
                      setSearchQuery('');
                    })}
                  >
                    {t(lang, 'stadiums.resetFilters')}
                  </button>
                )}
              </div>
            ) : (
              directoryArenas.map((stadium) => {
                const unlocked = career.unlockedStadiumIds.includes(stadium.id);
                const selected = career.selectedStadiumId === stadium.id;
                const focused = previewStadium.id === stadium.id;
                const canUnlock =
                  !unlocked &&
                  compareEvskRanks(career.currentRank, stadium.requiredRank) >= 0 &&
                  career.coins >= stadium.unlockCostCoins;
                const maxRank = getStadiumEffectiveMaxRank(stadium);

                return (
                  <article
                    key={stadium.id}
                    data-testid={`stadium-card-${stadium.id}`}
                    className={`dir-row${focused ? ' is-focused' : ''}${selected ? ' is-selected' : ''}${
                      unlocked ? '' : ' is-locked'
                    }${canUnlock ? ' is-ready' : ''}`}
                  >
                    <button
                      type="button"
                      className="dir-row__main"
                      aria-pressed={focused}
                      onClick={click(() => focusArena(stadium, true))}
                    >
                      <span className="dir-row__thumb">
                        <img
                          src={mediaSrc(stadium)}
                          alt={t(lang, stadium.nameKey)}
                          width={640}
                          height={360}
                          decoding="async"
                          draggable={false}
                          onError={() => onFailed(stadium.id)}
                        />
                        <span className="dir-row__lap tabular-nums">
                          {stadium.lapLengthM}{t(lang, 'common.metersShort')}
                        </span>
                      </span>
                      <span className="dir-row__info">
                        <b className="dir-row__title">
                          {t(lang, stadium.cityKey)} · {t(lang, stadium.nameKey)}
                        </b>
                        <span className="dir-row__meta tabular-nums">
                          <span>
                            {t(lang, 'stadiums.windShort')}: {stadium.baseWindMs.toFixed(1)}{' '}
                            {t(lang, 'common.metersShort')}/{t(lang, 'common.secondsShort')}
                          </span>
                          <span>{stadium.altitudeM}{t(lang, 'common.metersShort')}</span>
                          <span>{t(lang, EVSK_RANKS[maxRank].shortKey)}</span>
                        </span>
                        <span className="dir-row__credit">{stadium.media.license}</span>
                      </span>
                    </button>

                    <div className="dir-row__action">
                      {unlocked ? (
                        <button
                          type="button"
                          data-testid={`select-arena-${stadium.id}`}
                          className={`dir-row__btn${selected ? ' is-selected' : ''}`}
                          aria-label={
                            selected
                              ? t(lang, 'stadiums.selectedForRace')
                              : t(lang, 'stadiums.selectRink')
                          }
                          title={
                            selected
                              ? t(lang, 'stadiums.selectedForRace')
                              : t(lang, 'stadiums.selectRink')
                          }
                          onClick={() => {
                            soundEngine.unlock();
                            soundEngine.playUiConfirm();
                            setFocusedId(stadium.id);
                            selectStadium(stadium.id);
                          }}
                        >
                          {selected ? <Check size={14} strokeWidth={3} /> : t(lang, 'stadiums.select')}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className={`dir-row__btn is-lock${canUnlock ? ' is-ready' : ''}`}
                          onClick={click(() => {
                            setFocusedId(stadium.id);
                            const res = unlockStadium(stadium.id);
                            if (res.ok) soundEngine.playUiConfirm();
                          })}
                        >
                          {canUnlock ? <Sparkles size={12} /> : <Lock size={12} />}
                          <span className="tabular-nums">{stadium.unlockCostCoins}</span>
                        </button>
                      )}
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </div>
      </aside>
    </ScreenFrame>
  );
}
