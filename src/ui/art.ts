import type { EvskRankId, GearSlot, SkaterSkinId, TrainingCampId } from '../types/domain';

/**
 * Central registry of the production WebP art pack living in `public/`.
 * Every path is relative and ASCII-only (Yandex moderation requirement).
 * Pure string helpers — safe to import from config modules and SSR tests.
 */
export const ART = {
  backgrounds: {
    hubDesktop: './ui/finish_ice.webp',
    finishIce: './ui/finish_ice.webp',
    russiaMap: './ui/russia_map_clean.webp',
    workshop: './ui/workshop_clean.webp',
    coachesHq: './ui/coaches_hq_clean.webp',
    hallOfFame: './ui/hall_of_fame_clean.webp',
    proShop: './ui/pro_shop_clean.webp',
    careerLocker: './ui/career_locker_clean.webp',
  },
  icon: (name: string): string => `./ui/icons/icon_${name}.webp`,
  medal: (kind: 'gold' | 'silver' | 'bronze'): string => `./ui/icons/medal_${kind}.webp`,
  avatar: (kind: SkaterSkinId | 'rival_navy'): string => {
    if (kind === 'player') return './ui/avatars/avatar_player_men.webp';
    if (kind === 'female') return './ui/avatars/avatar_player_women.webp';
    if (kind === 'gold_pro') return './ui/avatars/avatar_player_gold.webp';
    return `./ui/avatars/avatar_${kind}.webp`;
  },
  coach: (coachId: string): string => `./ui/coaches/${coachId}.webp`,
  camp: (campId: TrainingCampId): string => `./ui/camps/camp_${campId}.webp`,
  evskShield: (rankId: EvskRankId): string => {
    if (rankId === 'none') return './ui/evsk/rank_3_jun.webp';
    if (rankId === 'msmk' || rankId === 'wr') return './ui/evsk/rank_ms.webp';
    return `./ui/evsk/rank_${rankId}.webp`;
  },
  gear: (itemId: string): string =>
    GEAR_ICON_PATH_BY_ID[itemId] ?? './ui/gear/sharpening_stone.webp',
  sharpeningStone: './ui/gear/sharpening_stone.webp',
  vipPass: './ui/gear/shop_vip_pass.webp',
} as const;

/** One-to-one mapping of equipment items to their 3D icons. */
export const GEAR_ICON_PATH_BY_ID: Readonly<Record<string, string>> = {
  blades_t1_steel: './ui/gear/blades_steel.webp',
  blades_t2_viking: './ui/gear/blades_sprint.webp',
  blades_t3_carbon_clap: './ui/gear/blades_clap_pro.webp',
  blades_t4_gold_clap: './ui/gear/blades_gold_clap.webp',
  boots_t1_club: './ui/gear/boots_club.webp',
  boots_t2_thermo: './ui/gear/boots_thermo.webp',
  boots_t3_carbon_custom: './ui/gear/boots_carbon.webp',
  suit_t1_basic: './ui/gear/suit_basic.webp',
  suit_t2_windshell: './ui/gear/suit_windshell.webp',
  suit_t3_national_aero: './ui/gear/suit_aero_ru.webp',
  suit_t4_aero_pro: './ui/gear/suit_gold_pro.webp',
  visor_t1_clear: './ui/gear/visor_clear.webp',
  visor_t2_tinted_cutproof: './ui/gear/visor_tinted_gloves.webp',
  visor_t3_pro_shield: './ui/gear/visor_solar.webp',
  blades_t2_glide: './ui/gear/blades_glide.webp',
  blades_t3_turn: './ui/gear/blades_turn.webp',
  boots_t2_arc: './ui/gear/boots_arc.webp',
  boots_t3_drive: './ui/gear/boots_drive.webp',
  boots_t3_flow: './ui/gear/boots_flow.webp',
  suit_t2_flash: './ui/gear/suit_flash.webp',
  suit_t3_tide: './ui/gear/suit_tide.webp',
  visor_t2_amber: './ui/gear/visor_amber.webp',
  visor_t2_ice: './ui/gear/visor_ice.webp',
  visor_t3_prism: './ui/gear/visor_prism.webp',
};

/** Tab icons for the four workshop slots. */
export const GEAR_SLOT_ICON_PATH: Readonly<Record<GearSlot, string>> = {
  blades: './ui/gear/blades_clap_pro.webp',
  boots: './ui/gear/boots_club.webp',
  suit: './ui/gear/suit_aero_ru.webp',
  visor: './ui/gear/visor_solar.webp',
};

/** Portrait in the HUD for the player, driven by division and the equipped suit. */
export function playerAvatarPath(category: 'men' | 'women', equippedSuitId: string): string {
  if (equippedSuitId === 'suit_t4_aero_pro') return ART.avatar('gold_pro');
  return category === 'women' ? ART.avatar('female') : ART.avatar('player');
}

export const ARENA_MEDIA_VERSION = '20261223a';

/** Appends a cache-busting query string so browsers revalidate updated arena WebPs. */
export function arenaMediaUrl(path: string): string {
  return path.includes('?') ? path : `${path}?v=${ARENA_MEDIA_VERSION}`;
}

export const HERO_MEDIA_VERSION = '20261222a';

/** Appends a cache-busting query string so browsers revalidate updated hero/face WebPs. */
export function heroMediaUrl(path: string): string {
  return path.includes('?') ? path : `${path}?v=${HERO_MEDIA_VERSION}`;
}

/** One-shot DOM fallback to the bundled SVG card when a WebP fails to decode/load. */
export function applyArenaFallback(img: HTMLImageElement, fallbackSvgPath: string): void {
  if (img.dataset.fallbackApplied === '1') return;
  img.dataset.fallbackApplied = '1';
  img.src = arenaMediaUrl(fallbackSvgPath);
}

/** Portrait for any sprite skin: the national kits map onto their own portraits. */
export function avatarForSkin(skin: SkaterSkinId): string {
  if (skin === 'rival' || skin === 'rival_female') return ART.avatar('rival_navy');
  return ART.avatar(skin);
}
