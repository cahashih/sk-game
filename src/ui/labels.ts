import type { SupportedLang } from '@yandex-sdk';
import { t } from '../i18n';
import type { DistanceId } from '../types/domain';

/** Compact distance caption for tiles. */
export function distanceTileLabel(lang: SupportedLang, id: DistanceId): string {
  if (id === 'mass_start' || id === 'team_pursuit') {
    return t(lang, `distances.${id}_short`);
  }
  return `${id.replace('m', '')}${t(lang, 'common.metersShort')}`;
}
