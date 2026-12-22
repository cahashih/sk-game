import type { StadiumConfig } from '../types/domain';
import { GEO_VIEWBOX, RUSSIA_AFFINE, WORLD_BOUNDS } from './geoMapData';

const DEG = Math.PI / 180;

export interface GeoPoint {
  x: number;
  y: number;
}

export function wrapRussiaLon(lon: number): number {
  return lon < -100 ? lon + 360 : lon;
}

/** Projects WGS84 coordinates onto the Russia SVG viewBox (1000x560) using Web Mercator (EPSG:3857). */
export function projectRussia(lat: number, lon: number): GeoPoint {
  const clampedLat = Math.max(RUSSIA_AFFINE.minLat, Math.min(RUSSIA_AFFINE.maxLat, lat));
  const rawX = wrapRussiaLon(lon) * DEG;
  const rawY = -Math.log(Math.tan(Math.PI / 4 + (clampedLat * DEG) / 2));
  return {
    x: rawX * RUSSIA_AFFINE.scale + RUSSIA_AFFINE.offsetX,
    y: rawY * RUSSIA_AFFINE.scale + RUSSIA_AFFINE.offsetY,
  };
}

/** Projects WGS84 coordinates onto percentage space [0..100] of the Russia map. */
export function projectRussiaPct(lat: number, lon: number): GeoPoint {
  const p = projectRussia(lat, lon);
  return {
    x: Math.round((p.x / GEO_VIEWBOX.width) * 1000) / 10,
    y: Math.round((p.y / GEO_VIEWBOX.height) * 1000) / 10,
  };
}

/** Projects WGS84 coordinates onto the World SVG viewBox (1000x560) using equirectangular framing. */
export function projectWorld(lat: number, lon: number): GeoPoint {
  const clampedLon = Math.max(WORLD_BOUNDS.minLon, Math.min(WORLD_BOUNDS.maxLon, lon));
  const clampedLat = Math.max(WORLD_BOUNDS.minLat, Math.min(WORLD_BOUNDS.maxLat, lat));
  return {
    x:
      WORLD_BOUNDS.x0 +
      ((clampedLon - WORLD_BOUNDS.minLon) / (WORLD_BOUNDS.maxLon - WORLD_BOUNDS.minLon)) *
        WORLD_BOUNDS.w,
    y:
      WORLD_BOUNDS.y0 +
      ((WORLD_BOUNDS.maxLat - clampedLat) / (WORLD_BOUNDS.maxLat - WORLD_BOUNDS.minLat)) *
        WORLD_BOUNDS.h,
  };
}

/** Projects WGS84 coordinates onto percentage space [0..100] of the World map. */
export function projectWorldPct(lat: number, lon: number): GeoPoint {
  const p = projectWorld(lat, lon);
  return {
    x: Math.round((p.x / GEO_VIEWBOX.width) * 1000) / 10,
    y: Math.round((p.y / GEO_VIEWBOX.height) * 1000) / 10,
  };
}

export function getStadiumMapPoint(
  stadium: Pick<StadiumConfig, 'geo'>,
  mode: 'russia' | 'world'
): GeoPoint {
  return mode === 'world'
    ? projectWorld(stadium.geo.lat, stadium.geo.lon)
    : projectRussia(stadium.geo.lat, stadium.geo.lon);
}

/** Formats WGS84 coordinates cleanly for display, e.g. `59.22°N, 39.86°E`. */
export function formatGeoCoords(geo: { lat: number; lon: number }): string {
  const ns = geo.lat >= 0 ? 'N' : 'S';
  const ew = geo.lon >= 0 ? 'E' : 'W';
  return `${Math.abs(geo.lat).toFixed(2)}°${ns}, ${Math.abs(geo.lon).toFixed(2)}°${ew}`;
}
