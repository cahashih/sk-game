import { click } from '../click';
import { useState } from 'react';
import { Lock, Mountain, Snowflake } from 'lucide-react';
import {
  BEND_TUNE_COST_COINS,
  BLADE_BEND_PRESETS,
  EQUIPMENT_ITEMS,
  GEAR_SLOTS,
  SHARPEN_COST_COINS,
  getEquipmentById,
} from '../../config/equipment';
import { EVSK_RANKS } from '../../config/evsk';
import { getStadiumById } from '../../config/stadiums';
import { soundEngine } from '../../audio/SoundEngine';
import { t } from '../../i18n';
import {
  buildPlayerSkaterProfile,
  isBladeBendMatched,
  isBladeTuningFree,
} from '../../meta/careerLogic';
import { useGameStore } from '../../store/gameStore';
import type { BladeBendPreset, GearSlot } from '../../types/domain';
import { ART, GEAR_SLOT_ICON_PATH } from '../art';
import { ArtIcon } from '../components/ArtIcon';
import { ScreenFrame } from '../components/ScreenFrame';

export interface WorkshopProps {
  onBack?: () => void;
  onOpenCareer?: () => void;
  onOpenEvsk?: () => void;
}

const noop = () => {};

const SLOT_LABEL_KEY: Record<GearSlot, string> = {
  blades: 'workshop.slotBlades',
  boots: 'workshop.slotBoots',
  suit: 'workshop.slotSuit',
  visor: 'workshop.slotVisor',
};

const SLOT_TAB_KEY: Record<GearSlot, string> = {
  blades: 'workshop.tabBlades',
  boots: 'workshop.tabBoots',
  suit: 'workshop.tabSuit',
  visor: 'workshop.tabVisor',
};

function bendLabelKey(bend: BladeBendPreset): string {
  return `workshop.bend${bend[0].toUpperCase()}${bend.slice(1)}`;
}

/** Screen 6 — Workshop: neon podium, tuning meters and the gear tabs (VISUAL_SPEC §4). */
export function Workshop({ onBack, onOpenCareer, onOpenEvsk }: WorkshopProps) {
  const career = useGameStore((s) => s.career);
  const sharpenBlades = useGameStore((s) => s.sharpenBlades);
  const tuneBladeBend = useGameStore((s) => s.tuneBladeBend);
  const buyEquipment = useGameStore((s) => s.buyEquipment);
  const equipEquipment = useGameStore((s) => s.equipEquipment);
  const claimRewarded = useGameStore((s) => s.claimRewarded);
  const purchaseIap = useGameStore((s) => s.purchaseIap);

  const [activeSlot, setActiveSlot] = useState<GearSlot>('blades');
  const [previewId, setPreviewId] = useState<string | null>(null);

  const lang = career.lang;
  const stadium = getStadiumById(career.selectedStadiumId);
  const matched = isBladeBendMatched(career.bladeBend, stadium);
  const freeTuning = isBladeTuningFree(career);
  const gearMult = buildPlayerSkaterProfile(career, stadium).gearMultipliers;
  const sharpness = Math.round(career.bladeSharpnessPct);

  const slotItems = EQUIPMENT_ITEMS.filter((item) => item.slot === activeSlot);
  const previewItem =
    (previewId ? EQUIPMENT_ITEMS.find((item) => item.id === previewId) : undefined) ??
    slotItems.find((item) => item.id === career.equippedGear[activeSlot]) ??
    slotItems[0];

  const statMeters: Array<{
    labelKey: string;
    valueKey?: string;
    pct: number;
    tone: string;
  }> = [
    {
      labelKey: 'workshop.statSpeed',
      pct: Math.min(100, Math.round(35 + gearMult.pushBonus * 600 + gearMult.glideBonus * 350)),
      tone: '',
    },
    {
      labelKey: 'workshop.statGrip',
      pct: Math.min(100, Math.round(35 + gearMult.curveGripBonus * 650)),
      tone: 'meter__fill--green',
    },
    { labelKey: 'workshop.sharpShort', valueKey: 'workshop.sharpness', pct: sharpness, tone: sharpness >= 80 ? 'meter__fill--green' : 'meter__fill--gold' },
    {
      labelKey: 'workshop.statAero',
      pct: Math.min(100, Math.round(35 + gearMult.aeroBonus * 650)),
      tone: 'meter__fill--violet',
    },
  ];



  const selectSlot = (slot: GearSlot) => {
    setActiveSlot(slot);
    setPreviewId(career.equippedGear[slot]);
  };

  return (
    <ScreenFrame
      testId="workshop-screen"
      background={ART.backgrounds.workshop}
      title={t(lang, 'workshop.shortTitle')}
      onBack={onBack ?? noop}
      onOpenCareer={onOpenCareer ?? noop}
      onOpenEvsk={onOpenEvsk ?? noop}
      bodyClassName="work-body"
      scroll
    >
      {/* Left: neon podium + tuning */}
      <div className="work-left">
        <section className="podium" aria-label={t(lang, 'workshop.turntableTitle')}>
          <div className="podium__glow" aria-hidden="true" />
          <div className="podium__disc" aria-hidden="true" />
          {previewItem && (
            <ArtIcon
              key={previewItem.id}
              src={ART.gear(previewItem.id)}
              alt={t(lang, previewItem.nameKey)}
              className="podium__art"
              draggable={false}
            />
          )}
        </section>

        <section className="panel work-stats">
          <div className="work-stats__head">
            {previewItem && (
              <>
                <div className="work-stats__name">{t(lang, previewItem.nameKey)}</div>
                <div className="work-stats__desc">{t(lang, previewItem.descKey)}</div>
              </>
            )}
          </div>

          {statMeters.map((m) => (
            <div key={m.labelKey} className="stat-line">
              <span className="stat-line__label">{t(lang, m.labelKey)}</span>
              <span className="meter stat-line__meter" role="presentation">
                <span className={`meter__fill ${m.tone}`} style={{ width: `${m.pct}%` }} />
              </span>
              {m.valueKey ? (
                <span
                  data-testid="blade-sharpness-value"
                  title={t(lang, m.valueKey)}
                  className="stat-line__value tabular-nums"
                  style={{ color: sharpness >= 80 ? '#bbf7d0' : '#ffe08a' }}
                >
                  {sharpness}%
                </span>
              ) : (
                <span className="stat-line__value tabular-nums">{m.pct}%</span>
              )}
            </div>
          ))}

          <div className="work-stats__actions">
            <button
              type="button"
              data-testid="btn-sharpen-blades"
              className="gbtn gbtn--green work-sharpen"
              onClick={() => {
                soundEngine.unlock();
                const res = sharpenBlades();
                if (res.ok) soundEngine.playUiConfirm();
              }}
            >
              <ArtIcon src={ART.sharpeningStone} alt="" className="gbtn__art" />
              {t(lang, 'workshop.sharpenBtn', { coins: SHARPEN_COST_COINS })}
            </button>
            <button
              type="button"
              data-testid="btn-emergency-sharpen"
              className="gbtn gbtn--gold gbtn--sm"
              onClick={() => {
                soundEngine.unlock();
                void claimRewarded('emergency_sharpen');
              }}
            >
              {t(lang, 'workshop.emergencyBtn')}
            </button>
          </div>
          {career.emergencySharpenCharges > 0 && (
            <span className="chip chip--green">
              {t(lang, 'workshop.emergencyChargeActive')} ({career.emergencySharpenCharges})
            </span>
          )}
        </section>

        {/* Blade bend: glossy buttons + the hidden <select> mirror */}
        <section className="bend-group" aria-label={t(lang, 'workshop.bladeBend')}>
          <div className="bend-group__title">
            <span>
              {t(lang, 'workshop.bladeBend')}
              <small className="bend-group__cost tabular-nums">
                {freeTuning
                  ? t(lang, 'common.free')
                  : t(lang, 'workshop.tuneCost', { coins: BEND_TUNE_COST_COINS })}
              </small>
            </span>
            <small className={matched ? 'is-ok' : 'is-warn'}>
              {matched
                ? t(lang, 'workshop.matchedIce')
                : t(lang, 'workshop.mismatchIce', { bend: t(lang, bendLabelKey(stadium.iceHardness)) })}
            </small>
          </div>
          <div className="bend-group__btns" role="group" aria-label={t(lang, 'workshop.bladeBend')}>
            {BLADE_BEND_PRESETS.map((bend) => {
              const active = career.bladeBend === bend;
              return (
                <button
                  key={bend}
                  type="button"
                  className={`bend-btn${active ? ' is-active' : ''}`}
                  data-testid={`bend-btn-${bend}`}
                  aria-pressed={active}
                  onClick={() => {
                    soundEngine.unlock();
                    const res = tuneBladeBend(bend);
                    if (res.ok) soundEngine.playUiConfirm();
                  }}
                >
                  <span className="bend-btn__icon" aria-hidden="true">
                    <Snowflake strokeWidth={2.4} />
                  </span>
                  <span className="bend-btn__label">{t(lang, `workshop.bend${bend[0].toUpperCase()}${bend.slice(1)}Btn`)}</span>
                </button>
              );
            })}
          </div>
          <label className="sr-only" htmlFor="select-blade-bend">
            {t(lang, 'workshop.bladeBend')}
          </label>
          <select
            id="select-blade-bend"
            data-testid="select-blade-bend"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            value={career.bladeBend}
            onChange={(e) => {
              const res = tuneBladeBend(e.target.value as BladeBendPreset);
              if (res.ok) soundEngine.playUiConfirm();
            }}
          >
            {BLADE_BEND_PRESETS.map((bend) => (
              <option key={bend} value={bend}>
                {t(lang, bendLabelKey(bend))}
              </option>
            ))}
          </select>
        </section>
      </div>

      {/* Right: slots, loadout and the item grid */}
      <section className="panel work-panel">
        <div className="work-tabs" role="tablist" aria-label={t(lang, 'workshop.title')}>
          {GEAR_SLOTS.map((slot) => {
            const active = activeSlot === slot;
            return (
              <button
                key={slot}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`workshop-tab-${slot}`}
                className={`work-tab${active ? ' is-active' : ''}`}
                onClick={click(() => selectSlot(slot))}
              >
                <ArtIcon src={GEAR_SLOT_ICON_PATH[slot]} alt="" className="work-tab__art" />
                <span>{t(lang, SLOT_TAB_KEY[slot])}</span>
              </button>
            );
          })}
        </div>

        <div className="loadout-row" aria-label={t(lang, 'career.gearLoadout')}>
          {GEAR_SLOTS.map((slot) => {
            const equipped = getEquipmentById(career.equippedGear[slot]);
            return (
              <button
                key={slot}
                type="button"
                className={`loadout-chip${activeSlot === slot ? ' is-active' : ''}`}
                data-testid={`loadout-${slot}`}
                title={`${t(lang, SLOT_LABEL_KEY[slot])}: ${equipped ? t(lang, equipped.nameKey) : '—'}`}
                onClick={click(() => selectSlot(slot))}
              >
                <ArtIcon src={ART.gear(career.equippedGear[slot])} alt="" className="loadout-chip__art" />
                <span className="loadout-chip__text">
                  <small>{t(lang, SLOT_LABEL_KEY[slot])}</small>
                  <b>{equipped ? t(lang, equipped.nameKey) : '—'}</b>
                </span>
              </button>
            );
          })}
        </div>

        <div className="gear-grid">
          {slotItems.map((item) => {
            const owned = career.ownedGearIds.includes(item.id);
            const equipped = career.equippedGear[item.slot] === item.id;
            const selected = previewItem?.id === item.id;
            const iapId =
              item.id === 'blades_t4_gold_clap'
                ? 'gold_clap_blades'
                : item.id === 'suit_t4_aero_pro'
                  ? 'aero_pro_suit'
                  : null;
            const mods = [
              item.glideBonus > 0 && ['workshop.modGlide', item.glideBonus],
              item.curveGripBonus > 0 && ['workshop.modGrip', item.curveGripBonus],
              item.aeroBonus > 0 && ['workshop.modAero', item.aeroBonus],
              item.pushBonus > 0 && ['workshop.modPush', item.pushBonus],
            ].filter(Boolean) as Array<[string, number]>;

            return (
              <article
                key={item.id}
                data-testid={`gear-item-${item.id}`}
                className={`gear-card${equipped ? ' is-equipped' : ''}${selected ? ' is-selected' : ''}${
                  !owned && !item.isPremiumCosmetic ? ' is-upgrade' : ''
                }`}
              >
                {!owned && !item.isPremiumCosmetic && (
                  <span className="gear-card__badge" aria-hidden="true">
                    <Mountain size={13} strokeWidth={3} />
                    {t(lang, 'workshop.upgradeBadge')}
                  </span>
                )}

                <button
                  type="button"
                  className="gear-card__preview"
                  aria-label={t(lang, item.nameKey)}
                  aria-pressed={selected}
                  onClick={click(() => setPreviewId(item.id))}
                >
                  <span className="gear-card__halo" aria-hidden="true" />
                  <ArtIcon src={ART.gear(item.id)} alt="" className="gear-card__art" />
                </button>

                <div className="gear-card__stars" aria-label={`${item.tier}/4`}>
                  {Array.from({ length: 4 }, (_, idx) => (
                    <span key={idx} className={`gear-star${idx < item.tier ? ' is-on' : ''}`} aria-hidden="true">
                      <svg viewBox="0 0 24 24">
                        <path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4 6.1 20.5l1.2-6.5L2.5 9.4l6.6-.9z" />
                      </svg>
                    </span>
                  ))}
                </div>

                <div className="gear-card__name">{t(lang, item.nameKey)}</div>

                {mods.length > 0 && (
                  <div className="gear-card__mods tabular-nums">
                    {mods.map(([key, value]) => (
                      <span key={key}>
                        +{Math.round(value * 100)}% {t(lang, key)}
                      </span>
                    ))}
                  </div>
                )}

                {item.requiredRank !== 'none' && !owned && (
                  <div className="gear-card__rank">
                    {t(lang, 'workshop.requiredRank', { rank: t(lang, EVSK_RANKS[item.requiredRank].shortKey) })}
                  </div>
                )}

                {equipped ? (
                  <button type="button" className="gbtn gbtn--green gbtn--sm gear-card__action" disabled>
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
                    className="gbtn gbtn--sm gear-card__action"
                    disabled={career.coins < item.costCoins}
                    onClick={() => {
                      soundEngine.unlock();
                      const res = buyEquipment(item.id);
                      if (res.ok) soundEngine.playUiConfirm();
                    }}
                  >
                    <ArtIcon src={ART.icon('coins')} alt="" className="gbtn__art" />
                    <span className="tabular-nums">{item.costCoins}</span>
                  </button>
                )}
              </article>
            );
          })}
        </div>
      </section>
    </ScreenFrame>
  );
}
