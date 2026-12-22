import type { CareerState } from '../types/domain';
import { KITS, type Kit } from './skatingKits';

const SUITS: Readonly<Partial<Record<string, Kit>>> = {
  suit_t2_flash: {
    suit: '#531966',
    shade: '#311038',
    shine: '#a344da',
    yoke: '#ff5969',
    trim: '#bf5dff',
    boot: '#120a28',
  },
  suit_t3_tide: {
    suit: '#095465',
    shade: '#092d38',
    shine: '#86ffec',
    yoke: '#f5fcff',
    trim: '#4eeabb',
    boot: '#143444',
  },
  suit_t2_windshell: {
    suit: '#e8f1fb',
    shade: '#8ea8c9',
    shine: '#ffffff',
    yoke: '#f5fbff',
    trim: '#1967c2',
    boot: '#143059',
  },
  suit_t3_national_aero: {
    suit: '#f1f3fc',
    shade: '#889ec4',
    shine: '#ffffff',
    yoke: '#c71539',
    trim: '#1849b5',
    boot: '#e9f4ff',
  },
};

// Style IDs select panels in the shader. Equipment tiers determine the stars only.
const BOOT_STYLES: Readonly<Partial<Record<string, number>>> = {
  boots_t1_club: 1,
  boots_t2_thermo: 2,
  boots_t3_carbon_custom: 3,
  boots_t2_arc: 4,
  boots_t3_drive: 5,
  boots_t3_flow: 6,
};

export interface HeroBootPalette {
  shell: string;
  highlight: string;
  stripe: string;
  laces?: string;
  lightShell?: boolean;
  vividShell?: boolean;
}

const HERO_BOOTS: Readonly<Partial<Record<string, HeroBootPalette>>> = {
  boots_t2_thermo: {
    shell: '#16171d',
    highlight: '#494d5c',
    stripe: '#f2c33d',
    laces: '#e8b948',
  },
  boots_t3_carbon_custom: {
    shell: '#142654',
    highlight: '#3b5fa8',
    stripe: '#98c4eb',
    laces: '#d62839',
    vividShell: true,
  },
  boots_t2_arc: {
    shell: '#12389c',
    highlight: '#3b7cff',
    stripe: '#eef4ff',
    vividShell: true,
  },
  boots_t3_drive: {
    shell: '#7e0f1c',
    highlight: '#d92838',
    stripe: '#222630',
    laces: '#1c1f28',
    vividShell: true,
  },
  boots_t3_flow: {
    shell: '#d6e2ec',
    highlight: '#ffffff',
    stripe: '#0fa08e',
    lightShell: true,
  },
};

const BLADE_COLORS: Readonly<Partial<Record<string, number>>> = {
  blades_t1_steel: 0xcd892d,
  blades_t2_viking: 0xc82636,
  blades_t3_carbon_clap: 0x2176d2,
  blades_t4_gold_clap: 0xf2b730,
  blades_t2_glide: 0x28c7b8,
  blades_t3_turn: 0x8e44ef,
};
const LENS_COLORS: Readonly<Partial<Record<string, number>>> = {
  visor_t2_amber: 0xff9f14,
  visor_t2_ice: 0x28e4ff,
  visor_t3_prism: 0xd43ecc,
  visor_t3_pro_shield: 0xff5132,
  visor_t2_tinted_cutproof: 0x738bff,
};

export function resolveEquipmentLook(parts: CareerState['equippedGear']) {
  return {
    suit: SUITS[parts.suit],
    bootStyle: BOOT_STYLES[parts.boots] ?? 0,
    rail: BLADE_COLORS[parts.blades],
    lens: LENS_COLORS[parts.visor],
  };
}
export type EquipmentLook = ReturnType<typeof resolveEquipmentLook>;

export interface HeroEquipmentLook {
  suitKit: Kit | null;
  boot: HeroBootPalette | null;
  rail: number | null;
  lens: number | null;
}

/** Resolves visual palettes for the 2D Style C hero cutouts (Hub & Results). */
export function resolveHeroEquipmentLook(parts: CareerState['equippedGear']): HeroEquipmentLook {
  const suitKit =
    parts.suit === 'suit_t4_aero_pro' ? KITS.gold_pro : (SUITS[parts.suit] ?? null);
  const boot = HERO_BOOTS[parts.boots] ?? null;
  const rail = parts.blades === 'blades_t1_steel' ? null : (BLADE_COLORS[parts.blades] ?? null);
  const lens = LENS_COLORS[parts.visor] ?? null;
  return { suitKit, boot, rail, lens };
}
