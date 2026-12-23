import { AlertTriangle, ArrowLeftRight, Check, CornerUpLeft, Flag, Flame, Gauge, Hourglass, Zap } from 'lucide-react';
import { useEffect, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { cruisePreset } from '../../engine/powerControl';
import { STEADY } from '../../config/endurance';
import { BOOST, POWER, TURN, WIND } from '../../config/raceControl';
import { LACTATE_BONK_RECOVER_PCT } from '../../config/balance';
import { t } from '../../i18n';
import type { RaceHudProps } from '../RaceHud';

type Props = Pick<
  RaceHudProps,
  | 'lang'
  | 'simState'
  | 'isPaused'
  | 'raceOver'
  | 'onPush'
  | 'onSwapLane'
  | 'onPaceChange'
  | 'onBoostChange'
  | 'paceMode'
  | 'powerPct'
  | 'onPowerChange'
  | 'nextFootSide'
  | 'isMobileViewport'
> & {
  crossoverActive: boolean;
  yieldSuggested?: boolean;
  isFinishingStraight?: boolean;
  swapShortLabel: string;
  team: boolean;
};

type ActionContext = 'start' | 'swap' | 'turn';

const presets = ['min', 'eco', 'cruise', 'spurt'] as const;
const THROTTLE_LEDS = Array.from({ length: 14 }, (_, i) => i);

/** Keep detent labels cleanly separated along the lever rail even if steady drops near eco. */
function layoutScaleTicks(values: readonly number[]) {
  const raw = values.map((pct) => ((pct - POWER.min) / (POWER.spurt - POWER.min)) * 100);
  const labelPos = [...raw];
  const minGap = 21;
  if (labelPos.length >= 4) {
    labelPos[2] = Math.min(100 - minGap, Math.max(labelPos[1] + minGap, labelPos[2]));
    labelPos[1] = Math.min(labelPos[2] - minGap, Math.max(minGap, labelPos[1]));
  }
  return { raw, labelPos };
}

export function SkateControls({
  lang,
  isPaused,
  raceOver,
  simState,
  onPush,
  onSwapLane,
  onPaceChange,
  onBoostChange,
  onPowerChange,
  paceMode,
  powerPct = POWER[paceMode],
  nextFootSide,
  isMobileViewport,
  crossoverActive,
  yieldSuggested = false,
  isFinishingStraight = false,
  swapShortLabel,
  team,
}: Props) {
  const { control, phase } = simState;
  const preStart =
    phase === 'countdown' || phase === 'marks' || phase === 'ready' || phase === 'hold';
  const racing = phase === 'running' || phase === 'photofinish';
  const starting = control?.starting ?? true;
  const turn = control?.turn ?? 'idle';
  const disabled = isPaused || raceOver;
  const seconds = control?.seconds ?? 0;
  const player = simState.skaters.find((s) => s.isPlayer) ?? simState.skaters[0];
  const reserve = Math.ceil(100 - player.lactatePct);
  const wind = player.windHeadMs ?? 0;
  const steady = player.steadyPower ?? STEADY[simState.distanceId];
  const stamina = Math.ceil(player.staminaPct ?? 100);
  const low = reserve <= WIND.lowReserve;
  const fill = (powerPct - POWER.min) / (POWER.spurt - POWER.min);
  const steadyFill = ((steady ?? POWER.cruise) - POWER.min) / (POWER.spurt - POWER.min);
  const approach = turn === 'approach' || turn === 'open';

  // Single contextual right paddle: Launch -> Mandatory Crossover Swap -> Turn -> Team Rotate.
  // Mandatory crossover swap outranks curve entry because missing the crossover corridor is DQ,
  // whereas missing the turn gate only swings the skater onto a wider outer line.
  const actionContext: ActionContext = starting
    ? 'start'
    : racing && crossoverActive
      ? 'swap'
      : racing && team && turn !== 'open' && turn !== 'approach' && turn !== 'fall'
        ? 'swap'
        : 'turn';

  const isSwap = actionContext === 'swap';
  const isStart = actionContext === 'start';
  const isFinishSprint = racing && !isStart && !isSwap && turn === 'idle' && isFinishingStraight;
  const active =
    racing &&
    (isStart
      ? true
      : isSwap
        ? crossoverActive && !yieldSuggested
        : turn === 'open' && (control?.seconds ?? 0) >= TURN.lateSec);

  const actionLabel = preStart
    ? t(lang, 'race.waitGun')
    : isStart
      ? t(lang, 'race.tapStartAction')
      : isSwap
        ? yieldSuggested
          ? t(lang, 'race.yieldBtn')
          : swapShortLabel
        : isFinishSprint
          ? t(lang, 'race.finishSprint')
          : t(lang, 'race.turnAction');
  const actionAriaLabel = preStart
    ? t(lang, 'race.waitGun')
    : isStart
      ? t(lang, 'race.tapStartAction')
      : isSwap
        ? yieldSuggested
          ? t(lang, 'race.yieldCue')
          : t(lang, team ? 'race.rotateLead' : 'race.swapLane')
        : isFinishSprint
          ? t(lang, 'race.finishSprint')
          : t(lang, 'race.turnAction');

  const triggerAction = () => {
    if (isSwap) onSwapLane();
    else onPush();
  };

  const progress = isStart
    ? (control?.taps ?? 0) / POWER.launchTaps
    : isSwap
      ? crossoverActive
        ? 1
        : 0
      : turn === 'locked'
        ? 1
        : approach
          ? 1 - seconds / TURN.previewSec
          : 0;

  const presetValues = presets.map((mode) =>
    mode === 'cruise' ? cruisePreset(steady) : POWER[mode]
  );
  const { raw: tickPos, labelPos } = layoutScaleTicks(presetValues);

  const boosting = Boolean(control?.boosting ?? player.boosting);
  const boostHeat = Math.min(1, Math.max(0, control?.boostHeat ?? player.boostHeat ?? 0));
  const boostDanger = boostHeat >= BOOST.riskThreshold;
  const boostAvailable =
    racing &&
    !disabled &&
    turn !== 'fall' &&
    !player.isBonked &&
    reserve > BOOST.minReservePct &&
    (player.staminaPct === undefined || player.staminaPct > BOOST.minReservePct);

  useEffect(() => {
    if (disabled || !racing) onBoostChange?.(false);
  }, [disabled, racing, onBoostChange]);

  const handleBoostDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    if (!boostAvailable) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic pointer events in tests may not carry an active pointerId.
    }
    onBoostChange?.(true);
  };

  const handleBoostUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors on synthetic events.
    }
    onBoostChange?.(false);
  };

  return (
    <div className="race-hud__bottom" data-controls-mode="lever-plus-2">
      <div className="power-deck" data-boosting={String(boosting)}>
        <div className="reserve-info" data-low={low} data-testid="reserve" data-value={reserve}>
          <div>
            <b>
              {t(lang, 'race.reserve')} {reserve}%
            </b>
            {steady && (
              <b className="distance-energy" data-low={stamina <= WIND.lowReserve}>
                {t(lang, 'race.stamina')} {stamina}%
              </b>
            )}
            {Math.abs(wind) >= WIND.calm && (
              <span data-testid="wind-direction" data-head={wind > 0}>
                {t(lang, wind > 0 ? 'race.headwind' : 'race.tailwind')} {Math.abs(wind).toFixed(1)}{' '}
                {t(lang, 'race.windUnit')}
              </span>
            )}
          </div>
          <div
            className="reserve-track"
            role="meter"
            aria-label={t(lang, 'race.reserve')}
            aria-valuenow={reserve}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <i style={{ transform: 'scaleX(' + reserve / 100 + ')' }} />
          </div>
        </div>
        {steady && (
          <div
            className="distance-meter"
            role="meter"
            aria-label={t(lang, 'race.stamina')}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={stamina}
          >
            <i style={{ width: stamina + '%' }} />
          </div>
        )}
        {(low || player.isBonked) && (
          <div className="reserve-advice" role="status">
            {t(
              lang,
              powerPct <= POWER.eco
                ? player.isBonked
                  ? 'race.recharge'
                  : 'race.recovering'
                : 'race.savePower',
              { power: POWER.eco, threshold: 100 - LACTATE_BONK_RECOVER_PCT }
            )}
          </div>
        )}
        <div className="power-info tabular-nums">
          <span>
            <Gauge size={14} />
            {t(lang, 'race.power')} <b>{powerPct}%</b>
          </span>
          <span className="power-info__speed">
            {Math.round(player.speedMs * 3.6)} {t(lang, 'race.speedUnit')}
          </span>
        </div>
        {steady && (
          <div className="distance-target">
            {t(lang, 'race.steady')} {steady}%
            {player.deliveredPower !== undefined && player.deliveredPower + 1 < powerPct && (
              <strong>
                {' '}
                · {t(lang, 'race.actual')} {Math.round(player.deliveredPower)}%
              </strong>
            )}
          </div>
        )}
        <div
          className="throttle-quadrant"
          style={
            {
              '--power': `${fill * 100}%`,
              '--steady': `${steadyFill * 100}%`,
            } as CSSProperties
          }
        >
          <div className="throttle-rail" data-hot={String(powerPct >= 88 || boosting)}>
            <div className="throttle-slot" aria-hidden="true">
              <div className="throttle-leds">
                {THROTTLE_LEDS.map((idx) => {
                  const ratio = (idx + 0.5) / THROTTLE_LEDS.length;
                  const lit = ratio <= fill + 0.02;
                  const zone =
                    ratio < 0.36 ? 'eco' : ratio < 0.72 ? 'cruise' : ratio < 0.88 ? 'warn' : 'max';
                  return (
                    <span
                      key={idx}
                      className={`throttle-led throttle-led--${zone}${lit ? ' is-lit' : ''}`}
                    />
                  );
                })}
              </div>
              {steady && <span className="throttle-steady-mark" />}
            </div>
            <div className="throttle-detents" aria-hidden="true">
              {tickPos.map((pos, idx) => (
                <span
                  key={presets[idx]}
                  className="throttle-detent"
                  style={{ '--pos': `${pos}%` } as CSSProperties}
                />
              ))}
            </div>
            <div className="throttle-knob" aria-hidden="true">
              <span className="throttle-knob__grip" />
              <span className="throttle-knob__led" />
              <span className="throttle-knob__grip" />
            </div>
            <input
              aria-label={t(lang, 'race.power')}
              className={steady ? 'power-slider distance-slider' : 'power-slider'}
              type="range"
              data-testid="power-slider"
              min={POWER.min}
              max={POWER.spurt}
              step={1}
              value={powerPct}
              aria-valuetext={powerPct + '%'}
              disabled={disabled}
              onChange={(e) => onPowerChange?.(e.currentTarget.valueAsNumber)}
            />
          </div>
          <div className="throttle-scale" role="group" aria-label={t(lang, 'race.power')}>
            {presets.map((mode, idx) => {
              const pct = presetValues[idx];
              const selected = powerPct === pct;
              return (
                <button
                  type="button"
                  key={mode}
                  className="throttle-tick"
                  disabled={disabled}
                  data-testid={'pace-btn-' + mode}
                  data-max={String(mode === 'spurt')}
                  data-active={String(selected)}
                  aria-pressed={selected}
                  style={{ '--pos': `${labelPos[idx]}%` } as CSSProperties}
                  aria-label={
                    (mode === 'min'
                      ? t(lang, 'race.rest')
                      : mode === 'eco'
                        ? t(lang, 'race.paceEco')
                        : mode === 'cruise'
                          ? t(lang, steady === pct ? 'race.steady' : 'race.paceCruise')
                          : t(lang, 'race.paceSpurt')) +
                    ' ' +
                    pct +
                    '%'
                  }
                  onClick={() =>
                    mode === 'min' || (mode === 'cruise' && steady)
                      ? onPowerChange?.(pct)
                      : onPaceChange(mode)
                  }
                >
                  {pct}%
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="cockpit-levers">
        <button
          type="button"
          className="cockpit-lever-boost"
          data-testid="btn-boost"
          data-boosting={String(boosting)}
          data-danger={String(boostDanger)}
          data-available={String(boostAvailable)}
          disabled={disabled}
          aria-pressed={boosting}
          aria-label={t(lang, 'race.boost')}
          style={{ '--heat': `${Math.round(boostHeat * 100)}%` } as CSSProperties}
          onPointerDown={handleBoostDown}
          onPointerUp={handleBoostUp}
          onPointerCancel={handleBoostUp}
          onLostPointerCapture={() => onBoostChange?.(false)}
        >
          <span className="boost-lever__track" aria-hidden="true">
            <span className="boost-lever__heat" />
            <span className="boost-lever__handle">
              <Flame size={16} />
            </span>
          </span>
          <span className="boost-lever__meta">
            <strong>{boostDanger ? t(lang, 'race.boostRisk') : t(lang, 'race.boost')}</strong>
            <small>{isMobileViewport ? t(lang, 'race.boostHold') : t(lang, 'race.keyShift')}</small>
          </span>
        </button>

        <button
          type="button"
          className={
            'cockpit-paddle race-action' +
            (preStart ? ' is-prestart' : '') +
            (isSwap && crossoverActive && !yieldSuggested ? ' is-glowing' : '') +
            (isSwap && yieldSuggested ? ' is-yield' : '') +
            (isFinishSprint ? ' is-finish-sprint' : '') +
            (!preStart && !isStart && !isSwap && !isFinishSprint && turn === 'idle' ? ' is-standby' : '')
          }
          data-testid="btn-rhythm-push"
          data-context={actionContext}
          data-turn={turn}
          data-line={player.turnLine}
          data-next={nextFootSide === 'L'}
          data-starting={starting}
          data-prestart={String(preStart)}
          data-yield={String(isSwap && yieldSuggested)}
          data-active={active}
          disabled={disabled}
          aria-label={actionAriaLabel}
          onPointerDown={(e) => {
            e.preventDefault();
            triggerAction();
          }}
          onClick={(e) => {
            if (!e.detail) triggerAction();
          }}
        >
          <span className="cockpit-paddle__led" aria-hidden="true" />
          <span
            data-testid={isSwap ? 'btn-lane-swap' : 'btn-rhythm-push-alt'}
            data-next={nextFootSide === 'R'}
          >
            {preStart ? (
              <Hourglass size={22} />
            ) : isStart ? (
              <Zap size={22} />
            ) : isSwap ? (
              yieldSuggested ? <AlertTriangle size={22} /> : <ArrowLeftRight size={22} />
            ) : isFinishSprint ? (
              <Flag size={22} />
            ) : turn === 'locked' && player.turnLine === 'clean' ? (
              <Check size={22} />
            ) : (
              <CornerUpLeft size={22} />
            )}
            <span className="cockpit-paddle__label">
              {actionLabel}
              {isStart && racing && ' ' + (control?.taps ?? 0) + '/' + POWER.launchTaps}
            </span>
            {!isMobileViewport && !preStart && (
              <kbd className="cockpit-keycap">
                {isSwap ? t(lang, 'race.keySpaceOrX') : t(lang, 'race.keySpace')}
              </kbd>
            )}
          </span>
          {!isSwap && approach && (
            <b className="turn-time tabular-nums">
              {seconds.toFixed(1)} {t(lang, 'common.secondsShort')}
            </b>
          )}
          {(isStart || isSwap || turn !== 'idle') && (
            <i className="race-action__bar">
              <i style={{ transform: 'scaleX(' + progress + ')' }} />
            </i>
          )}
        </button>
      </div>
    </div>
  );
}
