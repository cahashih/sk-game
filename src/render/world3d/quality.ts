import { WORLD3D, type WorldQualityTier } from '../../config/world3d';

let sessionTierIndex = 0;
let sessionFallbackDisabled = false;

/** For unit tests that need deterministic state without leaking across test cases. */
export function resetWorldQualitySession(): void {
  sessionTierIndex = 0;
  sessionFallbackDisabled = false;
}

export function isWorldQualityDisabled(): boolean {
  return sessionFallbackDisabled;
}

/**
 * Tracks smoothed frame duration and automatically steps down rendering fidelity
 * (or disables 3D world in favour of the 2D fallback) on slow devices.
 */
export class WorldQualityController {
  private tierIndex: number;
  private disabled: boolean;
  private emaFrameSec: number | null = null;
  private warmupRemainingSec: number = WORLD3D.quality.warmupSec;
  private overDowngradeSec = 0;
  private overFallbackSec = 0;
  private readonly persistToSession: boolean;

  constructor(persistToSession = true) {
    this.persistToSession = persistToSession;
    this.tierIndex = persistToSession ? sessionTierIndex : 0;
    this.disabled = persistToSession ? sessionFallbackDisabled : false;
  }

  public getTier(): WorldQualityTier {
    const tiers = WORLD3D.quality.tiers;
    return tiers[Math.min(this.tierIndex, tiers.length - 1)];
  }

  public getTierIndex(): number {
    return this.tierIndex;
  }

  public isDisabled(): boolean {
    return this.disabled;
  }

  public noteFrame(dtSec: number): { tierChanged: boolean; disabled: boolean } {
    if (this.disabled || !Number.isFinite(dtSec) || dtSec <= 0) {
      return { tierChanged: false, disabled: this.disabled };
    }
    const clampedDt = Math.min(0.2, dtSec);
    if (this.warmupRemainingSec > 0) {
      this.warmupRemainingSec = Math.max(0, this.warmupRemainingSec - clampedDt);
      return { tierChanged: false, disabled: this.disabled };
    }

    const q = WORLD3D.quality;
    const alpha = 1 - Math.exp(-q.emaRate * clampedDt);
    this.emaFrameSec =
      this.emaFrameSec === null ? clampedDt : this.emaFrameSec + (clampedDt - this.emaFrameSec) * alpha;

    let tierChanged = false;
    const lastTier = q.tiers.length - 1;

    if (this.tierIndex < lastTier) {
      if (this.emaFrameSec > q.downgradeFrameSec) {
        this.overDowngradeSec += clampedDt;
        if (this.overDowngradeSec >= q.downgradeAfterSec) {
          this.tierIndex += 1;
          this.overDowngradeSec = 0;
          this.overFallbackSec = 0;
          tierChanged = true;
          if (this.persistToSession) sessionTierIndex = this.tierIndex;
        }
      } else {
        this.overDowngradeSec = 0;
      }
    } else if (this.emaFrameSec > q.fallbackFrameSec) {
      this.overFallbackSec += clampedDt;
      if (this.overFallbackSec >= q.fallbackAfterSec) {
        this.disabled = true;
        if (this.persistToSession) sessionFallbackDisabled = true;
      }
    } else {
      this.overFallbackSec = 0;
    }

    return { tierChanged, disabled: this.disabled };
  }
}
