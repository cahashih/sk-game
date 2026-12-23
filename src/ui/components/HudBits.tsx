import { useEffect } from 'react';
import { Volume2, VolumeX, X } from 'lucide-react';
import { INFINITE_COINS } from '../../config/athlete';
import { EVSK_RANKS } from '../../config/evsk';
import { soundEngine } from '../../audio/SoundEngine';
import { t, type SupportedLang } from '../../i18n';
import { useGameStore } from '../../store/gameStore';
import { portraitPath } from '../../config/appearance';
import { ART } from '../art';
import { ArtIcon } from './ArtIcon';

/** Language button cycles RU -> EN -> TR so every locale stays one tap away. */
const LANG_CYCLE: readonly SupportedLang[] = ['ru', 'en', 'tr'];

export function useHudModel() {
  const career = useGameStore((s) => s.career);
  const effectiveMuted = useGameStore((s) => s.effectiveMuted);
  const lastErrorKey = useGameStore((s) => s.lastErrorKey);
  const energyPct = Math.max(0, Math.min(100, Math.round(100 - career.fatigue)));
  const rankMeta = EVSK_RANKS[career.currentRank] ?? EVSK_RANKS.none;
  return {
    career,
    lang: career.lang as SupportedLang,
    effectiveMuted,
    lastErrorKey,
    energyPct,
    rankMeta,
    avatarSrc: portraitPath(career.category, career.faces?.[career.category]),
  };
}

export function cycleLanguage(lang: SupportedLang): SupportedLang {
  return LANG_CYCLE[(LANG_CYCLE.indexOf(lang) + 1) % LANG_CYCLE.length];
}

export function MuteButton({ compact = false }: { compact?: boolean }) {
  const career = useGameStore((s) => s.career);
  const effectiveMuted = useGameStore((s) => s.effectiveMuted);
  const toggleMute = useGameStore((s) => s.toggleMute);
  const lang = career.lang;
  const muted = career.soundMuted || effectiveMuted;
  return (
    <button
      type="button"
      className={`round-btn round-btn--sound${compact ? ' round-btn--sm' : ''}${muted ? ' is-muted' : ''}`}
      data-testid="audio-mute-btn"
      aria-pressed={career.soundMuted}
      aria-label={career.soundMuted ? t(lang, 'common.soundOff') : t(lang, 'common.soundOn')}
      data-effective-muted={effectiveMuted ? 'true' : 'false'}
      title={career.soundMuted ? t(lang, 'common.soundOff') : t(lang, 'common.soundOn')}
      onClick={() => {
        soundEngine.unlock();
        soundEngine.playUiClick();
        toggleMute();
      }}
    >
      {muted ? <VolumeX strokeWidth={2.8} /> : <Volume2 strokeWidth={2.8} />}
    </button>
  );
}

export function LangButton({ compact = false, className }: { compact?: boolean; className?: string }) {
  const career = useGameStore((s) => s.career);
  const setLanguage = useGameStore((s) => s.setLanguage);
  const lang = career.lang;
  const buttonClass =
    className === 'sr-only'
      ? 'sr-only'
      : `round-btn round-btn--text round-btn--lang${compact ? ' round-btn--sm' : ''}${className ? ` ${className}` : ''}`;
  return (
    <button
      type="button"
      className={buttonClass}
      data-testid="lang-toggle-btn"
      data-lang={lang}
      aria-label={t(lang, 'common.language')}
      title={t(lang, 'common.language')}
      onClick={() => {
        soundEngine.unlock();
        soundEngine.playUiClick();
        setLanguage(cycleLanguage(lang));
      }}
    >
      {lang.toUpperCase()}
    </button>
  );
}

function formatCoinsDisplay(coins: number): string {
  if (coins >= 1_000_000) return `${(coins / 1_000_000).toFixed(coins >= 10_000_000 ? 0 : 1)}M`;
  if (coins >= 100_000) return `${Math.floor(coins / 1_000)}K`;
  return String(coins);
}

export function CoinsPill({ testId = 'topbar-coins' }: { testId?: string }) {
  const career = useGameStore((s) => s.career);
  return (
    <span
      className="pill tabular-nums"
      data-testid={testId}
      data-coins={String(career.coins)}
      title={`${t(career.lang, 'common.coins')}: ${career.coins}`}
    >
      <ArtIcon src={ART.icon('coins')} alt="" className="pill__art" />
      {INFINITE_COINS ? '∞' : formatCoinsDisplay(career.coins)}
    </span>
  );
}

export function EnergyPill({ onOpenTraining }: { onOpenTraining?: () => void } = {}) {
  const career = useGameStore((s) => s.career);
  const energyPct = Math.max(0, Math.min(100, Math.round(100 - career.fatigue)));
  const title = t(career.lang, 'training.energyTooltip');
  const content = (
    <>
      <ArtIcon src={ART.icon('energy')} alt="" className="pill__art" />
      {energyPct}%
    </>
  );
  if (onOpenTraining) {
    return (
      <button
        type="button"
        className={`pill pill--energy tabular-nums${energyPct <= 25 ? ' is-low' : ''}`}
        data-testid="topbar-energy"
        title={title}
        aria-label={title}
        onClick={() => {
          soundEngine.unlock();
          soundEngine.playUiClick();
          onOpenTraining();
        }}
      >
        {content}
      </button>
    );
  }
  return (
    <span className="pill pill--energy tabular-nums" data-testid="topbar-energy" title={title}>
      {content}
    </span>
  );
}

/** Current EVSK rank shield; opens the rank book. */
export function RankShieldButton({
  testId,
  onOpen,
}: {
  testId: string;
  onOpen?: () => void;
}) {
  const career = useGameStore((s) => s.career);
  const rankMeta = EVSK_RANKS[career.currentRank] ?? EVSK_RANKS.none;
  const lang = career.lang;
  return (
    <button
      type="button"
      className="pill pill--rank"
      data-testid={testId}
      aria-label={`${t(lang, 'evsk.currentRank')}: ${t(lang, rankMeta.nameKey)}`}
      title={`${t(lang, 'evsk.currentRank')}: ${t(lang, rankMeta.nameKey)}`}
      onClick={() => {
        soundEngine.unlock();
        soundEngine.playUiClick();
        onOpen?.();
      }}
    >
      <ArtIcon src={ART.evskShield(career.currentRank)} alt="" className="pill__art pill__art--lg" />
      <span>{t(lang, rankMeta.shortKey)}</span>
    </button>
  );
}

/** Round avatar of the skater; opens the career profile. */
export function AvatarButton({
  testId = 'nav-career',
  caption,
  portrait,
  onOpen,
}: {
  testId?: string;
  caption?: string;
  portrait?: string;
  onOpen?: () => void;
}) {
  const career = useGameStore((s) => s.career);
  const avatarSrc = portraitPath(career.category, career.faces?.[career.category]);
  return (
    <button
      type="button"
      className="avatar-btn"
      data-testid={testId}
      aria-label={career.playerName}
      title={t(career.lang, 'nav.career')}
      onClick={() => {
        soundEngine.unlock();
        soundEngine.playUiClick();
        onOpen?.();
      }}
    >
      <span className="avatar-btn__frame">
        <ArtIcon src={portrait ?? avatarSrc} alt="" className="avatar-btn__photo" />
      </span>
      {caption ? <span className="avatar-btn__caption">{caption}</span> : null}
    </button>
  );
}

/** Floating error toast; rendered by the app shell above every non-race screen. */
export function ErrorToast() {
  const career = useGameStore((s) => s.career);
  const lastErrorKey = useGameStore((s) => s.lastErrorKey);
  const clearError = useGameStore((s) => s.clearError);

  useEffect(() => {
    if (!lastErrorKey || typeof window === 'undefined') return;
    const timer = window.setTimeout(() => clearError(), 4000);
    return () => window.clearTimeout(timer);
  }, [lastErrorKey, clearError]);

  if (!lastErrorKey) return null;

  return (
    <div className="toast" role="alert">
      <span>{t(career.lang, lastErrorKey)}</span>
      <button
        type="button"
        className="round-btn round-btn--sm toast__close"
        aria-label={t(career.lang, 'common.close')}
        onClick={clearError}
      >
        <X strokeWidth={3} />
      </button>
    </div>
  );
}
