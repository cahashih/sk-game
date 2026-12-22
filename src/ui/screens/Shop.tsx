import { ArrowRight, Check, Lock, Sparkles, TrendingUp } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { soundEngine } from '../../audio/SoundEngine';
import { EQUIPMENT_CATALOG, GEAR_SLOTS, getEquipmentById } from '../../config/equipment';
import { compareEvskRanks, EVSK_RANKS } from '../../config/evsk';
import { IAP_PRODUCT_LIST, REWARDED_PLACEMENT_LIST } from '../../config/shop';
import { t } from '../../i18n';
import { useGameStore } from '../../store/gameStore';
import type { EquipmentItemConfig, GearSlot, IapProductId, RewardedPlacementId } from '../../types/domain';
import { ART } from '../art';
import { click } from '../click';
import { ArtIcon } from '../components/ArtIcon';
import { gearPercent, mainBenefit } from '../components/GearComparison';
import { ScreenFrame } from '../components/ScreenFrame';

export interface ShopProps {
  initialSlot?: GearSlot | 'all';
  onOpenWorkshop?: (slot?: GearSlot) => void;
  onBack?: () => void;
  showBack?: boolean;
  onOpenCareer?: () => void;
  onOpenEvsk?: () => void;
}

type ShopSection = 'all' | 'gear' | 'packs';

const noop = () => {};

const REWARDED_ICONS: Record<RewardedPlacementId, string> = {
  emergency_sharpen: ART.sharpeningStone,
  double_coins: ART.icon('coins'),
  instant_recovery: ART.icon('energy'),
  false_start_retry: ART.icon('stopwatch'),
};

const IAP_ICONS: Record<IapProductId, string> = {
  no_ads: ART.vipPass,
  junior_pro_pack: ART.gear('suit_t3_national_aero'),
  second_coach_slot: ART.icon('coaches'),
  gold_clap_blades: ART.gear('blades_t4_gold_clap'),
  aero_pro_suit: ART.gear('suit_t4_aero_pro'),
};

const SLOT_TAB_KEY: Record<GearSlot, string> = {
  blades: 'workshop.tabBlades',
  boots: 'workshop.tabBoots',
  suit: 'workshop.tabSuit',
  visor: 'workshop.tabVisor',
};

const STAT_KEYS: ReadonlyArray<readonly [keyof EquipmentItemConfig, string]> = [
  ['pushBonus', 'modPush'],
  ['glideBonus', 'modGlide'],
  ['curveGripBonus', 'modGrip'],
  ['aeroBonus', 'modAero'],
];

/** Kinetic Sport Pro Shop: gear store (left root tab), IAP packs, and rewarded bonuses. */
export function Shop({
  initialSlot = 'all',
  onOpenWorkshop,
  onBack,
  showBack = true,
  onOpenCareer,
  onOpenEvsk,
}: ShopProps) {
  const career = useGameStore((s) => s.career);
  const buyEquipment = useGameStore((s) => s.buyEquipment);
  const equipEquipment = useGameStore((s) => s.equipEquipment);
  const claimRewarded = useGameStore((s) => s.claimRewarded);
  const purchaseIap = useGameStore((s) => s.purchaseIap);

  const [sectionFilter, setSectionFilter] = useState<ShopSection>('all');
  const [slotFilter, setSlotFilter] = useState<GearSlot | 'all'>(initialSlot);

  useEffect(() => {
    setSlotFilter(initialSlot);
    if (initialSlot !== 'all') {
      setSectionFilter('gear');
    }
  }, [initialSlot]);

  const lang = career.lang;

  const isIapOwned = (productId: IapProductId): boolean => {
    if (productId === 'no_ads') return career.noAdsOwned;
    if (productId === 'second_coach_slot') return career.secondCoachSlotUnlocked;
    if (productId === 'gold_clap_blades') return career.ownedGearIds.includes('blades_t4_gold_clap');
    if (productId === 'aero_pro_suit') return career.ownedGearIds.includes('suit_t4_aero_pro');
    if (productId === 'junior_pro_pack') {
      return (
        career.ownedGearIds.includes('boots_t3_carbon_custom') &&
        career.ownedGearIds.includes('suit_t3_national_aero')
      );
    }
    return false;
  };

  const gearItems = useMemo(() => {
    const filtered = EQUIPMENT_CATALOG.filter(
      (item) => item.tier > 1 && (slotFilter === 'all' || item.slot === slotFilter)
    );
    return [...filtered].sort((a, b) => {
      const aOwned = career.ownedGearIds.includes(a.id);
      const bOwned = career.ownedGearIds.includes(b.id);
      const aLock = compareEvskRanks(career.currentRank, a.requiredRank) < 0 && !a.isPremiumCosmetic;
      const bLock = compareEvskRanks(career.currentRank, b.requiredRank) < 0 && !b.isPremiumCosmetic;
      const rankBucket = (owned: boolean, locked: boolean) => (owned ? 2 : locked ? 1 : 0);
      const diff = rankBucket(aOwned, aLock) - rankBucket(bOwned, bLock);
      if (diff !== 0) return diff;
      if (a.tier !== b.tier) return a.tier - b.tier;
      return a.costCoins - b.costCoins;
    });
  }, [career.currentRank, career.ownedGearIds, slotFilter]);

  const totalUnownedGear = EQUIPMENT_CATALOG.filter(
    (item) => item.tier > 1 && !career.ownedGearIds.includes(item.id)
  ).length;

  return (
    <ScreenFrame
      testId="shop-screen"
      background={ART.backgrounds.proShop}
      title={t(lang, 'shop.title')}
      onBack={onBack ?? noop}
      showBack={showBack}
      onOpenCareer={onOpenCareer ?? noop}
      onOpenEvsk={onOpenEvsk ?? noop}
      bodyClassName="shop-body"
      scroll
    >
      <div className="panel shop-nav">
        <div className="shop-sections" role="tablist" aria-label={t(lang, 'shop.title')}>
          {(
            [
              ['all', 'shop.tabAll'],
              ['gear', 'shop.tabGear'],
              ['packs', 'shop.tabPacks'],
            ] as const
          ).map(([id, labelKey]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={sectionFilter === id}
              data-testid={`shop-tab-${id}`}
              className={`filter-pill${sectionFilter === id ? ' is-active' : ''}`}
              onClick={click(() => setSectionFilter(id))}
            >
              {t(lang, labelKey)}
            </button>
          ))}
        </div>

        {sectionFilter !== 'packs' && (
          <div className="shop-slots" role="group" aria-label={t(lang, 'shop.gearTitle')}>
            <button
              type="button"
              data-testid="shop-slot-all"
              className={`filter-pill shop-slot-pill${slotFilter === 'all' ? ' is-active' : ''}`}
              aria-pressed={slotFilter === 'all'}
              onClick={click(() => setSlotFilter('all'))}
            >
              {t(lang, 'shop.allSlots')} ({totalUnownedGear})
            </button>
            {GEAR_SLOTS.map((slot) => {
              const left = EQUIPMENT_CATALOG.filter(
                (i) => i.slot === slot && i.tier > 1 && !career.ownedGearIds.includes(i.id)
              ).length;
              return (
                <button
                  key={slot}
                  type="button"
                  data-testid={`shop-slot-${slot}`}
                  className={`filter-pill shop-slot-pill${slotFilter === slot ? ' is-active' : ''}`}
                  aria-pressed={slotFilter === slot}
                  onClick={click(() => setSlotFilter(slot))}
                >
                  {t(lang, SLOT_TAB_KEY[slot])}
                  {left > 0 && <span className="shop-slot-pill__count tabular-nums">{left}</span>}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {sectionFilter !== 'packs' && (
        <section className="panel shop-panel" data-testid="shop-gear-section">
          <div className="shop-panel__head">
            <h2 className="panel__title">{t(lang, 'shop.gearTitle')}</h2>
            {onOpenWorkshop && (
              <button
                type="button"
                className="gbtn gbtn--glass gbtn--sm shop-to-locker"
                onClick={click(() => onOpenWorkshop(slotFilter === 'all' ? undefined : slotFilter))}
              >
                {t(lang, 'shop.openInStorage')}
                <ArrowRight size={14} />
              </button>
            )}
          </div>
          <div className="shop-gear-grid">
            {gearItems.map((item) => {
              const owned = career.ownedGearIds.includes(item.id);
              const equipped = career.equippedGear[item.slot] === item.id;
              const currentItem = getEquipmentById(career.equippedGear[item.slot]);
              const iapId =
                item.id === 'blades_t4_gold_clap'
                  ? 'gold_clap_blades'
                  : item.id === 'suit_t4_aero_pro'
                    ? 'aero_pro_suit'
                    : null;
              const needsRank =
                compareEvskRanks(career.currentRank, item.requiredRank) < 0 && !iapId;
              const totalBonus =
                item.glideBonus + item.curveGripBonus + item.aeroBonus + item.pushBonus;
              const currentTotal = currentItem
                ? currentItem.glideBonus +
                  currentItem.curveGripBonus +
                  currentItem.aeroBonus +
                  currentItem.pushBonus
                : 0;
              const isUpgrade = !owned && totalBonus > currentTotal;
              const positiveDeltas = currentItem
                ? STAT_KEYS.map(([k, shortKey]) => ({
                    shortKey,
                    diff: (item[k] as number) - (currentItem[k] as number),
                  })).filter((d) => d.diff > 0.0005)
                : [];

              return (
                <article
                  key={item.id}
                  data-testid={`shop-gear-${item.id}`}
                  className={`shop-card shop-gear-card gear-card--t${item.tier}${
                    owned ? ' is-owned' : ''
                  }${equipped ? ' is-equipped' : ''}`}
                >
                  <div className="shop-card__meta">
                    <span className="shop-slot-tag">{t(lang, SLOT_TAB_KEY[item.slot])}</span>
                    {isUpgrade && (
                      <span className="shop-upgrade-tag">
                        <TrendingUp size={11} />
                        {t(lang, 'shop.betterThanEquipped')}
                      </span>
                    )}
                    {owned && !equipped && (
                      <span className="shop-owned-tag">{t(lang, 'shop.inStorage')}</span>
                    )}
                  </div>
                  <div className="shop-card__art">
                    <span className="shop-card__halo gear-card__halo" aria-hidden="true" />
                    <ArtIcon
                      src={ART.gear(item.id)}
                      alt=""
                      className={`shop-card__icon gear-card__art--${item.slot}`}
                    />
                  </div>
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
                  <div className="shop-card__name">{t(lang, item.nameKey)}</div>
                  <div className="gear-card__mods tabular-nums">{mainBenefit(item, lang)}</div>
                  {positiveDeltas.length > 0 && !equipped && (
                    <div className="shop-card__deltas tabular-nums">
                      {positiveDeltas.slice(0, 2).map((d) => (
                        <span key={d.shortKey} className="shop-delta-chip">
                          ↑ +{gearPercent(d.diff, lang)} {t(lang, `workshop.${d.shortKey}`)}
                        </span>
                      ))}
                    </div>
                  )}
                  {needsRank && !owned && (
                    <div className="gear-card__rank">
                      {t(lang, 'workshop.requiredRank', {
                        rank: t(lang, EVSK_RANKS[item.requiredRank].shortKey),
                      })}
                    </div>
                  )}
                  <div className="shop-card__actions">
                    {equipped ? (
                      <button
                        type="button"
                        className="gbtn gbtn--green gbtn--sm shop-card__action"
                        disabled
                      >
                        <Check strokeWidth={3.2} />
                        {t(lang, 'common.equipped')}
                      </button>
                    ) : owned ? (
                      <>
                        <button
                          type="button"
                          data-testid={`equip-gear-${item.id}`}
                          className="gbtn gbtn--sm shop-card__action"
                          onClick={() => {
                            soundEngine.unlock();
                            soundEngine.playUiClick();
                            equipEquipment(item.id);
                          }}
                        >
                          {t(lang, 'common.equip')}
                        </button>
                        {onOpenWorkshop && (
                          <button
                            type="button"
                            className="gbtn gbtn--glass gbtn--sm shop-card__action"
                            onClick={click(() => onOpenWorkshop(item.slot))}
                          >
                            {t(lang, 'shop.openInStorage')}
                          </button>
                        )}
                      </>
                    ) : item.isPremiumCosmetic && iapId ? (
                      <button
                        type="button"
                        data-testid={`buy-gear-${item.id}`}
                        className="gbtn gbtn--gold gbtn--sm shop-card__action"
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
                        aria-label={`${t(lang, item.nameKey)} · ${item.costCoins}`}
                        className="gbtn gbtn--sm shop-card__action"
                        disabled={needsRank || career.coins < item.costCoins}
                        onClick={() => {
                          soundEngine.unlock();
                          const res = buyEquipment(item.id);
                          if (res.ok) soundEngine.playUiConfirm();
                        }}
                      >
                        {needsRank && <Lock size={14} />}
                        <ArtIcon src={ART.icon('coins')} alt="" className="gbtn__art" />
                        <span className="tabular-nums">{item.costCoins}</span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {sectionFilter !== 'gear' && (
        <>
          <section className="panel shop-panel">
            <h2 className="panel__title">{t(lang, 'shop.iapTitle')}</h2>
            <div className="shop-grid shop-grid--iap">
              {IAP_PRODUCT_LIST.map((prod) => {
                const owned = isIapOwned(prod.id);
                return (
                  <article
                    key={prod.id}
                    className={`shop-card${owned ? ' is-owned' : ''}`}
                    data-testid={`shop-iap-${prod.id}`}
                  >
                    <div className="shop-card__art">
                      <span className="shop-card__halo" aria-hidden="true" />
                      <ArtIcon src={IAP_ICONS[prod.id]} alt="" className="shop-card__icon" />
                    </div>
                    <div className="shop-card__name">{t(lang, prod.nameKey)}</div>
                    <p className="shop-card__desc">{t(lang, prod.descKey)}</p>
                    <button
                      type="button"
                      data-testid={`buy-iap-${prod.id}`}
                      className={`gbtn gbtn--md shop-card__action${owned ? ' gbtn--green' : ' gbtn--gold'}`}
                      disabled={owned}
                      onClick={() => {
                        soundEngine.unlock();
                        void purchaseIap(prod.id);
                      }}
                    >
                      {owned && <Check strokeWidth={3.4} />}
                      {owned
                        ? t(lang, 'shop.purchased')
                        : `${t(lang, 'shop.buyIap')} · ${t(lang, prod.priceLabelKey)}`}
                    </button>
                  </article>
                );
              })}
            </div>
          </section>

          <section className="panel shop-panel">
            <h2 className="panel__title panel__title--gold">{t(lang, 'shop.rewardedTitle')}</h2>
            <div className="shop-grid">
              {REWARDED_PLACEMENT_LIST.map((rew) => (
                <article key={rew.id} className="shop-card" data-testid={`shop-rew-${rew.id}`}>
                  <div className="shop-card__art">
                    <span className="shop-card__halo" aria-hidden="true" />
                    <ArtIcon src={REWARDED_ICONS[rew.id]} alt="" className="shop-card__icon" />
                  </div>
                  <div className="shop-card__name">{t(lang, rew.nameKey)}</div>
                  <p className="shop-card__desc">{t(lang, rew.descKey)}</p>
                  <button
                    type="button"
                    data-testid={
                      rew.id === 'double_coins' ? 'btn-rewarded-coins' : `btn-rewarded-${rew.id}`
                    }
                    className="gbtn gbtn--gold gbtn--md shop-card__action"
                    onClick={() => {
                      soundEngine.unlock();
                      void claimRewarded(rew.id);
                    }}
                  >
                    <Sparkles strokeWidth={3} />
                    {t(lang, 'shop.watchAd')}
                  </button>
                </article>
              ))}
            </div>
          </section>
        </>
      )}
    </ScreenFrame>
  );
}
