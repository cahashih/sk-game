import { Lock } from 'lucide-react';
import { soundEngine } from '../../audio/SoundEngine';
import { compareEvskRanks, EVSK_RANKS } from '../../config/evsk';
import { t } from '../../i18n';
import { useGameStore } from '../../store/gameStore';
import type { EquipmentItemConfig, GearSlot } from '../../types/domain';
import { ART } from '../art';
import { click } from '../click';
import { ArtIcon } from './ArtIcon';
import { mainBenefit } from './GearComparison';

export function GearGrid({
  slotItems,
  activeSlot,
  previewId,
  onPreview,
  setPreviewId,
}: {
  slotItems: readonly EquipmentItemConfig[];
  activeSlot: GearSlot;
  previewId: string;
  onPreview: (id: string) => void;
  setPreviewId: (id: string) => void;
}) {
  const career = useGameStore((s) => s.career);
  const buyEquipment = useGameStore((s) => s.buyEquipment);
  const equipEquipment = useGameStore((s) => s.equipEquipment);
  const purchaseIap = useGameStore((s) => s.purchaseIap);
  const lang = career.lang;
  return (
    <div className="gear-grid">
      {slotItems.map((item) => {
        const owned = career.ownedGearIds.includes(item.id);
        const equipped = career.equippedGear[item.slot] === item.id;
        const needsRank = compareEvskRanks(career.currentRank, item.requiredRank) < 0;
        const selected = previewId === item.id;
        const iapId =
          item.id === 'blades_t4_gold_clap'
            ? 'gold_clap_blades'
            : item.id === 'suit_t4_aero_pro'
              ? 'aero_pro_suit'
              : null;
        return (
          <article
            key={item.id}
            id={`gear-${item.id}`}
            data-testid={`gear-item-${item.id}`}
            className={`gear-card${equipped ? ' is-equipped' : ''}${selected ? ' is-selected' : ''}`}
          >
            <button
              type="button"
              className="gear-card__preview"
              data-testid={`preview-gear-${item.id}`}
              aria-label={t(lang, item.nameKey)}
              aria-pressed={selected}
              onClick={click(() => onPreview(item.id))}
            >
              <span className="gear-card__halo" aria-hidden="true" />
              <ArtIcon
                src={ART.gear(item.id)}
                alt=""
                className={`gear-card__art gear-card__art--${activeSlot}`}
              />
            </button>

            <div className="gear-card__stars" aria-label={`${item.tier}/4`}>
              {Array.from({ length: 4 }, (_, idx) => (
                <span
                  key={idx}
                  className={`gear-star${idx < item.tier ? ' is-on' : ''}`}
                  aria-hidden="true"
                >
                  <svg viewBox="0 0 24 24">
                    <path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4 6.1 20.5l1.2-6.5L2.5 9.4l6.6-.9z" />
                  </svg>
                </span>
              ))}
            </div>

            <div className="gear-card__name">{t(lang, item.nameKey)}</div>

            <div className="gear-card__mods tabular-nums">{mainBenefit(item, lang)}</div>

            {needsRank && !owned && !iapId && (
              <div className="gear-card__rank">
                {t(lang, 'workshop.requiredRank', {
                  rank: t(lang, EVSK_RANKS[item.requiredRank].shortKey),
                })}
              </div>
            )}

            {equipped ? (
              <button
                type="button"
                className="gbtn gbtn--green gbtn--sm gear-card__action"
                disabled
              >
                {t(lang, 'common.equipped')}
              </button>
            ) : owned ? (
              <button
                type="button"
                data-testid={`equip-gear-${item.id}`}
                className="gbtn gbtn--sm gear-card__action"
                onClick={() => {
                  soundEngine.unlock();
                  soundEngine.playUiClick();
                  equipEquipment(item.id);
                  setPreviewId(item.id);
                }}
              >
                {t(lang, 'common.equip')}
              </button>
            ) : item.isPremiumCosmetic && iapId ? (
              <button
                type="button"
                data-testid={`buy-gear-${item.id}`}
                className="gbtn gbtn--gold gbtn--sm gear-card__action"
                onClick={() => {
                  soundEngine.unlock();
                  void purchaseIap(iapId);
                }}
              >
                <Lock strokeWidth={3} />
                {t(lang, 'shop.buyIap')}
              </button>
            ) : (
              <button
                type="button"
                data-testid={`buy-gear-${item.id}`}
                aria-label={t(lang, item.nameKey) + ' · ' + item.costCoins}
                className="gbtn gbtn--sm gear-card__action"
                disabled={needsRank || career.coins < item.costCoins}
                onClick={() => {
                  soundEngine.unlock();
                  const res = buyEquipment(item.id);
                  if (res.ok) {
                    setPreviewId(item.id);
                    soundEngine.playUiConfirm();
                  }
                }}
              >
                {needsRank && <Lock size={14} />}
                <ArtIcon src={ART.icon('coins')} alt="" className="gbtn__art" />
                <span className="tabular-nums">{item.costCoins}</span>
              </button>
            )}
          </article>
        );
      })}
    </div>
  );
}
