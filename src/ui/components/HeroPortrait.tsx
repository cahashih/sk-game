import { useEffect, useState } from 'react';
import {
  getCachedHeroSrc,
  needsHeroTint,
  renderTintedHeroSrc,
} from '../../render/heroEquipmentTint';
import type { CareerState } from '../../types/domain';

export function useEquippedHeroSrc(
  baseSrc: string,
  equippedGear: CareerState['equippedGear']
): { src: string; tinted: boolean } {
  const wantTint = needsHeroTint(equippedGear);
  const [resolved, setResolved] = useState<string>(
    () => getCachedHeroSrc(baseSrc, equippedGear) ?? baseSrc
  );

  useEffect(() => {
    const cached = getCachedHeroSrc(baseSrc, equippedGear);
    if (cached) {
      setResolved(cached);
      return;
    }
    setResolved(baseSrc);
    let cancelled = false;
    void renderTintedHeroSrc(baseSrc, equippedGear).then((url) => {
      if (!cancelled) setResolved(url);
    });
    return () => {
      cancelled = true;
    };
  }, [
    baseSrc,
    equippedGear.suit,
    equippedGear.boots,
    equippedGear.blades,
    equippedGear.visor,
  ]);

  return { src: resolved, tinted: wantTint && resolved !== baseSrc };
}
