import {
  Crosshair,
  List,
  Lock,
  Map as MapIcon,
  Minus,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { soundEngine } from '../../audio/SoundEngine';
import { compareEvskRanks, EVSK_RANKS, getStadiumEffectiveMaxRank } from '../../config/evsk';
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
  onQuickStartRace?: () => void;
  onOpenEvents?: () => void;
  onBack?: () => void;
  showBack?: boolean;
  onOpenCareer?: () => void;
  onOpenEvsk?: () => void;
}

type RegionFilter = 'all' | StadiumRegionId;
type StatusFilter = 'all' | 'unlocked' | 'indoor' | 'events';
type ViewMode = 'map' | 'list';

interface MapCamera {
  zoom: number;
  cx: number;
  cy: number;
}

const noop = () => {};

const REGION_TABS: ReadonlyArray<{ id: RegionFilter; labelKey: string }> = [
  { id: 'all', labelKey: 'stadiums.filterAll' },
  { id: 'nw', labelKey: 'stadiums.filterNw' },
  { id: 'center', labelKey: 'stadiums.filterCenter' },
  { id: 'ural_siberia', labelKey: 'stadiums.filterSiberia' },
  { id: 'fareast', labelKey: 'stadiums.filterFarEast' },
  { id: 'world', labelKey: 'stadiums.regionWorld' },
];

const REGION_CAMERAS: Record<RegionFilter, MapCamera> = {
  all: { zoom: 1, cx: 50, cy: 50 },
  nw: { zoom: 1.95, cx: 21, cy: 38 },
  center: { zoom: 2.5, cx: 21.5, cy: 54 },
  ural_siberia: { zoom: 1.55, cx: 50, cy: 65 },
  fareast: { zoom: 1.85, cx: 80, cy: 60 },
  world: { zoom: 1, cx: 50, cy: 50 },
};

function clampCamera(cam: MapCamera): MapCamera {
  const zoom = Math.max(1, Math.min(3, Math.round(cam.zoom * 100) / 100));
  const half = 50 / zoom;
  const cx = Math.max(half, Math.min(100 - half, cam.cx));
  const cy = Math.max(half, Math.min(100 - half, cam.cy));
  return { zoom, cx, cy };
}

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

/** Screen 5 — playable zoom/pan map of all 34 rinks + mobile card list & docked arena preview. */
export function StadiumsMap({
  onSelectForRace,
  onQuickStartRace,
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
  const [viewMode, setViewMode] = useState<ViewMode>('map');
  const [focusedId, setFocusedId] = useState<string>(career.selectedStadiumId);
  const [failedMedia, setFailedMedia] = useState<Record<string, boolean>>({});
  const [camera, setCamera] = useState<MapCamera>(REGION_CAMERAS.all);
  const [dragging, setDragging] = useState(false);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startCx: number;
    startCy: number;
    captured: boolean;
  } | null>(null);

  const lang = career.lang;

  const rfArenas = useMemo(() => MAP_STADIUMS.filter((s) => s.region !== 'world'), []);
  const worldArenas = useMemo(() => MAP_STADIUMS.filter((s) => s.region === 'world'), []);

  const matchesStatus = (stadium: StadiumConfig): boolean => {
    if (statusFilter === 'unlocked') return career.unlockedStadiumIds.includes(stadium.id);
    if (statusFilter === 'indoor') return stadium.indoor;
    if (statusFilter === 'events') {
      const ev = byStadium?.[stadium.id];
      return Boolean(ev && (ev.activeEventIds.length > 0 || ev.upcomingEventIds.length > 0));
    }
    return true;
  };

  const filteredListArenas = useMemo(
    () =>
      MAP_STADIUMS.filter((s) => {
        const regOk =
          regionFilter === 'all' ||
          (regionFilter === 'world' ? s.region === 'world' : (s.region ?? 'center') === regionFilter);
        return regOk && matchesStatus(s);
      }),
    [regionFilter, statusFilter, career.unlockedStadiumIds, byStadium]
  );

  // World arenas lie outside the map sheet: they get the plaque instead of map pins.
  const pinnedArenas = useMemo(
    () =>
      (regionFilter === 'all'
        ? rfArenas
        : regionFilter === 'world'
          ? []
          : rfArenas.filter((s) => (s.region ?? 'center') === regionFilter)
      ).filter(matchesStatus),
    [regionFilter, statusFilter, rfArenas, career.unlockedStadiumIds, byStadium]
  );

  const ribbonFilterIds = useMemo(() => {
    if (regionFilter === 'all' && statusFilter === 'all') return null;
    return new Set(filteredListArenas.map((s) => s.id));
  }, [regionFilter, statusFilter, filteredListArenas]);

  const pinPositions = useMemo(
    () => declutterPinPositions(pinnedArenas.map((s) => ({ id: s.id, ...s.mapCoords }))),
    [pinnedArenas]
  );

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

  const panToStadium = (stadium: StadiumConfig, targetZoom?: number) => {
    if (stadium.region === 'world') return;
    const pos = pinPositions[stadium.id] ?? stadium.mapCoords;
    setCamera((prev) => clampCamera({ zoom: targetZoom ?? prev.zoom, cx: pos.x, cy: pos.y }));
  };

  const focusArena = (stadium: StadiumConfig, autoPan = true) => {
    setFocusedId(stadium.id);
    if (career.unlockedStadiumIds.includes(stadium.id)) {
      selectStadium(stadium.id);
    }
    if (autoPan && stadium.region !== 'world') {
      if (camera.zoom > 1.15) {
        panToStadium(stadium);
      }
    }
  };

  const handleRegionChange = (nextRegion: RegionFilter) => {
    setRegionFilter(nextRegion);
    setCamera(clampCamera(REGION_CAMERAS[nextRegion]));
  };

  const zoomBy = (delta: number) => {
    setCamera((prev) => clampCamera({ ...prev, zoom: prev.zoom + delta }));
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (regionFilter === 'world') return;
    const delta = e.deltaY < 0 ? 0.25 : -0.25;
    setCamera((prev) => clampCamera({ ...prev, zoom: prev.zoom + delta }));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (regionFilter === 'world' || camera.zoom <= 1) return;
    if ((e.target as HTMLElement).closest('button')) return;
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startCx: camera.cx,
      startCy: camera.cy,
      captured: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const vp = viewportRef.current;
    if (!drag || !vp || e.pointerId !== drag.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.captured && Math.hypot(dx, dy) > 5) {
      drag.captured = true;
      setDragging(true);
      vp.setPointerCapture(e.pointerId);
    }
    if (!drag.captured) return;
    const rect = vp.getBoundingClientRect();
    const dPctX = (dx / Math.max(1, rect.width)) * (100 / camera.zoom);
    const dPctY = (dy / Math.max(1, rect.height)) * (100 / camera.zoom);
    setCamera((prev) =>
      clampCamera({ ...prev, cx: drag.startCx - dPctX, cy: drag.startCy - dPctY })
    );
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (drag.captured && viewportRef.current?.hasPointerCapture(e.pointerId)) {
      viewportRef.current.releasePointerCapture(e.pointerId);
    }
    dragRef.current = null;
    setDragging(false);
  };

  // Dashed tour polyline connecting unlocked RF arenas
  const unlockedRoutePoints = useMemo(() => {
    const pts: string[] = [];
    for (const s of pinnedArenas) {
      if (!career.unlockedStadiumIds.includes(s.id)) continue;
      const p = pinPositions[s.id];
      if (p) pts.push(`${p.x.toFixed(1)},${p.y.toFixed(1)}`);
    }
    return pts.join(' ');
  }, [pinnedArenas, pinPositions, career.unlockedStadiumIds]);

  const pinScale = 1 / Math.pow(camera.zoom, 0.72);
  const showAllLabels = camera.zoom >= 1.45 || regionFilter !== 'all';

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
      bodyClassName={`map-body map-body--${viewMode}${
        regionFilter === 'fareast' ? ' map-body--fareast' : ''
      }`}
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
                onClick={click(() => handleRegionChange(tab.id))}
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
      {viewMode === 'map' ? (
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

          <div
            ref={viewportRef}
            className={`map-viewport${camera.zoom > 1 ? ' is-draggable' : ''}${
              dragging ? ' is-dragging' : ''
            }`}
            onWheel={handleWheel}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          >
            <div
              className="map-scene"
              style={{
                transform: `translate(${50 - camera.cx * camera.zoom}%, ${
                  50 - camera.cy * camera.zoom
                }%) scale(${camera.zoom})`,
              }}
            >
              <img
                className="map-scene__img"
                src={ART.backgrounds.russiaMap}
                alt={t(lang, 'stadiums.mapTitle')}
                draggable={false}
              />

              {regionFilter !== 'world' && unlockedRoutePoints.length > 0 && (
                <svg
                  className="map-routes"
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <polyline points={unlockedRoutePoints} className="map-routes__line" />
                </svg>
              )}

              {regionFilter !== 'world' &&
                pinnedArenas.map((stadium) => {
                  const pos = pinPositions[stadium.id];
                  const unlocked = career.unlockedStadiumIds.includes(stadium.id);
                  const selected = career.selectedStadiumId === stadium.id;
                  const focused = previewStadium.id === stadium.id;
                  const canUnlock =
                    !unlocked &&
                    compareEvskRanks(career.currentRank, stadium.requiredRank) >= 0 &&
                    career.coins >= stadium.unlockCostCoins;
                  const evBadge = byStadium?.[stadium.id];
                  const hasActiveEv = Boolean(evBadge && evBadge.activeEventIds.length > 0);
                  const hasUpcomingEv = Boolean(evBadge && evBadge.upcomingEventIds.length > 0);
                  const showLabel = focused || selected || (showAllLabels && camera.zoom >= 1.6);
                  return (
                    <button
                      key={stadium.id}
                      type="button"
                      className={`pin${selected ? ' pin--selected' : ''}${focused ? ' is-focused' : ''}${
                        unlocked ? '' : ' pin--locked'
                      }${canUnlock ? ' pin--unlockable' : ''}${showLabel ? ' has-label' : ''}`}
                      data-testid={`map-pin-${stadium.id}`}
                      style={{
                        left: `${pos.x}%`,
                        top: `${pos.y}%`,
                        transform: `translate(-50%, -100%) scale(${
                          (focused ? 1.28 : 1) * pinScale
                        })`,
                      }}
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
                        <span
                          className="pin__event-dot"
                          data-testid={`pin-event-active-${stadium.id}`}
                          aria-hidden="true"
                        />
                      ) : hasUpcomingEv ? (
                        <span className="pin__event-dot pin__event-dot--upcoming" aria-hidden="true" />
                      ) : canUnlock ? (
                        <span className="pin__unlock-dot" aria-hidden="true" />
                      ) : null}
                      <span className="pin__label">{t(lang, stadium.cityKey)}</span>
                    </button>
                  );
                })}
            </div>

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
                      onClick={click(() => focusArena(stadium, false))}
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

            {regionFilter !== 'world' && (
              <div className="map-controls" aria-label={t(lang, 'stadiums.dragHint')}>
                <button
                  type="button"
                  data-testid="map-zoom-in"
                  className="map-ctrl-btn"
                  aria-label={t(lang, 'stadiums.zoomIn')}
                  title={t(lang, 'stadiums.zoomIn')}
                  disabled={camera.zoom >= 3}
                  onClick={click(() => zoomBy(0.45))}
                >
                  <Plus size={16} strokeWidth={3} />
                </button>
                <button
                  type="button"
                  data-testid="map-zoom-out"
                  className="map-ctrl-btn"
                  aria-label={t(lang, 'stadiums.zoomOut')}
                  title={t(lang, 'stadiums.zoomOut')}
                  disabled={camera.zoom <= 1}
                  onClick={click(() => zoomBy(-0.45))}
                >
                  <Minus size={16} strokeWidth={3} />
                </button>
                <button
                  type="button"
                  data-testid="map-zoom-reset"
                  className="map-ctrl-btn"
                  aria-label={t(lang, 'stadiums.resetView')}
                  title={t(lang, 'stadiums.resetView')}
                  onClick={click(() => setCamera(REGION_CAMERAS.all))}
                >
                  <RotateCcw size={14} strokeWidth={2.8} />
                </button>
                <button
                  type="button"
                  data-testid="map-center-selected"
                  className="map-ctrl-btn"
                  aria-label={t(lang, 'stadiums.centerSelected')}
                  title={t(lang, 'stadiums.centerSelected')}
                  onClick={click(() => {
                    const target =
                      MAP_STADIUMS.find((s) => s.id === career.selectedStadiumId) ?? previewStadium;
                    setFocusedId(target.id);
                    if (target.region === 'world') {
                      setRegionFilter('world');
                    } else {
                      panToStadium(target, Math.max(1.9, camera.zoom));
                    }
                  })}
                >
                  <Crosshair size={15} strokeWidth={2.6} />
                </button>
              </div>
            )}

            {regionFilter !== 'world' && (
              <div className="map-drag-hint">{t(lang, 'stadiums.dragHint')}</div>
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
                  onClick={click(() => focusArena(stadium, false))}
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
      ) : (
        <div className="map-list-view" data-testid="stadiums-list-view">
          {filteredListArenas.map((stadium) => {
            const unlocked = career.unlockedStadiumIds.includes(stadium.id);
            const selected = career.selectedStadiumId === stadium.id;
            const canUnlock =
              !unlocked &&
              compareEvskRanks(career.currentRank, stadium.requiredRank) >= 0 &&
              career.coins >= stadium.unlockCostCoins;
            return (
              <article
                key={stadium.id}
                className={`panel map-list-card${selected ? ' is-selected' : ''}${
                  canUnlock ? ' is-ready' : ''
                }`}
              >
                <img
                  src={mediaSrc(stadium)}
                  alt={t(lang, stadium.nameKey)}
                  width={320}
                  height={180}
                  decoding="async"
                  draggable={false}
                  className="map-list-card__img"
                  onError={() => onFailed(stadium.id)}
                />
                <div className="map-list-card__info">
                  <div className="map-list-card__title">
                    {t(lang, stadium.cityKey)} • {t(lang, stadium.nameKey)}
                  </div>
                  <div className="map-list-card__meta tabular-nums">
                    <span>{stadium.lapLengthM} {t(lang, 'common.metersShort')}</span>
                    <span>{stadium.altitudeM} {t(lang, 'common.metersShort')}</span>
                    <span>{t(lang, stadium.indoor ? 'stadiums.indoorShort' : 'stadiums.outdoorShort')}</span>
                    <span>{t(lang, EVSK_RANKS[getStadiumEffectiveMaxRank(stadium)].shortKey)}</span>
                  </div>
                  {canUnlock && (
                    <span className="map-list-card__badge">
                      <Sparkles size={11} />
                      {t(lang, 'stadiums.canUnlockNow')}
                    </span>
                  )}
                </div>
                <div className="map-list-card__actions">
                  {unlocked ? (
                    <>
                      <button
                        type="button"
                        className={`gbtn gbtn--sm${selected ? ' gbtn--glass' : ' gbtn--teal'}`}
                        onClick={click(() => {
                          focusArena(stadium, false);
                          selectStadium(stadium.id);
                        })}
                      >
                        {selected ? t(lang, 'stadiums.selected') : t(lang, 'stadiums.select')}
                      </button>
                      {onQuickStartRace && (
                        <button
                          type="button"
                          className="gbtn gbtn--green gbtn--sm"
                          onClick={click(() => {
                            selectStadium(stadium.id);
                            onQuickStartRace();
                          })}
                        >
                          <Play size={13} fill="currentColor" />
                          {t(lang, 'stadiums.raceNow')}
                        </button>
                      )}
                    </>
                  ) : (
                    <button
                      type="button"
                      className="gbtn gbtn--gold gbtn--sm"
                      onClick={click(() => {
                        const res = unlockStadium(stadium.id);
                        if (res.ok) soundEngine.playUiConfirm();
                      })}
                    >
                      <Lock size={13} />
                      {stadium.unlockCostCoins}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Docked arena preview card (desktop right rail / mobile below map) */}
      <ArenaCard
        stadium={previewStadium}
        src={mediaSrc(previewStadium)}
        onFailed={onFailed}
        onSelectForRace={onSelectForRace}
        onQuickStartRace={onQuickStartRace}
        onFocusStadium={(s) => focusArena(s)}
        onOpenEvents={onOpenEvents}
      />

      <ArenaRibbon
        focusedId={previewStadium.id}
        filterIds={ribbonFilterIds}
        {...{ focusArena, mediaSrc, onFailed }}
      />
    </ScreenFrame>
  );
}
