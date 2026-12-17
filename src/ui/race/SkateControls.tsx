import { ArrowLeftRight, Check, CornerUpLeft, Gauge, Zap } from 'lucide-react';
import type { CSSProperties } from 'react';
import { POWER, TURN } from '../../config/raceControl';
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
  | 'paceMode'
  | 'powerPct'
  | 'onPowerChange'
  | 'nextFootSide'
> & {
  crossoverActive: boolean;
  swapShortLabel: string;
  team: boolean;
};

const presets = ['min', 'eco', 'cruise', 'spurt'] as const;

export function SkateControls({
  lang,
  isPaused,
  raceOver,
  simState,
  onPush,
  onSwapLane,
  onPaceChange,
  onPowerChange,
  paceMode,
  powerPct = POWER[paceMode],
  nextFootSide,
  crossoverActive,
  swapShortLabel,
  team,
}: Props) {
  const { control, phase } = simState;
  const racing = phase === 'running' || phase === 'photofinish';
  const starting = control?.starting ?? true;
  const turn = control?.turn ?? 'idle';
  const active = racing && (starting || turn === 'open');
  const disabled = isPaused || raceOver;
  const action = starting ? t(lang, 'race.startAction') : t(lang, 'race.turnAction');
  const seconds = control?.seconds ?? 0;
  const player = simState.skaters.find((s) => s.isPlayer) ?? simState.skaters[0];
  const fill = (powerPct - POWER.min) / (POWER.spurt - POWER.min);
  const approach = turn === 'approach' || turn === 'open';
  const progress = starting
    ? (control?.taps ?? 0) / POWER.launchTaps
    : turn === 'locked'
      ? 1
      : approach
        ? 1 - seconds / TURN.previewSec
        : 0;
  return (
    <div className="race-hud__bottom">
      <div className="power-deck">
        <div className="power-info tabular-nums">
          <span>
            <Gauge size={15} />
            {t(lang, 'race.power')} <b>{powerPct}%</b>
          </span>
          <span>
            {Math.round(player.speedMs * 3.6)} {t(lang, 'race.speedUnit')}
          </span>
        </div>
        <input
          aria-label={t(lang, 'race.power')}
          className="power-slider"
          type="range"
          data-testid="power-slider"
          min={POWER.min}
          max={POWER.spurt}
          step={1}
          value={powerPct}
          aria-valuetext={powerPct + '%'}
          disabled={disabled}
          style={{ '--power': fill * 100 + '%' } as CSSProperties}
          onChange={(e) => onPowerChange?.(e.currentTarget.valueAsNumber)}
        />
        <div className="power-presets">
          {presets.map((mode) => {
            const pct = POWER[mode];
            const selected = powerPct === pct;
            return (
              <button
                type="button"
                key={mode}
                disabled={disabled}
                data-testid={'pace-btn-' + mode}
                data-active={String(selected)}
                aria-pressed={selected}
                aria-label={
                  (mode === 'min'
                    ? t(lang, 'race.rest')
                    : mode === 'eco'
                      ? t(lang, 'race.paceEco')
                      : mode === 'cruise'
                        ? t(lang, 'race.paceCruise')
                        : t(lang, 'race.paceSpurt')) +
                  ' ' +
                  pct +
                  '%'
                }
                onClick={() => (mode === 'min' ? onPowerChange?.(pct) : onPaceChange(mode))}
              >
                {pct}%
              </button>
            );
          })}
        </div>
      </div>
      {simState.distanceId !== 'mass_start' && (
        <button
          type="button"
          className={'hud-pill-btn--swap' + (crossoverActive ? ' is-glowing' : '')}
          data-testid="btn-lane-swap"
          disabled={disabled}
          aria-label={t(lang, team ? 'race.rotateLead' : 'race.swapLane')}
          onPointerDown={(e) => {
            e.preventDefault();
            onSwapLane();
          }}
          onClick={(e) => {
            if (!e.detail) onSwapLane();
          }}
        >
          <ArrowLeftRight size={22} />
          <span>{swapShortLabel}</span>
        </button>
      )}
      <button
        type="button"
        className="race-action"
        data-testid="btn-rhythm-push"
        data-turn={turn}
        data-next={nextFootSide === 'L'}
        data-starting={starting}
        data-active={active}
        disabled={disabled}
        aria-label={action}
        onPointerDown={(e) => {
          e.preventDefault();
          onPush();
        }}
        onClick={(e) => {
          if (!e.detail) onPush();
        }}
      >
        <span data-testid="btn-rhythm-push-alt" data-next={nextFootSide === 'R'}>
          {starting ? <Zap /> : turn === 'locked' ? <Check /> : <CornerUpLeft />}
          {action}
          {starting && racing && ' ' + (control?.taps ?? 0) + '/' + POWER.launchTaps}
        </span>
        {approach && (
          <b className="turn-time tabular-nums">
            {seconds.toFixed(1)} {t(lang, 'common.secondsShort')}
          </b>
        )}
        {(starting || turn !== 'idle') && (
          <i>
            <i style={{ transform: 'scaleX(' + progress + ')' }} />
          </i>
        )}
      </button>
    </div>
  );
}
