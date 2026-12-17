import { STADIUMS_CONFIG } from './stadiums';
import type {
  DistanceId,
  RacePanoramaId,
  SkaterCategory,
  SkaterSkinId,
  StadiumConfig,
} from '../types/domain';

/**
 * Visual-only mapping of arenas to seamless broadcast panoramas (`/race/pano_*.webp`).
 * Grouped by climate / roof so the backdrop always matches the real venue.
 */
const PANORAMA_BY_STADIUM: Readonly<Record<string, RacePanoramaId>> = {
  // Indoor Russian halls
  kolomna_center: 'indoor',
  moscow_krylatskoye: 'indoor',
  chelyabinsk_molniya: 'indoor',
  irkutsk_baikal: 'indoor',
  kemerovo_kuzbass: 'indoor',
  // World olympic ovals
  heerenveen_thialf: 'world_cup',
  calgary_oval: 'world_cup',
  salt_lake_utah: 'world_cup',
  // Polar arenas under the aurora
  murmansk_stroitel: 'arctic_aurora',
  olenegorsk_gornyak: 'arctic_aurora',
  monchegorsk_sever: 'arctic_aurora',
  arkhangelsk_trud: 'arctic_aurora',
  syktyvkar_respublikansky: 'arctic_aurora',
  // High-altitude sunny ovals
  almaty_medeo: 'alpine_day',
  chita_vysokogorye: 'alpine_day',
  divnogorsk_sputnik: 'alpine_day',
  // Evening open-air stadiums
  vologda_lokomotiv: 'outdoor',
  cherepovets_stroitel: 'outdoor',
  kirov_dinamo: 'outdoor',
  yard_sshor: 'outdoor',
  petrovka_dinamo: 'outdoor',
  chistye_prudy_500: 'outdoor',
  spb_ingria: 'outdoor',
  nizhny_novgorod_trud: 'outdoor',
};

/** Room-scale views ordered along the viewing direction, right round the oval.
 * Local files only. A generic panorama remains available on decode failure. */
export const VENUE_VIEWS: Readonly<Record<string, readonly string[]>> = Object.fromEntries(
  STADIUMS_CONFIG.map(({ id }) => [
    id,
    id === 'vologda_lokomotiv'
      ? ['./race/vologda_west.webp', './race/vologda_east.webp']
      : [`./race/${id}.webp`],
  ])
);

export const HORIZON = {
  depthM: 460,
  seamRatio: 0.022,
  seamSlices: 10,
} as const;

/** Wind (m/s) at which an open-air race turns into a snowstorm. */
export const SNOWSTORM_WIND_MPS = 5;

/** Maximum gust multiplier rolled per race on open-air rinks (visual weather only). */
export const MAX_WIND_GUST_FACTOR = 2;

export interface RaceWeather {
  windMps: number;
  gustFactor: number;
  isSnowstorm: boolean;
}

function hashUnit(seed: number): number {
  let h = (seed >>> 0) ^ 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * Deterministic per-race weather. Purely visual: it only drives the panorama choice,
 * wind streaks and snowfall, never the physics.
 */
export function resolveRaceWeather(stadium: StadiumConfig, seed?: number): RaceWeather {
  if (stadium.indoor || stadium.baseWindMs <= 0.2) {
    return { windMps: stadium.baseWindMs, gustFactor: 1, isSnowstorm: false };
  }
  const gustFactor = 1 + hashUnit(seed ?? 1337) * (MAX_WIND_GUST_FACTOR - 1);
  const windMps = stadium.baseWindMs * gustFactor;
  return { windMps, gustFactor, isSnowstorm: windMps >= SNOWSTORM_WIND_MPS };
}

/** Title events on open-air rinks race into the golden sunset panorama. */
const SUNSET_DISTANCES: ReadonlySet<DistanceId> = new Set<DistanceId>([
  'mass_start',
  'team_pursuit',
]);

export function resolveRacePanorama(
  stadium: StadiumConfig,
  distanceId: DistanceId,
  weather?: RaceWeather | null
): RacePanoramaId {
  if (weather?.isSnowstorm && !stadium.indoor) return 'snowstorm';
  const base = PANORAMA_BY_STADIUM[stadium.id];
  if (base) return base;
  if (SUNSET_DISTANCES.has(distanceId)) return 'sunset';
  return 'winter_day';
}

export function resolvePlayerSkin(category: SkaterCategory, equippedSuitId: string): SkaterSkinId {
  if (equippedSuitId === 'suit_t4_aero_pro') return 'gold_pro';
  return category === 'women' ? 'female' : 'player';
}

/** Foreign-team kits used for World Cup starts and mass-start packs. */
const WORLD_CUP_RIVAL_KITS: Readonly<Record<string, SkaterSkinId>> = {
  heerenveen_thialf: 'rival_orange',
  calgary_oval: 'rival_canada',
  salt_lake_utah: 'rival_canada',
  almaty_medeo: 'rival_iceblue',
};

const PACK_KITS: readonly SkaterSkinId[] = [
  'rival',
  'rival_orange',
  'rival_iceblue',
  'rival_canada',
  'rival_japan',
];
const PACK_KITS_WOMEN: readonly SkaterSkinId[] = [
  'rival_female',
  'rival_orange',
  'rival_iceblue',
  'rival_canada',
  'rival_japan',
];

export interface RivalSkinContext {
  category: SkaterCategory;
  stadium: StadiumConfig;
  distanceId: DistanceId;
}

/**
 * Picks the skin of a non-player, non-ghost skater.
 * `packIndex` is the skater's ordinal inside its team (0 for the classic single rival).
 */
export function resolveRivalSkin(packIndex: number, ctx: RivalSkinContext): SkaterSkinId {
  const worldKit = WORLD_CUP_RIVAL_KITS[ctx.stadium.id];
  if (ctx.distanceId === 'mass_start' || ctx.distanceId === 'team_pursuit') {
    const kits = ctx.category === 'women' ? PACK_KITS_WOMEN : PACK_KITS;
    const first = worldKit ? kits.indexOf(worldKit) : 0;
    return kits[(first + packIndex) % kits.length];
  }
  if (worldKit) return worldKit;
  return ctx.category === 'women' ? 'rival_female' : 'rival';
}
