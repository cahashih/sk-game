import { ArrowRight, Lock, ShoppingBag } from 'lucide-react';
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
  mode = 'inventory',
  moreInShopCount = 0,
  onOpenShop,
  onOpenWorkshop,
}: {
  slotItems: readonly EquipmentItemConfig[];
  activeSlot: GearSlot;
  previewId: string;
  onPreview: (id: string) => void;
  setPreviewId: (id: string) => void;
  mode?: 'inventory' | 'shop';
  moreInShopCount?: number;
  onOpenShop?: (slot: GearSlot) => void;
  onOpenWorkshop?: (slot: GearSlot) => void;
}) {
  const career = useGameStore((s) => s.career);
  const buyEquipment = useGameStore((s) => s.buyEquipment);
  const equipEquipment = useGameStore((s) => s.equipEquipment);
  const purchaseIap = useGameStore((s) => s.purchaseIap);
  const lang = career.lang;
  const visibleItems =
    mode === 'inventory'
      ? slotItems.filter((item) => career.ownedGearIds.includes(item.id))
      : slotItems;

  return (
    <div className="gear-grid">
      {visibleItems.map((item) => {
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
            className={`gear-card gear-card--t${item.tier}${equipped ? ' is-equipped' : ''}${
              selected ? ' is-selected' : ''
            }`}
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

            {mode === 'shop' && needsRank && !owned && !iapId && (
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
              <div className="gear-card__action-row">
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
                {mode === 'shop' && onOpenWorkshop && (
                  <button
                    type="button"
                    className="gbtn gbtn--glass gbtn--sm gear-card__mini-link"
                    onClick={click(() => onOpenWorkshop(item.slot))}
                  >
                    {t(lang, 'shop.openInStorage')}
                  </button>
                )}
              </div>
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

      {mode === 'inventory' && moreInShopCount > 0 && onOpenShop && (
        <article
          className="gear-card gear-card--shop-cta"
          data-testid="workshop-goto-shop"
        >
          <div className="gear-card__shop-icon" aria-hidden="true">
            <ShoppingBag size={30} strokeWidth={2.4} />
          </div>
          <div className="gear-card__name">
            {t(lang, 'workshop.moreInShop', { count: moreInShopCount })}
          </div>
          <div className="gear-card__mods">{t(lang, 'workshop.onlyOwnedHint')}</div>
          <button
            type="button"
            className="gbtn gbtn--gold gbtn--sm gear-card__action"
            onClick={click(() => onOpenShop(activeSlot))}
          >
            {t(lang, 'workshop.openShopForSlot')}
            <ArrowRight size={14} />
          </button>
        </article>
      )}
    </div>
  );
}
