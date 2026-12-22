import { Crosshair, Minus, Plus, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { soundEngine } from '../../audio/SoundEngine';
import { compareEvskRanks } from '../../config/evsk';
import { GEO_VIEWBOX, RUSSIA_MAP_DATA, WORLD_MAP_DATA } from '../../config/geoMapData';
import { getStadiumMapPoint } from '../../config/geoProjection';
import { t } from '../../i18n';
import type { CareerState, StadiumConfig, StadiumRegionId, SupportedLang } from '../../types/domain';

export type GeoMapMode = 'russia' | 'world';
export type GeoRegionFilter = 'all' | StadiumRegionId;

export interface GeoCamera {
  zoom: number;
  cx: number;
  cy: number;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 8;
const VB_W = GEO_VIEWBOX.width;
const VB_H = GEO_VIEWBOX.height;

const MOSCOW_IDS = new Set([
  'yard_sshor',
  'petrovka_dinamo',
  'chistye_prudy_500',
  'moscow_krylatskoye',
]);

const DEFAULT_RUSSIA_ANCHORS = new Set([
  'moscow_krylatskoye',
  'spb_ingria',
  'murmansk_stroitel',
  'vologda_lokomotiv',
  'yekaterinburg_yunost',
  'omsk_krasnaya_zvezda',
  'irkutsk_baikal',
  'chita_vysokogorye',
  'khabarovsk_yunost',
  'syktyvkar_respublikansky',
  'arkhangelsk_trud',
]);

export const DEFAULT_GEO_CAMERA: GeoCamera = {
  zoom: 1,
  cx: VB_W / 2,
  cy: VB_H / 2,
};

export function clampGeoCamera(cam: GeoCamera): GeoCamera {
  const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(cam.zoom * 100) / 100));
  const halfW = VB_W / (2 * zoom);
  const halfH = VB_H / (2 * zoom);
  const cx = Math.max(halfW, Math.min(VB_W - halfW, cam.cx));
  const cy = Math.max(halfH, Math.min(VB_H - halfH, cam.cy));
  return { zoom, cx, cy };
}

/** Computes a balanced camera framing the true WGS84 bounding box of the provided arenas. */
export function computeRegionCamera(
  arenas: ReadonlyArray<StadiumConfig>,
  mode: GeoMapMode,
  region: GeoRegionFilter
): GeoCamera {
  if (region === 'all' || region === 'world' || arenas.length === 0) {
    return DEFAULT_GEO_CAMERA;
  }
  const pts = arenas.map((s) => getStadiumMapPoint(s, mode));
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of pts) {
    if (p.x < x0) x0 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.x > x1) x1 = p.x;
    if (p.y > y1) y1 = p.y;
  }
  const spanX = Math.max(70, (x1 - x0) * 1.9);
  const spanY = Math.max(50, (y1 - y0) * 2.1);
  const fitZoom = Math.min(VB_W / spanX, VB_H / spanY);
  const maxRegionZoom = region === 'fareast' ? 3.2 : region === 'center' ? 5.6 : 4.2;
  const zoom = Math.max(1.3, Math.min(maxRegionZoom, fitZoom));
  return clampGeoCamera({ zoom, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 });
}

interface EventBadgeInfo {
  activeEventIds: string[];
  upcomingEventIds: string[];
}

export interface GeoVectorMapProps {
  mode: GeoMapMode;
  regionFilter: GeoRegionFilter;
  arenas: ReadonlyArray<StadiumConfig>;
  allArenas: ReadonlyArray<StadiumConfig>;
  career: CareerState;
  focusedId: string;
  lang: SupportedLang;
  byStadium?: Record<string, EventBadgeInfo>;
  onFocusArena: (stadium: StadiumConfig) => void;
  focusRequest?: { id: string; seq: number } | null;
}

interface RenderNode {
  key: string;
  kind: 'single' | 'cluster';
  x: number;
  y: number;
  label: string;
  priority: number;
  stadium?: StadiumConfig;
  members?: StadiumConfig[];
  selected: boolean;
  focused: boolean;
  unlocked: boolean;
  canUnlock: boolean;
  hasActiveEv: boolean;
  hasUpcomingEv: boolean;
}

interface LabelBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function overlaps(a: LabelBox, b: LabelBox): boolean {
  return a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
}

/**
 * Interactive offline vector map built from Natural Earth 1:50m (CC0 public domain).
 * Russia uses Web Mercator (EPSG:3857) matching Yandex Maps / OSM / Google Maps bearing.
 * World uses equirectangular framing across North America, Europe, Central Asia and Russia.
 */
export function GeoVectorMap({
  mode,
  regionFilter,
  arenas,
  allArenas,
  career,
  focusedId,
  lang,
  byStadium,
  onFocusArena,
  focusRequest,
}: GeoVectorMapProps) {
  const [camera, setCamera] = useState<GeoCamera>(() =>
    computeRegionCamera(arenas, mode, regionFilter)
  );
  const [dragging, setDragging] = useState(false);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const lastFocusSeqRef = useRef<number>(0);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const dragRef = useRef<{
    startClientX: number;
    startClientY: number;
    startCx: number;
    startCy: number;
    moved: boolean;
  } | null>(null);
  const pinchRef = useRef<{
    startDist: number;
    startZoom: number;
    anchorSvgX: number;
    anchorSvgY: number;
  } | null>(null);
  const cameraRef = useRef(camera);
  cameraRef.current = camera;

  // Frame region smoothly whenever filter or map mode changes
  useEffect(() => {
    setCamera(computeRegionCamera(arenas, mode, regionFilter));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, regionFilter]);

  // Fly to a requested stadium ONLY once per new focusRequest.seq and matching map mode
  useEffect(() => {
    if (!focusRequest || focusRequest.seq === lastFocusSeqRef.current) return;
    const target = allArenas.find((s) => s.id === focusRequest.id);
    if (!target) return;
    const targetMode: GeoMapMode = target.region === 'world' ? 'world' : 'russia';
    if (targetMode !== mode) return;
    lastFocusSeqRef.current = focusRequest.seq;
    const pt = getStadiumMapPoint(target, mode);
    const minZoom =
      mode === 'russia' && MOSCOW_IDS.has(target.id) ? 5.2 : Math.max(cameraRef.current.zoom, 1.9);
    setCamera((prev) =>
      clampGeoCamera({
        zoom: prev.zoom > minZoom ? prev.zoom : minZoom,
        cx: pt.x,
        cy: pt.y,
      })
    );
  }, [focusRequest, allArenas, mode]);

  const vbW = VB_W / camera.zoom;
  const vbH = VB_H / camera.zoom;
  const vbX = camera.cx - vbW / 2;
  const vbY = camera.cy - vbH / 2;

  const clientToSvg = useCallback((clientX: number, clientY: number): { x: number; y: number } => {
    const svg = svgRef.current;
    if (!svg) return { x: VB_W / 2, y: VB_H / 2 };
    const ctm = svg.getScreenCTM();
    if (ctm) {
      const pt = svg.createSVGPoint();
      pt.x = clientX;
      pt.y = clientY;
      const res = pt.matrixTransform(ctm.inverse());
      return { x: res.x, y: res.y };
    }
    const rect = svg.getBoundingClientRect();
    const cur = cameraRef.current;
    const w = VB_W / cur.zoom;
    const h = VB_H / cur.zoom;
    return {
      x: cur.cx - w / 2 + ((clientX - rect.left) / Math.max(1, rect.width)) * w,
      y: cur.cy - h / 2 + ((clientY - rect.top) / Math.max(1, rect.height)) * h,
    };
  }, []);

  const zoomAtPoint = useCallback((nextZoomRaw: number, svgX: number, svgY: number) => {
    setCamera((prev) => {
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(nextZoomRaw * 100) / 100));
      if (nextZoom === prev.zoom) return prev;
      const ratio = prev.zoom / nextZoom;
      const cx = svgX + (prev.cx - svgX) * ratio;
      const cy = svgY + (prev.cy - svgY) * ratio;
      return clampGeoCamera({ zoom: nextZoom, cx, cy });
    });
  }, []);

  // Non-passive wheel listener so preventDefault() never triggers passive listener console warnings
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const pt = clientToSvg(e.clientX, e.clientY);
      const factor = e.deltaY < 0 ? 1.24 : 1 / 1.24;
      zoomAtPoint(cameraRef.current.zoom * factor, pt.x, pt.y);
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      svg.removeEventListener('wheel', onWheel);
    };
  }, [clientToSvg, zoomAtPoint]);

  const handleDoubleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if ((e.target as Element).closest('.geo-pin-group')) return;
    const pt = clientToSvg(e.clientX, e.clientY);
    const targetZoom = cameraRef.current.zoom >= 5 ? 1 : cameraRef.current.zoom * 1.9;
    zoomAtPoint(targetZoom, pt.x, pt.y);
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if ((e.target as Element).closest('.geo-pin-group')) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size === 1) {
      dragRef.current = {
        startClientX: e.clientX,
        startClientY: e.clientY,
        startCx: cameraRef.current.cx,
        startCy: cameraRef.current.cy,
        moved: false,
      };
      pinchRef.current = null;
    } else if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const mid = clientToSvg((pts[0].x + pts[1].x) / 2, (pts[0].y + pts[1].y) / 2);
      pinchRef.current = {
        startDist: Math.max(10, dist),
        startZoom: cameraRef.current.zoom,
        anchorSvgX: mid.x,
        anchorSvgY: mid.y,
      };
      dragRef.current = null;
      setDragging(true);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2 && pinchRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const ratio = dist / pinchRef.current.startDist;
      zoomAtPoint(
        pinchRef.current.startZoom * ratio,
        pinchRef.current.anchorSvgX,
        pinchRef.current.anchorSvgY
      );
      return;
    }

    const drag = dragRef.current;
    const svg = svgRef.current;
    if (!drag || !svg || cameraRef.current.zoom <= 1) return;
    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;
    if (!drag.moved && Math.hypot(dx, dy) > 4) {
      drag.moved = true;
      setDragging(true);
      svg.setPointerCapture(e.pointerId);
    }
    if (!drag.moved) return;
    const rect = svg.getBoundingClientRect();
    const curZoom = cameraRef.current.zoom;
    const scaleX = VB_W / curZoom / Math.max(1, rect.width);
    const scaleY = VB_H / curZoom / Math.max(1, rect.height);
    const svgPerPx = Math.max(scaleX, scaleY);
    setCamera(
      clampGeoCamera({
        zoom: curZoom,
        cx: drag.startCx - dx * svgPerPx,
        cy: drag.startCy - dy * svgPerPx,
      })
    );
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    pointersRef.current.delete(e.pointerId);
    const svg = svgRef.current;
    if (svg?.hasPointerCapture(e.pointerId)) {
      svg.releasePointerCapture(e.pointerId);
    }
    if (pointersRef.current.size < 2) pinchRef.current = null;
    if (pointersRef.current.size === 0) {
      dragRef.current = null;
      setDragging(false);
    }
  };

  // Build pins + smart Moscow clustering when zoomed out
  const nodes = useMemo<RenderNode[]>(() => {
    const out: RenderNode[] = [];
    const moscowMembers: StadiumConfig[] = [];
    const shouldClusterMoscow = mode === 'russia' && camera.zoom < 3.8;

    for (const s of arenas) {
      if (shouldClusterMoscow && MOSCOW_IDS.has(s.id)) {
        moscowMembers.push(s);
        continue;
      }
      const p = getStadiumMapPoint(s, mode);
      const unlocked = career.unlockedStadiumIds.includes(s.id);
      const selected = career.selectedStadiumId === s.id;
      const focused = focusedId === s.id;
      const canUnlock =
        !unlocked &&
        compareEvskRanks(career.currentRank, s.requiredRank) >= 0 &&
        career.coins >= s.unlockCostCoins;
      const ev = byStadium?.[s.id];
      const hasActiveEv = Boolean(ev && ev.activeEventIds.length > 0);
      const hasUpcomingEv = Boolean(ev && ev.upcomingEventIds.length > 0);
      const isAnchor = mode === 'world' || DEFAULT_RUSSIA_ANCHORS.has(s.id);
      const priority = focused ? 100 : selected ? 90 : hasActiveEv ? 70 : isAnchor ? 50 : unlocked ? 40 : 20;
      out.push({
        key: s.id,
        kind: 'single',
        x: p.x,
        y: p.y,
        label: t(lang, s.cityKey),
        priority,
        stadium: s,
        selected,
        focused,
        unlocked,
        canUnlock,
        hasActiveEv,
        hasUpcomingEv,
      });
    }

    if (moscowMembers.length > 0) {
      const mPts = moscowMembers.map((s) => getStadiumMapPoint(s, mode));
      const mx = mPts.reduce((acc, p) => acc + p.x, 0) / mPts.length;
      const my = mPts.reduce((acc, p) => acc + p.y, 0) / mPts.length;
      const selected = moscowMembers.some((s) => career.selectedStadiumId === s.id);
      const focused = moscowMembers.some((s) => focusedId === s.id);
      const unlocked = moscowMembers.some((s) => career.unlockedStadiumIds.includes(s.id));
      const canUnlock = moscowMembers.some(
        (s) =>
          !career.unlockedStadiumIds.includes(s.id) &&
          compareEvskRanks(career.currentRank, s.requiredRank) >= 0 &&
          career.coins >= s.unlockCostCoins
      );
      const hasActiveEv = moscowMembers.some((s) => (byStadium?.[s.id]?.activeEventIds.length ?? 0) > 0);
      const hasUpcomingEv = moscowMembers.some((s) => (byStadium?.[s.id]?.upcomingEventIds.length ?? 0) > 0);
      const city = t(lang, moscowMembers[0].cityKey);
      out.push({
        key: 'cluster-moscow',
        kind: 'cluster',
        x: mx,
        y: my,
        label: moscowMembers.length > 1 ? `${city} · ${moscowMembers.length}` : city,
        priority: focused ? 100 : selected ? 95 : 80,
        members: moscowMembers,
        stadium: moscowMembers.find((s) => s.id === focusedId) ?? moscowMembers[0],
        selected,
        focused,
        unlocked,
        canUnlock,
        hasActiveEv,
        hasUpcomingEv,
      });
    }

    // Subtle visual nudge ONLY for ultra-close Moscow pins when expanded so each circle is clickable
    if (mode === 'russia' && !shouldClusterMoscow) {
      const inv = 1 / camera.zoom;
      const minGap = 15 * inv;
      const moscowNodes = out.filter((n) => n.stadium && MOSCOW_IDS.has(n.stadium.id));
      for (let iter = 0; iter < 12; iter += 1) {
        for (let i = 0; i < moscowNodes.length; i += 1) {
          for (let j = i + 1; j < moscowNodes.length; j += 1) {
            const a = moscowNodes[i];
            const b = moscowNodes[j];
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const dist = Math.hypot(dx, dy);
            if (dist >= minGap) continue;
            const nx = dist === 0 ? (i % 2 === 0 ? -1 : 1) : dx / dist;
            const ny = dist === 0 ? 0.5 : dy / dist;
            const push = (minGap - dist) / 2;
            a.x -= nx * push;
            a.y -= ny * push;
            b.x += nx * push;
            b.y += ny * push;
          }
        }
      }
    }

    // Paint order: low priority first so focused/selected sit cleanly on top
    return out.sort((a, b) => a.priority - b.priority);
  }, [arenas, mode, camera.zoom, career, focusedId, byStadium, lang]);

  // Greedy collision-free, viewport-clamped label placement in SVG world coordinates
  const visibleLabels = useMemo(() => {
    const inv = 1 / camera.zoom;
    const placed: LabelBox[] = [];
    const showSet = new Map<string, { dx: number; dy: number; w: number }>();
    const byPriority = [...nodes].sort((a, b) => b.priority - a.priority);
    const showSecondary = mode === 'world' || camera.zoom >= 1.55 || regionFilter !== 'all';

    for (const node of byPriority) {
      const isForced = node.focused || node.selected || node.kind === 'cluster';
      if (!isForced && !showSecondary && !DEFAULT_RUSSIA_ANCHORS.has(node.key)) continue;

      const labelWLocal = Math.max(46, node.label.length * 6.8 + 14);
      const labelW = labelWLocal * inv;
      const labelH = 17 * inv;
      const offsetX = 11 * inv;
      const padEdge = 6 * inv;

      const makeBox = (side: 'right' | 'left'): LabelBox => {
        const rawX0 = side === 'right' ? node.x + offsetX : node.x - offsetX - labelW;
        const clampedX0 = Math.max(vbX + padEdge, Math.min(vbX + vbW - padEdge - labelW, rawX0));
        const rawY0 = node.y - (node.kind === 'cluster' ? 10 : 18) * inv;
        const clampedY0 = Math.max(vbY + padEdge, Math.min(vbY + vbH - padEdge - labelH, rawY0));
        return {
          x0: clampedX0,
          y0: clampedY0,
          x1: clampedX0 + labelW,
          y1: clampedY0 + labelH,
        };
      };

      const bRight = makeBox('right');
      const bLeft = makeBox('left');
      const rightFitsUnclamped = node.x + offsetX + labelW <= vbX + vbW - padEdge;
      const leftFitsUnclamped = node.x - offsetX - labelW >= vbX + padEdge;
      const preferLeft = !rightFitsUnclamped && leftFitsUnclamped;
      const first = preferLeft ? bLeft : bRight;
      const second = preferLeft ? bRight : bLeft;

      let chosen: LabelBox | null = null;
      if (!placed.some((p) => overlaps(p, first))) {
        chosen = first;
      } else if (!placed.some((p) => overlaps(p, second))) {
        chosen = second;
      } else if (isForced) {
        chosen = first;
      }

      if (chosen) {
        placed.push(chosen);
        showSet.set(node.key, {
          dx: (chosen.x0 - node.x) / inv,
          dy: (chosen.y0 - node.y) / inv,
          w: labelWLocal,
        });
      }
    }
    return showSet;
  }, [nodes, camera.zoom, mode, regionFilter, vbX, vbW, vbY, vbH]);

  // Dashed route connecting unlocked Russian arenas along west-to-east longitude
  const routePolyline = useMemo(() => {
    if (mode !== 'russia') return '';
    const unlockedPts = arenas
      .filter((s) => career.unlockedStadiumIds.includes(s.id))
      .sort((a, b) => a.geo.lon - b.geo.lon)
      .map((s) => getStadiumMapPoint(s, 'russia'));
    if (unlockedPts.length < 2) return '';
    return unlockedPts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  }, [arenas, career.unlockedStadiumIds, mode]);

  // Subtle Russian reference dots shown in World view for geographic context
  const worldContextDots = useMemo(() => {
    if (mode !== 'world') return [];
    return allArenas
      .filter((s) => s.region !== 'world')
      .map((s) => ({ id: s.id, ...getStadiumMapPoint(s, 'world') }));
  }, [mode, allArenas]);

  const inv = 1 / camera.zoom;
  const strokeScale = Math.max(0.32, Math.min(1, 1 / Math.pow(camera.zoom, 0.7)));

  const handlePinClick = (node: RenderNode) => {
    soundEngine.unlock();
    soundEngine.playUiClick();
    if (node.kind === 'cluster' && node.members && node.members.length > 1) {
      setCamera(clampGeoCamera({ zoom: 5.5, cx: node.x, cy: node.y }));
      if (node.stadium) onFocusArena(node.stadium);
      return;
    }
    if (node.stadium) {
      onFocusArena(node.stadium);
    }
  };

  return (
    <div
      className={`geo-map-viewport${camera.zoom > 1 ? ' is-draggable' : ''}${
        dragging ? ' is-dragging' : ''
      }`}
      data-testid="geo-vector-map"
      data-map-mode={mode}
      data-map-zoom={camera.zoom.toFixed(2)}
    >
      <svg
        ref={svgRef}
        className="geo-map-svg"
        viewBox={`${vbX.toFixed(2)} ${vbY.toFixed(2)} ${vbW.toFixed(2)} ${vbH.toFixed(2)}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={t(lang, 'stadiums.mapTitle')}
        onDoubleClick={handleDoubleClick}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <defs>
          <radialGradient id="geo-ocean-grad" cx="50%" cy="42%" r="72%">
            <stop offset="0%" stopColor="#0f295c" />
            <stop offset="65%" stopColor="#091538" />
            <stop offset="100%" stopColor="#05081d" />
          </radialGradient>
          <linearGradient id="geo-rus-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#204582" />
            <stop offset="52%" stopColor="#183569" />
            <stop offset="100%" stopColor="#142b57" />
          </linearGradient>
          <filter id="geo-rus-glow" x="-5%" y="-5%" width="110%" height="110%">
            <feDropShadow dx="0" dy="0" stdDeviation="2.2" floodColor="#00f0ff" floodOpacity="0.38" />
          </filter>
        </defs>

        <rect x={0} y={0} width={VB_W} height={VB_H} fill="url(#geo-ocean-grad)" />

        {mode === 'russia' ? (
          <g className="geo-layers">
            <path d={RUSSIA_MAP_DATA.graticule} className="geo-graticule" strokeWidth={0.7 * strokeScale} />
            <path d={RUSSIA_MAP_DATA.neighbors} className="geo-neighbors" strokeWidth={0.65 * strokeScale} />
            <path
              d={RUSSIA_MAP_DATA.russia}
              className="geo-russia"
              fill="url(#geo-rus-grad)"
              strokeWidth={1.35 * strokeScale}
              filter="url(#geo-rus-glow)"
            />
            <path d={RUSSIA_MAP_DATA.oblasts} className="geo-oblasts" strokeWidth={0.55 * strokeScale} />
            <path d={RUSSIA_MAP_DATA.rivers} className="geo-rivers" strokeWidth={0.8 * strokeScale} />
            <path d={RUSSIA_MAP_DATA.lakes} className="geo-lakes" strokeWidth={0.6 * strokeScale} />
          </g>
        ) : (
          <g className="geo-layers">
            <path d={WORLD_MAP_DATA.graticule} className="geo-graticule" strokeWidth={0.7 * strokeScale} />
            <path d={WORLD_MAP_DATA.land} className="geo-neighbors" strokeWidth={0.65 * strokeScale} />
            <path
              d={WORLD_MAP_DATA.russia}
              className="geo-russia geo-russia--world"
              fill="url(#geo-rus-grad)"
              strokeWidth={1.0 * strokeScale}
            />
            <path d={WORLD_MAP_DATA.lakes} className="geo-lakes" strokeWidth={0.55 * strokeScale} />
            {worldContextDots.map((dot) => (
              <circle
                key={dot.id}
                cx={dot.x}
                cy={dot.y}
                r={1.7 * inv}
                className="geo-context-dot"
              />
            ))}
          </g>
        )}

        {routePolyline && (
          <polyline
            points={routePolyline}
            className="geo-route-line"
            strokeWidth={1.4 * strokeScale}
            strokeDasharray={`${5 * strokeScale} ${4 * strokeScale}`}
          />
        )}

        {/* Interactive Pins */}
        <g className="geo-pins">
          {nodes.map((node) => {
            const labelInfo = visibleLabels.get(node.key);
            const pinClass = [
              'geo-pin-group',
              node.selected ? 'is-selected' : '',
              node.focused ? 'is-focused' : '',
              node.unlocked ? 'is-unlocked' : 'is-locked',
              node.canUnlock ? 'is-unlockable' : '',
              node.kind === 'cluster' ? 'is-cluster' : '',
            ]
              .filter(Boolean)
              .join(' ');
            const pinScale = (node.focused ? 1.24 : 1) * inv;
            const testId =
              node.kind === 'cluster' ? 'map-cluster-moscow' : `map-pin-${node.key}`;
            const labelW = labelInfo?.w ?? Math.max(46, node.label.length * 6.8 + 14);
            const scaleFactor = pinScale;

            return (
              <g
                key={node.key}
                className={pinClass}
                data-testid={testId}
                transform={`translate(${node.x.toFixed(2)} ${node.y.toFixed(2)}) scale(${pinScale.toFixed(4)})`}
                role="button"
                tabIndex={0}
                aria-label={
                  node.stadium
                    ? `${node.label} — ${t(lang, node.stadium.nameKey)}`
                    : node.label
                }
                onClick={(e) => {
                  e.stopPropagation();
                  handlePinClick(node);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handlePinClick(node);
                  }
                }}
              >
                {node.focused && <circle cx={0} cy={-4} r={14} className="geo-pin-halo" />}
                {node.kind === 'cluster' ? (
                  <g>
                    <circle cx={0} cy={0} r={11.5} className="geo-pin-cluster" />
                    <text x={0} y={4} textAnchor="middle" className="geo-pin-cluster-num">
                      {node.members?.length ?? 0}
                    </text>
                  </g>
                ) : (
                  <g>
                    <circle cx={0} cy={0} r={10} fill="transparent" />
                    <path
                      d="M0,0 C-5,-7.5 -8.5,-11.5 -8.5,-16.5 A8.5,8.5 0 1,1 8.5,-16.5 C8.5,-11.5 5,-7.5 0,0 Z"
                      className="geo-pin-body"
                    />
                    <circle cx={0} cy={-16.5} r={3.4} className="geo-pin-core" />
                  </g>
                )}

                {node.hasActiveEv ? (
                  <circle cx={7.5} cy={node.kind === 'cluster' ? -9 : -22} r={3.8} className="geo-pin-event" />
                ) : node.hasUpcomingEv ? (
                  <circle
                    cx={7.5}
                    cy={node.kind === 'cluster' ? -9 : -22}
                    r={3.3}
                    className="geo-pin-event geo-pin-event--soon"
                  />
                ) : node.canUnlock ? (
                  <circle
                    cx={7.5}
                    cy={node.kind === 'cluster' ? -9 : -22}
                    r={3.5}
                    className="geo-pin-unlock"
                  />
                ) : null}

                {labelInfo && (
                  <g
                    className="geo-pin-label"
                    transform={`translate(${(labelInfo.dx * inv / scaleFactor).toFixed(2)}, ${(labelInfo.dy * inv / scaleFactor).toFixed(2)})`}
                  >
                    <rect
                      x={0}
                      y={0}
                      width={labelW}
                      height={17}
                      rx={5}
                      className="geo-pin-label-bg"
                    />
                    <text
                      x={labelW / 2}
                      y={12}
                      textAnchor="middle"
                      className="geo-pin-label-text"
                    >
                      {node.label}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </g>
      </svg>

      <div className="map-controls" aria-label={t(lang, 'stadiums.dragHint')}>
        <button
          type="button"
          data-testid="map-zoom-in"
          className="map-ctrl-btn"
          aria-label={t(lang, 'stadiums.zoomIn')}
          title={t(lang, 'stadiums.zoomIn')}
          disabled={camera.zoom >= MAX_ZOOM}
          onClick={() => {
            soundEngine.unlock();
            soundEngine.playUiClick();
            zoomAtPoint(cameraRef.current.zoom * 1.45, cameraRef.current.cx, cameraRef.current.cy);
          }}
        >
          <Plus size={16} strokeWidth={3} />
        </button>
        <button
          type="button"
          data-testid="map-zoom-out"
          className="map-ctrl-btn"
          aria-label={t(lang, 'stadiums.zoomOut')}
          title={t(lang, 'stadiums.zoomOut')}
          disabled={camera.zoom <= MIN_ZOOM}
          onClick={() => {
            soundEngine.unlock();
            soundEngine.playUiClick();
            zoomAtPoint(cameraRef.current.zoom / 1.45, cameraRef.current.cx, cameraRef.current.cy);
          }}
        >
          <Minus size={16} strokeWidth={3} />
        </button>
        <button
          type="button"
          data-testid="map-zoom-reset"
          className="map-ctrl-btn"
          aria-label={t(lang, 'stadiums.resetView')}
          title={t(lang, 'stadiums.resetView')}
          onClick={() => {
            soundEngine.unlock();
            soundEngine.playUiClick();
            setCamera(DEFAULT_GEO_CAMERA);
          }}
        >
          <RotateCcw size={14} strokeWidth={2.8} />
        </button>
        <button
          type="button"
          data-testid="map-center-selected"
          className="map-ctrl-btn"
          aria-label={t(lang, 'stadiums.centerSelected')}
          title={t(lang, 'stadiums.centerSelected')}
          onClick={() => {
            soundEngine.unlock();
            soundEngine.playUiClick();
            const target = allArenas.find((s) => s.id === career.selectedStadiumId) ?? arenas[0];
            if (!target) return;
            onFocusArena(target);
            const pt = getStadiumMapPoint(target, target.region === 'world' ? 'world' : 'russia');
            const targetZoom =
              target.region !== 'world' && MOSCOW_IDS.has(target.id)
                ? 5.5
                : Math.max(2.2, cameraRef.current.zoom);
            setCamera(clampGeoCamera({ zoom: targetZoom, cx: pt.x, cy: pt.y }));
          }}
        >
          <Crosshair size={15} strokeWidth={2.6} />
        </button>
      </div>

      <div className="geo-legend" aria-hidden="true">
        <span><i className="is-selected" />{t(lang, 'stadiums.legendSelected')}</span>
        <span><i className="is-unlocked" />{t(lang, 'stadiums.legendUnlocked')}</span>
        <span><i className="is-unlockable" />{t(lang, 'stadiums.legendUnlockable')}</span>
        <span><i className="is-event" />{t(lang, 'stadiums.legendEvent')}</span>
      </div>

      <div className="geo-attribution">
        {t(lang, 'stadiums.geoMapAttribution')}
      </div>
    </div>
  );
}
