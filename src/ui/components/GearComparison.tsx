import type { SupportedLang } from '@yandex-sdk';
import { ArrowRight, ShoppingBag } from 'lucide-react';
import { ART } from '../art';
import { click } from '../click';
import { t } from '../../i18n';
import type { EquipmentItemConfig } from '../../types/domain';

const stats = [
  ['pushBonus', 'statPush', 'modPush'],
  ['glideBonus', 'statGlide', 'modGlide'],
  ['curveGripBonus', 'statGrip', 'modGrip'],
  ['aeroBonus', 'statAero', 'modAero'],
] as const;

export function gearPercent(value: number, lang: SupportedLang): string {
  const number = String(Math.round(value * 1000) / 10);
  const local = lang === 'en' ? number : number.replace('.', ',');
  return lang === 'tr' ? '%' + local : local + '%';
}

export function mainBenefit(item: EquipmentItemConfig, lang: SupportedLang) {
  const [key, , short] = stats.reduce((best, next) =>
    item[next[0]] > item[best[0]] ? next : best
  );
  if (!item[key]) return t(lang, 'workshop.baseGear');
  return '+' + gearPercent(item[key], lang) + ' ' + t(lang, 'workshop.' + short);
}

/** Compare the same slot. Everything else in the loadout is held constant. */
export function GearComparison({
  current,
  model,
  next,
  onCompare,
  lang,
  hasAlternatives = true,
  onOpenShop,
}: {
  current: EquipmentItemConfig;
  model: EquipmentItemConfig;
  next: EquipmentItemConfig;
  onCompare: () => void;
  lang: SupportedLang;
  hasAlternatives?: boolean;
  onOpenShop?: () => void;
}) {
  const trying = model.id !== current.id;
  const canCompareOwned = hasAlternatives && next.id !== current.id;
  return (
    <section className="gear-comparison" data-testid="gear-comparison" aria-live="polite">
      <header>
        {trying && (
          <button
            type="button"
            className="gear-return"
            data-testid="gear-return"
            aria-controls={`gear-${model.id}`}
            onClick={click(() =>
              document
                .getElementById('gear-' + model.id)
                ?.scrollIntoView({ block: 'center', behavior: 'instant' })
            )}
          >
            {t(lang, 'workshop.toCard')} ↓
          </button>
        )}
        <small>{t(lang, trying ? 'workshop.preview' : 'common.equipped')}</small>
        <strong>{t(lang, model.nameKey)}</strong>
      </header>
      <p>{t(lang, model.descKey)}</p>
      {!trying ? (
        canCompareOwned ? (
          <button
            type="button"
            className="gear-suggest"
            data-testid="gear-compare-next"
            onClick={click(onCompare)}
          >
            <img src={ART.gear(next.id)} alt="" draggable={false} />
            <span>
              <small>{t(lang, 'workshop.compare')}</small>
              <strong>{t(lang, next.nameKey)}</strong>
              <span>{mainBenefit(next, lang)}</span>
            </span>
            <ArrowRight size={19} />
          </button>
        ) : (
          <div className="gear-solo-summary">
            <div className="gear-compare-grid">
              {stats.map(([key, label]) => (
                <div key={key} className="gear-compare-row gear-compare-row--solo" data-stat={key}>
                  <span>{t(lang, 'workshop.' + label)}</span>
                  <b className="tabular-nums">{gearPercent(current[key], lang)}</b>
                </div>
              ))}
            </div>
            {onOpenShop && (
              <button
                type="button"
                className="gbtn gbtn--gold gbtn--sm gear-solo-cta"
                onClick={click(onOpenShop)}
              >
                <ShoppingBag size={15} />
                {t(lang, 'workshop.openShopForSlot')}
                <ArrowRight size={15} />
              </button>
            )}
          </div>
        )
      ) : (
        <div className="gear-compare-grid">
          <div className="gear-compare-row gear-compare-head">
            <span />
            <span>{t(lang, 'workshop.yourItem')}</span>
            <span>{t(lang, 'workshop.previewItem')}</span>
          </div>
          {stats.map(([key, label]) => {
            const before = current[key],
              after = model[key];
            const status = after > before ? 'gain' : after < before ? 'loss' : 'same';
            return (
              <div key={key} className={'gear-compare-row ' + status} data-stat={key}>
                <span>{t(lang, 'workshop.' + label)}</span>
                <span className="tabular-nums">{gearPercent(before, lang)}</span>
                <b className="tabular-nums">
                  {status === 'gain' ? '↑ ' : status === 'loss' ? '↓ ' : ''}
                  {gearPercent(after, lang)}
                </b>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
