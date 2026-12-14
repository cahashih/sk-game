import type { SkaterSkinId } from '../types/domain';
export interface Kit {
  suit: string;
  shade: string;
  shine: string;
  yoke: string;
  trim: string;
  boot: string;
}
const red = {
  suit: '#d72230',
  shade: '#800f28',
  shine: '#ff6861',
  yoke: '#f6fbff',
  trim: '#2457ad',
  boot: '#f5fcff',
};
const navy = {
  suit: '#1e3560',
  shade: '#111933',
  shine: '#4b78ad',
  yoke: '#ffc843',
  trim: '#4ed2ef',
  boot: '#16213b',
};
export const KITS: Record<SkaterSkinId, Kit> = {
  player: red,
  female: red,
  rival: navy,
  rival_female: navy,
  gold_pro: {
    suit: '#242433',
    shade: '#100f17',
    shine: '#5b5051',
    yoke: '#ffd661',
    trim: '#dc2833',
    boot: '#181825',
  },
  rival_canada: {
    suit: '#383844',
    shade: '#101320',
    shine: '#67687a',
    yoke: '#ed343a',
    trim: '#fff',
    boot: '#202132',
  },
  rival_orange: {
    suit: '#ef5b09',
    shade: '#ab310c',
    shine: '#ffab3d',
    yoke: '#fff',
    trim: '#252635',
    boot: '#20202b',
  },
  rival_japan: {
    suit: '#f4f3ec',
    shade: '#97a2b3',
    shine: '#fff',
    yoke: '#b92030',
    trim: '#f9ba49',
    boot: '#f4f6fb',
  },
  rival_iceblue: {
    suit: '#69b8ec',
    shade: '#2253a1',
    shine: '#acf2ff',
    yoke: '#fff',
    trim: '#377ac8',
    boot: '#edf8ff',
  },
};
