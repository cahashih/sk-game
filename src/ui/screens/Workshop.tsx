import { Check, Lock, Sparkles, Wrench } from 'lucide-react';
import {
  BEND_TUNE_COST_COINS,
  BLADE_BEND_PRESETS,
  EQUIPMENT_ITEMS,
  GEAR_SLOTS,
  SHARPEN_COST_COINS,
} from '../../config/equipment';
import { EVSK_RANKS } from '../../config/evsk';
import { getStadiumById } from '../../config/stadiums';
import { soundEngine } from '../../audio/SoundEngine';
import { t } from '../../i18n';
import { isBladeBendMatched, isBladeTuningFree } from '../../meta/careerLogic';
import { useGameStore } from '../../store/gameStore';
import type { BladeBendPreset, GearSlot } from '../../types/domain';

const SLOT_LABEL_KEY: Record<GearSlot, string> = {
  blades: 'workshop.slotBlades',
  boots: 'workshop.slotBoots',
  suit: 'workshop.slotSuit',
  visor: 'workshop.slotVisor',
};

export function Workshop() {
  const career = useGameStore((s) => s.career);
  const sharpenBlades = useGameStore((s) => s.sharpenBlades);
  const tuneBladeBend = useGameStore((s) => s.tuneBladeBend);
  const buyEquipment = useGameStore((s) => s.buyEquipment);
  const equipEquipment = useGameStore((s) => s.equipEquipment);
  const claimRewarded = useGameStore((s) => s.claimRewarded);
  const purchaseIap = useGameStore((s) => s.purchaseIap);

  const lang = career.lang;
  const stadium = getStadiumById(career.selectedStadiumId);
  const matched = isBladeBendMatched(career.bladeBend, stadium);
  const freeTuning = isBladeTuningFree(career);

  return (
    <div className="page-container">
      <section className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 800 }}>{t(lang, 'workshop.title')}</h1>

        <div className="grid-2">
          <div
            style={{
              padding: '12px',
              borderRadius: '10px',
              background: 'rgba(6, 13, 24, 0.72)',
              border: '1px solid rgba(56, 189, 248, 0.25)',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 800, fontSize: '14px' }}>{t(lang, 'workshop.sharpness')}</span>
              <span
                data-testid="blade-sharpness-value"
                className="tabular-nums"
                style={{ fontWeight: 900, fontSize: '18px', color: career.bladeSharpnessPct >= 80 ? '#4ade80' : '#fbbf24' }}
              >
                {Math.round(career.bladeSharpnessPct)}%
              </span>
            </div>

            <div className="progress-track">
              <div
                className="progress-fill"
                style={{
                  width: `${Math.round(career.bladeSharpnessPct)}%`,
                  background: career.bladeSharpnessPct >= 80 ? '#22c55e' : '#f59e0b',
                }}
              />
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              <button
                type="button"
                data-testid="btn-sharpen-blades"
                className="btn-cyan"
                onClick={() => {
                  soundEngine.unlock();
                  const res = sharpenBlades();
                  if (res.ok) soundEngine.playUiConfirm();
                }}
              >
                <Wrench size={14} />
                {t(lang, 'workshop.sharpenBtn', { coins: SHARPEN_COST_COINS })}
              </button>

              <button
                type="button"
                data-testid="btn-emergency-sharpen"
                className="btn-amber"
                onClick={() => {
                  soundEngine.unlock();
                  void claimRewarded('emergency_sharpen');
                }}
              >
                <Sparkles size={14} />
                {t(lang, 'workshop.emergencyBtn')}
              </button>
            </div>

            {career.emergencySharpenCharges > 0 && (
              <div className="badge-pill" style={{ background: 'rgba(34, 197, 94, 0.2)', color: '#bbf7d0', alignSelf: 'flex-start' }}>
                {t(lang, 'workshop.emergencyChargeActive')} ({career.emergencySharpenCharges})
              </div>
            )}
          </div>

          <div
            style={{
              padding: '12px',
              borderRadius: '10px',
              background: 'rgba(6, 13, 24, 0.72)',
              border: '1px solid rgba(56, 189, 248, 0.25)',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label className="field-label" htmlFor="select-blade-bend">
                {t(lang, 'workshop.bladeBend')}
              </label>
              <span className="tabular-nums" style={{ fontSize: '12px', color: freeTuning ? '#4ade80' : '#94a3b8' }}>
                {freeTuning
                  ? t(lang, 'common.free')
                  : t(lang, 'workshop.tuneCost', { coins: BEND_TUNE_COST_COINS })}
              </span>
            </div>

            <select
              id="select-blade-bend"
              data-testid="select-blade-bend"
              className="ice-select"
              value={career.bladeBend}
              onChange={(e) => {
                soundEngine.unlock();
                const res = tuneBladeBend(e.target.value as BladeBendPreset);
                if (res.ok) soundEngine.playUiConfirm();
              }}
            >
              {BLADE_BEND_PRESETS.map((bend) => (
                <option key={bend} value={bend}>
                  {t(lang, `workshop.bend${bend[0].toUpperCase()}${bend.slice(1)}`)}
                </option>
              ))}
            </select>

            <div style={{ fontSize: '12px', fontWeight: 700, color: matched ? '#4ade80' : '#fbbf24' }}>
              {matched
                ? t(lang, 'workshop.matchedIce')
                : t(lang, 'workshop.mismatchIce', {
                    bend: t(
                      lang,
                      `workshop.bend${stadium.iceHardness[0].toUpperCase()}${stadium.iceHardness.slice(1)}`
                    ),
                  })}
            </div>
            <div style={{ fontSize: '11px', color: '#94a3b8' }}>{t(lang, 'workshop.bendMatchHint')}</div>
          </div>
        </div>
      </section>

      {GEAR_SLOTS.map((slot) => {
        const items = EQUIPMENT_ITEMS.filter((item) => item.slot === slot);
        return (
          <section key={slot} className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>{t(lang, SLOT_LABEL_KEY[slot])}</h2>
            <div className="grid-auto">
              {items.map((item) => {
                const owned = career.ownedGearIds.includes(item.id);
                const equipped = career.equippedGear[slot] === item.id;
                const iapId =
                  item.id === 'blades_t4_gold_clap'
                    ? 'gold_clap_blades'
                    : item.id === 'suit_t4_aero_pro'
                      ? 'aero_pro_suit'
                      : null;

                return (
                  <article
                    key={item.id}
                    data-testid={`gear-item-${item.id}`}
                    style={{
                      padding: '10px',
                      borderRadius: '10px',
                      background: 'rgba(6, 13, 24, 0.72)',
                      border: `1px solid ${equipped ? '#4ade80' : 'rgba(56, 189, 248, 0.25)'}`,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '6px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                      <strong style={{ fontSize: '14px' }}>{t(lang, item.nameKey)}</strong>
                      {item.isPremiumCosmetic && (
                        <span className="badge-pill" style={{ background: 'rgba(251, 191, 36, 0.2)', color: '#fde68a' }}>
                          {t(lang, 'workshop.premiumTag')}
                        </span>
                      )}
                    </div>

                    <p style={{ margin: 0, fontSize: '12px', color: '#cbd5e1' }}>{t(lang, item.descKey)}</p>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', fontSize: '11px', color: '#7dd3fc' }}>
                      {item.glideBonus > 0 && <span>Glide +{(item.glideBonus * 100).toFixed(1)}%</span>}
                      {item.curveGripBonus > 0 && <span>Curve +{(item.curveGripBonus * 100).toFixed(1)}%</span>}
                      {item.aeroBonus > 0 && <span>Aero +{(item.aeroBonus * 100).toFixed(1)}%</span>}
                      {item.pushBonus > 0 && <span>Push +{(item.pushBonus * 100).toFixed(1)}%</span>}
                    </div>

                    {item.requiredRank !== 'none' && !owned && (
                      <div style={{ fontSize: '11px', color: '#fbbf24' }}>
                        {t(lang, 'workshop.requiredRank', {
                          rank: t(lang, EVSK_RANKS[item.requiredRank].shortKey),
                        })}
                      </div>
                    )}

                    <div style={{ marginTop: 'auto', paddingTop: '4px' }}>
                      {equipped ? (
                        <button type="button" className="btn-primary" style={{ width: '100%' }} disabled>
                          <Check size={14} />
                          {t(lang, 'common.equipped')}
                        </button>
                      ) : owned ? (
                        <button
                          type="button"
                          className="btn-cyan"
                          style={{ width: '100%' }}
                          onClick={() => {
                            soundEngine.unlock();
                            soundEngine.playUiClick();
                            equipEquipment(item.id);
                          }}
                        >
                          {t(lang, 'common.equip')}
                        </button>
                      ) : item.isPremiumCosmetic && iapId ? (
                        <button
                          type="button"
                          className="btn-amber"
                          style={{ width: '100%' }}
                          onClick={() => {
                            soundEngine.unlock();
                            void purchaseIap(iapId);
                          }}
                        >
                          <Lock size={14} />
                          {t(lang, 'shop.buyIap')}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn-cyan"
                          style={{ width: '100%' }}
                          onClick={() => {
                            soundEngine.unlock();
                            const res = buyEquipment(item.id);
                            if (res.ok) soundEngine.playUiConfirm();
                          }}
                        >
                          {t(lang, 'common.buy')} ({item.costCoins})
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
