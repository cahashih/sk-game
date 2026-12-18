import { ENDURANCE as E } from '../config/endurance';
import { POWER } from '../config/raceControl';
import type { RaceSkaterState } from '../types/domain';
import { powerOutput } from './powerControl';
import type { EffectiveAthleteModifiers } from './physics';

const unit = (value: number) => Math.min(1, Math.max(0, value));

/** Sustained effort costs stamina even while short-term leg strain clears. */
export function distanceEffort(
  sk: RaceSkaterState,
  requested: number | undefined,
  steady: number,
  wind: number,
  mods: EffectiveAthleteModifiers,
  dt: number
) {
  const fitness = mods.statBonuses.lactateThreshold;
  const stamina = sk.staminaPct ?? 100;
  const resistance = wind * E.wind - (sk.inDraft ? E.draft : 0);
  const remaining = sk.targetDistanceM - sk.distanceM;
  const kick = unit(1 - remaining / E.sprintM);
  const ahead = stamina - (100 * remaining) / sk.targetDistanceM;
  const threshold =
    Math.max(E.threshold, Math.min(steady, E.middleThreshold)) +
    E.fitnessBonus * fitness -
    (100 - stamina) * E.fatiguePenalty;
  const target =
    steady +
    fitness * E.fitnessBonus +
    Math.min(0, ahead) * E.reserveCost +
    kick * E.lateGain * unit(stamina / E.reserveLimit);
  // Cruise with the wind, add effort into it only while below the strain threshold.
  const windTarget = target + wind * E.trimPerMs + (sk.inDraft ? E.draft : 0);
  const ceiling = E.emptyPower + (100 - E.emptyPower) * unit(stamina / E.reserveLimit);
  sk.steadyPower = Math.round(
    Math.min(
      ceiling,
      Math.max(POWER.eco, Math.min(windTarget, threshold - resistance + kick * E.lateGain))
    )
  );
  if (sk.isBonked) sk.steadyPower = Math.min(sk.steadyPower, POWER.eco);

  const ai =
    sk.paceMode === 'eco' ? POWER.eco : sk.paceMode === 'spurt' ? POWER.spurt : sk.steadyPower;
  const demand = requested ?? ai;
  const power = Math.min(demand, ceiling, sk.isBonked ? E.bonkPower : 100);
  const exertion = power + resistance;
  const drain =
    (Math.min(E.maxDrain, E.drain * Math.exp((exertion - E.center) / E.scale)) *
      mods.fatigueLactateMult) /
    (1 + fitness);
  sk.staminaPct = Math.max(
    0,
    stamina - (drain + E.strainCost * unit((demand - power) / E.strainSpan)) * dt
  );
  sk.deliveredPower = power;
  const excess = exertion - threshold;
  const output = powerOutput(power);
  // Holding the lever at full demand cannot clear a bonk automatically.
  output.lactateRatePerSec =
    sk.isBonked && demand > POWER.cruise
      ? 0
      : excess > 0
        ? excess * (E.baseLoad + E.excessLoad * excess)
        : Math.max(-E.maxRecovery, excess * E.recovery);
  const tired = 1 - unit(stamina / E.tiredBelow);
  const cadence = (E.cadenceLow + (E.cadenceGain * power) / 100) * (1 - tired * E.tiredCadence);
  return { output, cadence, speed: 1 - tired * E.tiredSpeed };
}
