import { existsSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { createHomeCareer } from '../src/config/athlete';
import {
  EQUIPMENT_CATALOG,
  EQUIPMENT_ITEMS,
  GEAR_SLOTS,
  getEquipmentById,
} from '../src/config/equipment';
import { resolveEquipmentLook } from '../src/config/equipmentLook';
import { getTotalGearBonuses, purchaseGearWithCoins, equipGear } from '../src/meta/careerLogic';
import { ART } from '../src/ui/art';
import { gearPercent } from '../src/ui/components/GearComparison';
import ru from '../src/locales/ru.json';
import en from '../src/locales/en.json';
import tr from '../src/locales/tr.json';
import type { CareerState } from '../src/types/domain';

describe('workshop catalogue', () => {
  it('ships 24 independent images and keeps the original set and its save IDs', () => {
    expect(EQUIPMENT_CATALOG).toHaveLength(24);
    expect(new Set(EQUIPMENT_CATALOG.map((x) => x.id)).size).toBe(24);
    const icons = EQUIPMENT_CATALOG.map((x) => ART.gear(x.id));
    expect(new Set(icons).size).toBe(24);
    for (const path of icons) {
      expect(path).not.toBe(ART.sharpeningStone);
      expect(existsSync('public/' + path), path).toBe(true);
    }
    for (const item of EQUIPMENT_ITEMS) expect(getEquipmentById(item.id)).toBe(item);
    for (const slot of GEAR_SLOTS) {
      const choices = EQUIPMENT_CATALOG.filter((x) => x.slot === slot);
      expect(choices).toHaveLength(6);
      expect(choices.filter((x) => x.tier === 1)).toHaveLength(1);
      expect(
        new Set(
          choices.map((x) => [x.glideBonus, x.curveGripBonus, x.pushBonus, x.aeroBonus].join())
        ).size
      ).toBe(6);
    }
  });
  it.each([ru, en, tr])(
    'ships local names and descriptions without relying on translation fallback %#',
    (dict) => {
      const workshop: Record<string, string> = dict.workshop;
      for (const item of EQUIPMENT_CATALOG) {
        for (const key of [item.nameKey, item.descKey]) {
          const label = workshop[key.split('.')[1]];
          expect(label, key).toMatch(/\p{L}{2,}/u);
          if (item.slot === 'boots')
            expect(label).not.toMatch(/клап|полоз|лезви|blade|clap|bıçak|klap/i);
        }
      }
    }
  );
  it('charges only once, equips the purchase and switches back without changing any other slot', () => {
    const base: CareerState = { ...createHomeCareer(), currentRank: 'kms', coins: 1000 };
    for (const item of EQUIPMENT_CATALOG.filter((i) => !EQUIPMENT_ITEMS.includes(i))) {
      expect(item.costCoins).toBeGreaterThan(0);
      expect(item.isPremiumCosmetic).not.toBe(true);
      const bought = purchaseGearWithCoins(base, item.id);
      expect(bought.ok).toBe(true);
      const { state } = bought;
      expect(state.equippedGear).toEqual({ ...base.equippedGear, [item.slot]: item.id });
      expect(state.coins).toBe(base.coins - item.costCoins);
      expect(purchaseGearWithCoins(state, item.id)).toMatchObject({
        ok: false,
        reason: 'already_owned',
        state,
      });
      expect(getTotalGearBonuses(state)).toEqual({
        glideBonus: item.glideBonus,
        curveGripBonus: item.curveGripBonus,
        aeroBonus: item.aeroBonus,
        pushBonus: item.pushBonus,
      });
      expect(equipGear(state, base.equippedGear[item.slot]).state.equippedGear).toEqual(
        base.equippedGear
      );
      if (item.requiredRank !== 'none') {
        expect(purchaseGearWithCoins({ ...base, currentRank: 'none' }, item.id)).toMatchObject({
          ok: false,
          reason: 'rank_too_low',
        });
      }
    }
  });
  it('keeps mounting and boot finish independent for all 36 combinations', () => {
    const parts = createHomeCareer().equippedGear;
    const looks = new Set<string>();
    for (const boot of EQUIPMENT_CATALOG.filter((x) => x.slot === 'boots')) {
      for (const blade of EQUIPMENT_CATALOG.filter((x) => x.slot === 'blades')) {
        const look = resolveEquipmentLook({ ...parts, boots: boot.id, blades: blade.id });
        expect(look.bootStyle).toBeGreaterThan(0);
        expect(look.rail).toBeDefined();
        looks.add(look.bootStyle + '-' + look.rail);
      }
    }
    expect(looks.size).toBe(36);
  });
  it('keeps a meaningful choice between cornering, sprint and glide', () => {
    const one = (id: string) => getEquipmentById(id)!;
    expect(one('boots_t2_arc').curveGripBonus).toBeGreaterThan(
      one('boots_t2_thermo').curveGripBonus
    );
    expect(one('boots_t3_flow').glideBonus).toBeGreaterThan(
      one('boots_t3_carbon_custom').glideBonus
    );
    expect(one('boots_t3_drive').pushBonus).toBeGreaterThan(
      one('boots_t3_carbon_custom').pushBonus
    );
    expect(one('boots_t3_drive').curveGripBonus).toBeLessThan(
      one('boots_t3_carbon_custom').curveGripBonus
    );
  });
  it('uses the exact half percentage points and local number conventions', () => {
    expect(gearPercent(0.025, 'ru')).toBe('2,5%');
    expect(gearPercent(0.005, 'en')).toBe('0.5%');
    expect(gearPercent(0.065, 'tr')).toBe('%6,5');
  });
});
