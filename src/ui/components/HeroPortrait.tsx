import { useEffect, useState } from 'react';
import {
  getCachedHeroSrc,
  needsHeroTint,
  renderTintedHeroSrc,
} from '../../render/heroEquipmentTint';
import type { CareerState } from '../../types/domain';
import { heroMediaUrl } from '../art';

export function useEquippedHeroSrc(
  baseSrc: string,
  equippedGear: CareerState['equippedGear']
): { src: string; tinted: boolean } {
  const versionedBaseSrc = heroMediaUrl(baseSrc);
  const wantTint = needsHeroTint(equippedGear);
  const [resolved, setResolved] = useState<string>(
    () => getCachedHeroSrc(versionedBaseSrc, equippedGear) ?? versionedBaseSrc
  );

  useEffect(() => {
    const cached = getCachedHeroSrc(versionedBaseSrc, equippedGear);
    if (cached) {
      setResolved(cached);
      return;
    }
    setResolved(versionedBaseSrc);
    let cancelled = false;
    void renderTintedHeroSrc(versionedBaseSrc, equippedGear).then((url) => {
      if (!cancelled) setResolved(url);
    });
    return () => {
      cancelled = true;
    };
  }, [
    versionedBaseSrc,
    equippedGear.suit,
    equippedGear.boots,
    equippedGear.blades,
    equippedGear.visor,
  ]);

  return { src: resolved, tinted: wantTint && resolved !== versionedBaseSrc };
}
