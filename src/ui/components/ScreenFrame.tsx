import type { ReactNode } from 'react';
import { soundEngine } from '../../audio/SoundEngine';
import { t } from '../../i18n';
import { useGameStore } from '../../store/gameStore';
import { AvatarButton, CoinsPill, EnergyPill, LangButton, MuteButton, RankShieldButton } from './HudBits';

/**
 * Compact floating HUD shared by every meta screen (VISUAL_SPEC §1: "floating HUD"):
 * resources on the left of the cluster, round system buttons on the right.
 * `compact` keeps only coins + system buttons for screens whose top bar also carries filters.
 */
export function MetaHud({ onOpenCareer, onOpenEvsk, compact = false }: MetaHudProps) {
  return (
    <div className="meta-hud">
      <CoinsPill />
      {compact ? null : (
        <>
          <EnergyPill />
          <RankShieldButton testId="hud-rank-shield" onOpen={onOpenEvsk} />
          <AvatarButton testId="hud-avatar" onOpen={onOpenCareer} />
        </>
      )}
      <span className="meta-hud__divider" aria-hidden="true" />
      <LangButton compact />
      <MuteButton compact />
    </div>
  );
}

export interface MetaHudProps {
  onOpenCareer: () => void;
  onOpenEvsk: () => void;
  compact?: boolean;
}

export interface ScreenFrameProps extends MetaHudProps {
  testId: string;
  background: string;
  /** CSS `background-position` of the cover image. */
  backgroundPosition?: string;
  /** Mirror the backdrop so the hero never sits under the content panel. */
  backgroundFlip?: boolean;
  /** Slim HUD (coins + system buttons) for top bars that also carry filters. */
  compactHud?: boolean;
  title: ReactNode;
  onBack: () => void;
  /** Root tabs omit the back arrow because switching happens through the bottom tab bar. */
  showBack?: boolean;
  /** Extra controls rendered inside the top bar (filters, tabs…). */
  header?: ReactNode;
  /** Long content scrolls inside the frame; the app shell itself never scrolls. */
  scroll?: boolean;
  bodyClassName?: string;
  children: ReactNode;
}

/** Full-bleed meta screen: clean background art, back button, title and floating HUD. */
export function ScreenFrame({
  testId,
  background,
  backgroundPosition = 'center',
  backgroundFlip = false,
  title,
  onBack,
  showBack = true,
  onOpenCareer,
  onOpenEvsk,
  compactHud = false,
  header,
  scroll = false,
  bodyClassName = '',
  children,
}: ScreenFrameProps) {
  const career = useGameStore((s) => s.career);
  return (
    <section className="screen" data-testid={testId}>
      <div
        className="screen__bg"
        style={{
          backgroundImage: `url("${background}")`,
          backgroundPosition,
          transform: backgroundFlip ? 'scaleX(-1)' : undefined,
        }}
        aria-hidden="true"
      />
      <div className="screen__tint" aria-hidden="true" />

      <header className="screen__top">
        {showBack && (
          <button
            type="button"
            className="round-btn round-btn--square back-btn"
            data-testid="btn-back-hub"
            aria-label={t(career.lang, 'common.back')}
            onClick={() => {
              soundEngine.unlock();
              soundEngine.playUiClick();
              onBack();
            }}
          >
            <svg viewBox="0 0 32 32" aria-hidden="true" className="back-btn__arrow">
              <path
                d="M20 6 L9 16 L20 26"
                fill="none"
                stroke="#fff"
                strokeWidth={6}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        )}
        <h1 className="h-title">{title}</h1>
        {header}
        <MetaHud onOpenCareer={onOpenCareer} onOpenEvsk={onOpenEvsk} compact={compactHud} />
      </header>

      <div className={`screen__body${scroll ? ' screen__body--scroll' : ''} ${bodyClassName}`.trim()}>
        {children}
      </div>
    </section>
  );
}
