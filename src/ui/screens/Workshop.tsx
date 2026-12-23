import { click } from '../click';
import { useEffect, useState, useRef } from 'react';
import { GearComparison } from '../components/GearComparison';
import { GearGrid } from '../components/GearGrid';
import { Snowflake } from 'lucide-react';
import {
  BEND_TUNE_COST_COINS,
  BLADE_BEND_PRESETS,
  EQUIPMENT_CATALOG,
  GEAR_SLOTS,
  SHARPEN_COST_COINS,
  getEquipmentById,
} from '../../config/equipment';
import { getStadiumById } from '../../config/stadiums';
import { soundEngine } from '../../audio/SoundEngine';
import { t } from '../../i18n';
import { isBladeBendMatched, isBladeTuningFree } from '../../meta/careerLogic';
import { useGameStore } from '../../store/gameStore';
import type { BladeBendPreset, GearSlot } from '../../types/domain';
import { ART, GEAR_SLOT_ICON_PATH } from '../art';
import { ArtIcon } from '../components/ArtIcon';
import { ScreenFrame } from '../components/ScreenFrame';

export interface WorkshopProps {
  initialSlot?: GearSlot | null;
  onOpenShop?: (slot?: GearSlot) => void;
  onBack?: () => void;
  showBack?: boolean;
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

/** Screen 6 — Locker & Workshop: owned gear equipping, podium, sharpening & bend tuning. */
export function Workshop({
  initialSlot,
  onOpenShop,
  onBack,
  showBack = true,
  onOpenCareer,
  onOpenEvsk,
}: WorkshopProps) {
  const career = useGameStore((s) => s.career);
  const sharpenBlades = useGameStore((s) => s.sharpenBlades);
  const toggleStarterHeel = useGameStore((s) => s.toggleStarterHeel);
  const tuneBladeBend = useGameStore((s) => s.tuneBladeBend);
  const claimRewarded = useGameStore((s) => s.claimRewarded);

  const [activeSlot, setActiveSlot] = useState<GearSlot>(initialSlot ?? 'boots');
  const [previewId, setPreviewId] = useState<string | null>(null);

  useEffect(() => {
    if (initialSlot) {
      setActiveSlot(initialSlot);
      setPreviewId(null);
    }
  }, [initialSlot]);

  const lang = career.lang;
  const stadium = getStadiumById(career.selectedStadiumId);
  const matched = isBladeBendMatched(career.bladeBend, stadium);
  const freeTuning = isBladeTuningFree(career);
  const sharpness = Math.round(career.bladeSharpnessPct);

  const previewRef = useRef<HTMLDivElement>(null);
  const slotItems = EQUIPMENT_CATALOG.filter((item) => item.slot === activeSlot);
  const ownedSlotItems = slotItems.filter((item) => career.ownedGearIds.includes(item.id));
  const lockerItems = ownedSlotItems.length > 0 ? ownedSlotItems : [slotItems[0]];
  const moreInShopCount = Math.max(0, slotItems.length - ownedSlotItems.length);
  const current =
    lockerItems.find((item) => item.id === career.equippedGear[activeSlot]) ?? lockerItems[0];
  const previewItem = lockerItems.find((item) => item.id === previewId) ?? current;
  const next = lockerItems[(lockerItems.indexOf(previewItem) + 1) % lockerItems.length];
  const advance = () => setPreviewId(next.id);

  const revealPreview = () => {
    const body = previewRef.current?.closest('.work-body');
    if (body && body.scrollTop > 0) body.scrollTop = 0;
  };
  const selectSlot = (slot: GearSlot) => {
    revealPreview();
    setActiveSlot(slot);
    setPreviewId(career.equippedGear[slot]);
  };

  return (
    <ScreenFrame
      testId="workshop-screen"
      background={ART.backgrounds.workshop}
      title={t(lang, 'workshop.storageTitle')}
      onBack={onBack ?? noop}
      showBack={showBack}
      onOpenCareer={onOpenCareer ?? noop}
      onOpenEvsk={onOpenEvsk ?? noop}
      bodyClassName="work-body"
      scroll
    >
      {/* Left: neon podium + tuning */}
      <div className="work-left">
        <div className="work-feature panel" ref={previewRef}>
          <section
            className={`podium podium--${activeSlot}`}
            aria-label={t(lang, 'workshop.turntableTitle')}
          >
            <div className="podium__glow" aria-hidden="true" />
            <div className="podium__disc" aria-hidden="true" />
            <button
              type="button"
              className="podium__next"
              onClick={click(advance)}
              aria-label={t(lang, 'workshop.nextModel')}
              data-testid="workshop-next"
            >
              <ArtIcon
                key={previewItem.id}
                src={ART.gear(previewItem.id)}
                alt={t(lang, previewItem.nameKey)}
                className="podium__art"
                draggable={false}
              />
              <span>
                {lockerItems.indexOf(previewItem) + 1} / {lockerItems.length} ›
              </span>
            </button>
          </section>

          <GearComparison
            current={current}
            model={previewItem}
            next={next}
            onCompare={advance}
            lang={lang}
            hasAlternatives={lockerItems.length > 1}
            onOpenShop={onOpenShop ? () => onOpenShop(activeSlot) : undefined}
          />
        </div>
        <section className="panel work-stats">
          <div className="sharpening-level">
            <span>{t(lang, 'workshop.sharpness')}</span>
            <span className="meter" role="presentation">
              <span
                className={`meter__fill ${sharpness >= 80 ? 'meter__fill--green' : 'meter__fill--gold'}`}
                style={{ width: `${sharpness}%` }}
              />
            </span>
            <span
              data-testid="blade-sharpness-value"
              title={t(lang, 'workshop.sharpness')}
              className="tabular-nums"
            >
              {sharpness}%
            </span>
          </div>
          <div className="work-stats__actions">
            <button
              type="button"
              data-testid="btn-sharpen-blades"
              className="gbtn gbtn--green work-sharpen"
              disabled={sharpness >= 100 || career.coins < SHARPEN_COST_COINS}
              onClick={() => {
                soundEngine.unlock();
                const res = sharpenBlades();
                if (res.ok) soundEngine.playUiConfirm();
              }}
            >
              <ArtIcon src={ART.sharpeningStone} alt="" className="gbtn__art" />
              {sharpness >= 100
                ? t(lang, 'workshop.alreadySharpBtn')
                : t(lang, 'workshop.sharpenBtn', { coins: SHARPEN_COST_COINS })}
            </button>
            <button
              type="button"
              data-testid="btn-emergency-sharpen"
              className="gbtn gbtn--gold gbtn--sm"
              disabled={sharpness >= 100 && career.emergencySharpenCharges > 0}
              onClick={() => {
                soundEngine.unlock();
                void claimRewarded('emergency_sharpen');
              }}
            >
              {sharpness >= 100 && career.emergencySharpenCharges > 0
                ? t(lang, 'workshop.emergencyChargeActive')
                : t(lang, 'workshop.emergencyBtn')}
            </button>
          </div>
          {previewItem.id === 'blades_t1_steel' && (
            <button
              type="button"
              className="gbtn gbtn--sm gbtn--blue work-heel"
              data-testid="btn-starter-heel"
              aria-pressed={!career.starterHeelLocked}
              onClick={click(toggleStarterHeel)}
            >
              {t(lang, career.starterHeelLocked ? 'workshop.heelLocked' : 'workshop.heelFree')}
            </button>
          )}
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
                {freeTuning ? (
                  t(lang, 'common.free')
                ) : (
                  <span className="bend-cost-coin">
                    <ArtIcon src={ART.icon('coins')} alt="" className="bend-cost-coin__art" />
                    {BEND_TUNE_COST_COINS}
                  </span>
                )}
              </small>
            </span>
            <small className={matched ? 'is-ok' : 'is-warn'}>
              {matched
                ? t(lang, 'workshop.matchedIce')
                : t(lang, 'workshop.mismatchIce', {
                    bend: t(lang, bendLabelKey(stadium.iceHardness)),
                  })}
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
                  disabled={active}
                  onClick={() => {
                    soundEngine.unlock();
                    const res = tuneBladeBend(bend);
                    if (res.ok) soundEngine.playUiConfirm();
                  }}
                >
                  <span className="bend-btn__icon" aria-hidden="true">
                    <Snowflake strokeWidth={2.4} />
                  </span>
                  <span className="bend-btn__label">
                    {t(lang, `workshop.bend${bend[0].toUpperCase()}${bend.slice(1)}Btn`)}
                  </span>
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
            const totalForSlot = EQUIPMENT_CATALOG.filter((item) => item.slot === slot).length;
            const ownedForSlot = EQUIPMENT_CATALOG.filter(
              (item) => item.slot === slot && career.ownedGearIds.includes(item.id)
            ).length;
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
                <small className="work-tab__count tabular-nums">
                  {t(lang, 'workshop.ownedCount', { owned: ownedForSlot, total: totalForSlot })}
                </small>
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
                <ArtIcon
                  src={ART.gear(career.equippedGear[slot])}
                  alt=""
                  className="loadout-chip__art"
                />
                <span className="loadout-chip__text">
                  <small>{t(lang, SLOT_LABEL_KEY[slot])}</small>
                  <b>{equipped ? t(lang, equipped.nameKey) : '—'}</b>
                </span>
              </button>
            );
          })}
        </div>

        <GearGrid
          slotItems={ownedSlotItems.length > 0 ? ownedSlotItems : lockerItems}
          activeSlot={activeSlot}
          previewId={previewItem.id}
          mode="inventory"
          moreInShopCount={moreInShopCount}
          onOpenShop={onOpenShop}
          onPreview={(id) => {
            setPreviewId(id);
            revealPreview();
          }}
          setPreviewId={setPreviewId}
        />
      </section>
    </ScreenFrame>
  );
}
