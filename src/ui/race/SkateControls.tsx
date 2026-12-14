import { ArrowLeftRight } from 'lucide-react';
import { useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { STEER_THRESHOLD_PX } from '../../config/animation';
import { t } from '../../i18n';
import type { FootSide } from '../../types/domain';
import { ART } from '../art';
import { ArtIcon } from '../components/ArtIcon';
import type { RaceHudProps } from '../RaceHud';

interface SteerPointer {
  id: number;
  startX: number;
  dir: number;
}

/** White skate boot with its blade, as on the approved race frames. */
function SkateGlyph({ flip = false }: { flip?: boolean }) {
  return (
    <svg
      viewBox="0 0 48 42"
      className="skate-glyph"
      aria-hidden="true"
      style={flip ? { transform: 'scaleX(-1)' } : undefined}
    >
      <path
        d="M9 3h12v13.4c0 2.2 1.4 3.6 3.8 4.4l10.6 3.4c3.4 1.1 5.6 3.7 5.6 7V33H9z"
        fill="currentColor"
      />
      <path d="M5 37.6h38" stroke="currentColor" strokeLinecap="round" strokeWidth="3.6" />
      <path d="M13 33.4v3M36 33.4v3" stroke="currentColor" strokeLinecap="round" strokeWidth="2.8" />
    </svg>
  );
}

type Props = Pick<
  RaceHudProps,
  | 'lang'
  | 'isPaused'
  | 'raceOver'
  | 'onPush'
  | 'onSwapLane'
  | 'onPaceChange'
  | 'onSteerChange'
  | 'paceMode'
  | 'nextFootSide'
> & {
  crossoverActive: boolean;
  swapShortLabel: string;
  isInSweetSpot: boolean;
  team: boolean;
};

export function SkateControls({
  lang,
  isPaused,
  raceOver,
  onPush,
  onSwapLane,
  onPaceChange,
  onSteerChange,
  paceMode,
  nextFootSide,
  crossoverActive,
  swapShortLabel,
  isInSweetSpot,
  team,
}: Props) {
  const steerPointerRef = useRef<SteerPointer | null>(null);

  // A tap on a skate orb pushes; sliding the thumb sideways leans the skater.
  const onOrbPointerDown = (side: FootSide, e: ReactPointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    if (raceOver || isPaused) return;
    onPush(side);
    if (steerPointerRef.current?.dir) onSteerChange(0);
    steerPointerRef.current = { id: e.pointerId, startX: e.clientX, dir: 0 };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onOrbPointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const steer = steerPointerRef.current;
    if (!steer || steer.id !== e.pointerId) return;
    const offsetX = e.clientX - steer.startX;
    const dir = Math.abs(offsetX) < STEER_THRESHOLD_PX ? 0 : offsetX > 0 ? 1 : -1;
    if (dir !== steer.dir) {
      steer.dir = dir;
      onSteerChange(dir);
    }
  };

  const onOrbPointerUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const steer = steerPointerRef.current;
    if (!steer || steer.id !== e.pointerId) return;
    if (steer.dir !== 0) onSteerChange(0);
    steerPointerRef.current = null;
  };

  function renderOrb(side: FootSide) {
    const next = nextFootSide === side;
    const label = t(lang, side === 'L' ? 'race.pushLeft' : 'race.pushRight');
    return (
      <button
        type="button"
        className={`skate-orb${next ? ' is-next' : ''}${next && isInSweetSpot ? ' is-hot' : ''}`}
        data-testid={side === 'L' ? 'btn-rhythm-push' : 'btn-rhythm-push-alt'}
        disabled={raceOver}
        aria-label={label}
        data-next={next}
        onPointerDown={(e) => onOrbPointerDown(side, e)}
        onClick={(e) => {
          if (e.detail === 0) onPush(side);
        }}
        onPointerMove={onOrbPointerMove}
        onPointerUp={onOrbPointerUp}
        onPointerCancel={onOrbPointerUp}
      >
        <SkateGlyph flip={side === 'R'} />
        <span className="skate-orb__label">{label}</span>
      </button>
    );
  }

  return (
    <div className="race-hud__bottom">
      <div className="race-hud__cluster">
        <button
          type="button"
          className={`hud-pill-btn hud-pill-btn--swap${crossoverActive ? ' is-glowing' : ''}`}
          data-testid="btn-lane-swap"
          disabled={raceOver}
          aria-label={t(lang, team ? 'race.rotateLead' : 'race.swapLane')}
          onPointerDown={(e) => {
            e.preventDefault();
            onSwapLane();
          }}
        >
          <ArrowLeftRight size={16} />
          <span>{swapShortLabel}</span>
        </button>
        {renderOrb('L')}
      </div>

      <div className="race-hud__cluster">
        <div className="pace-row">
          <button
            type="button"
            className="hud-pill-btn hud-pill-btn--pace"
            data-testid="pace-btn-eco"
            aria-pressed={paceMode === 'eco'}
            data-active={String(paceMode === 'eco')}
            disabled={raceOver}
            onClick={() => onPaceChange('eco')}
          >
            {t(lang, 'race.paceEcoShort')}
          </button>
          <button
            type="button"
            className="hud-pill-btn hud-pill-btn--pace"
            data-testid="pace-btn-cruise"
            aria-pressed={paceMode === 'cruise'}
            data-active={String(paceMode === 'cruise')}
            disabled={raceOver}
            onClick={() => onPaceChange('cruise')}
          >
            {t(lang, 'race.paceCruiseShort')}
          </button>
        </div>
        <button
          type="button"
          className={`boost-orb${paceMode === 'spurt' ? ' is-burning' : ''}`}
          data-testid="pace-btn-spurt"
          aria-pressed={paceMode === 'spurt'}
          data-active={String(paceMode === 'spurt')}
          disabled={raceOver}
          onClick={() => onPaceChange(paceMode === 'spurt' ? 'cruise' : 'spurt')}
        >
          <ArtIcon src={ART.icon('boost_flame')} className="boost-orb__art" />
          <span className="boost-orb__label">{t(lang, 'race.boost')}</span>
        </button>
        {renderOrb('R')}
      </div>
    </div>
  );
}
