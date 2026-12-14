import { Check, Sparkles } from 'lucide-react';
import { IAP_PRODUCT_LIST, REWARDED_PLACEMENT_LIST } from '../../config/shop';
import { soundEngine } from '../../audio/SoundEngine';
import { t } from '../../i18n';
import { useGameStore } from '../../store/gameStore';
import type { IapProductId, RewardedPlacementId } from '../../types/domain';
import { ART } from '../art';
import { ArtIcon } from '../components/ArtIcon';
import { ScreenFrame } from '../components/ScreenFrame';

export interface ShopProps {
  onBack?: () => void;
  onOpenCareer?: () => void;
  onOpenEvsk?: () => void;
}

const noop = () => {};

const REWARDED_ICONS: Record<RewardedPlacementId, string> = {
  emergency_sharpen: ART.sharpeningStone,
  double_coins: ART.icon('coins'),
  instant_recovery: ART.icon('energy'),
  false_start_retry: ART.icon('stopwatch'),
};

const IAP_ICONS: Record<IapProductId, string> = {
  no_ads: ART.vipPass,
  junior_pro_pack: ART.icon('coins'),
  second_coach_slot: ART.icon('coaches'),
  gold_clap_blades: ART.gear('blades_t4_gold_clap'),
  aero_pro_suit: ART.gear('suit_t4_aero_pro'),
};

/** Winter pro shop: rewarded bonuses and the glossy IAP shelf. */
export function Shop({ onBack, onOpenCareer, onOpenEvsk }: ShopProps) {
  const career = useGameStore((s) => s.career);
  const claimRewarded = useGameStore((s) => s.claimRewarded);
  const purchaseIap = useGameStore((s) => s.purchaseIap);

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

  return (
    <ScreenFrame
      testId="shop-screen"
      background={ART.backgrounds.proShop}
      title={t(lang, 'shop.title')}
      onBack={onBack ?? noop}
      onOpenCareer={onOpenCareer ?? noop}
      onOpenEvsk={onOpenEvsk ?? noop}
      bodyClassName="shop-body"
      scroll
    >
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
                data-testid={rew.id === 'double_coins' ? 'btn-rewarded-coins' : `btn-rewarded-${rew.id}`}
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

      <section className="panel shop-panel">
        <h2 className="panel__title">{t(lang, 'shop.iapTitle')}</h2>
        <div className="shop-grid shop-grid--iap">
          {IAP_PRODUCT_LIST.map((prod) => {
            const owned = isIapOwned(prod.id);
            return (
              <article key={prod.id} className={`shop-card${owned ? ' is-owned' : ''}`} data-testid={`shop-iap-${prod.id}`}>
                <div className="shop-card__art">
                  <span className="shop-card__halo" aria-hidden="true" />
                  <ArtIcon src={IAP_ICONS[prod.id]} alt="" className="shop-card__icon" />
                  <span className="chip chip--gold shop-card__price tabular-nums">
                    <ArtIcon src={ART.icon('coins')} alt="" className="chip__art" />
                    {t(lang, prod.priceLabelKey)}
                  </span>
                </div>
                <div className="shop-card__name">{t(lang, prod.nameKey)}</div>
                <p className="shop-card__desc">{t(lang, prod.descKey)}</p>
                <button
                  type="button"
                  data-testid={`buy-iap-${prod.id}`}
                  className={`gbtn gbtn--md shop-card__action${owned ? ' gbtn--green' : ''}`}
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
    </ScreenFrame>
  );
}
