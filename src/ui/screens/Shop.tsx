import { Check, ShoppingBag, Sparkles } from 'lucide-react';
import { IAP_PRODUCT_LIST, REWARDED_PLACEMENT_LIST } from '../../config/shop';
import { soundEngine } from '../../audio/SoundEngine';
import { t } from '../../i18n';
import { useGameStore } from '../../store/gameStore';

export function Shop() {
  const career = useGameStore((s) => s.career);
  const claimRewarded = useGameStore((s) => s.claimRewarded);
  const purchaseIap = useGameStore((s) => s.purchaseIap);

  const lang = career.lang;

  const isIapOwned = (productId: (typeof IAP_PRODUCT_LIST)[number]['id']): boolean => {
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
    <div className="page-container">
      <section className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 800 }}>
          <ShoppingBag size={18} color="#38bdf8" style={{ verticalAlign: 'middle', marginRight: '6px' }} />
          {t(lang, 'shop.title')}
        </h1>

        <h2 style={{ margin: '4px 0 0', fontSize: '15px', fontWeight: 800, color: '#fde68a' }}>
          {t(lang, 'shop.rewardedTitle')}
        </h2>
        <div className="grid-2">
          {REWARDED_PLACEMENT_LIST.map((rew) => (
            <article
              key={rew.id}
              data-testid={`shop-rew-${rew.id}`}
              style={{
                padding: '10px',
                borderRadius: '10px',
                background: 'rgba(6, 13, 24, 0.72)',
                border: '1px solid rgba(251, 191, 36, 0.35)',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
              }}
            >
              <strong style={{ fontSize: '14px' }}>{t(lang, rew.nameKey)}</strong>
              <p style={{ margin: 0, fontSize: '12px', color: '#cbd5e1' }}>{t(lang, rew.descKey)}</p>
              <button
                type="button"
                data-testid={rew.id === 'double_coins' ? 'btn-rewarded-coins' : `btn-rewarded-${rew.id}`}
                className="btn-amber"
                style={{ marginTop: 'auto' }}
                onClick={() => {
                  soundEngine.unlock();
                  void claimRewarded(rew.id);
                }}
              >
                <Sparkles size={14} />
                {t(lang, 'shop.watchAd')}
              </button>
            </article>
          ))}
        </div>
      </section>

      <section className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#7dd3fc' }}>
          {t(lang, 'shop.iapTitle')}
        </h2>
        <div className="grid-auto">
          {IAP_PRODUCT_LIST.map((prod) => {
            const owned = isIapOwned(prod.id);
            return (
              <article
                key={prod.id}
                data-testid={`shop-iap-${prod.id}`}
                style={{
                  padding: '12px',
                  borderRadius: '10px',
                  background: 'rgba(6, 13, 24, 0.72)',
                  border: `1px solid ${owned ? '#4ade80' : 'rgba(56, 189, 248, 0.3)'}`,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                  <strong style={{ fontSize: '14px' }}>{t(lang, prod.nameKey)}</strong>
                  <span className="badge-pill tabular-nums" style={{ background: 'rgba(8, 47, 73, 0.9)', color: '#7dd3fc' }}>
                    {t(lang, prod.priceLabelKey)}
                  </span>
                </div>
                <p style={{ margin: 0, fontSize: '12px', color: '#cbd5e1' }}>{t(lang, prod.descKey)}</p>
                <button
                  type="button"
                  data-testid={`buy-iap-${prod.id}`}
                  className={owned ? 'btn-primary' : 'btn-cyan'}
                  style={{ marginTop: 'auto' }}
                  disabled={owned}
                  onClick={() => {
                    soundEngine.unlock();
                    void purchaseIap(prod.id);
                  }}
                >
                  {owned && <Check size={14} />}
                  {owned ? t(lang, 'shop.purchased') : `${t(lang, 'shop.buyIap')} (${t(lang, prod.priceLabelKey)})`}
                </button>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
