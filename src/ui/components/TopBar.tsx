import {
  Award,
  Coins,
  Dumbbell,
  Flame,
  Globe,
  MapPin,
  Medal,
  Play,
  ShoppingBag,
  Trophy,
  User,
  Users,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import { EVSK_RANKS } from '../../config/evsk';
import { soundEngine } from '../../audio/SoundEngine';
import { t, type SupportedLang } from '../../i18n';
import { useGameStore } from '../../store/gameStore';

export type AppTab =
  | 'quick'
  | 'career'
  | 'stadiums'
  | 'training'
  | 'workshop'
  | 'coaches'
  | 'evsk'
  | 'leaderboards'
  | 'shop';

export interface TopBarProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  inRace?: boolean;
}

const NAV_ITEMS: ReadonlyArray<{
  tab: AppTab;
  testId: string;
  labelKey: string;
  icon: typeof Play;
}> = [
  { tab: 'quick', testId: 'btn-quick-race', labelKey: 'nav.quick', icon: Play },
  { tab: 'career', testId: 'nav-career', labelKey: 'nav.career', icon: User },
  { tab: 'stadiums', testId: 'nav-stadiums', labelKey: 'nav.stadiums', icon: MapPin },
  { tab: 'training', testId: 'nav-training', labelKey: 'nav.training', icon: Dumbbell },
  { tab: 'workshop', testId: 'nav-workshop', labelKey: 'nav.workshop', icon: Wrench },
  { tab: 'coaches', testId: 'nav-coaches', labelKey: 'nav.coaches', icon: Users },
  { tab: 'evsk', testId: 'nav-evsk', labelKey: 'nav.evsk', icon: Award },
  { tab: 'leaderboards', testId: 'nav-leaderboards', labelKey: 'nav.leaderboards', icon: Trophy },
  { tab: 'shop', testId: 'nav-shop', labelKey: 'nav.shop', icon: ShoppingBag },
];

export function TopBar({ activeTab, onSelectTab, inRace = false }: TopBarProps) {
  const career = useGameStore((s) => s.career);
  const effectiveMuted = useGameStore((s) => s.effectiveMuted);
  const lastErrorKey = useGameStore((s) => s.lastErrorKey);
  const toggleMute = useGameStore((s) => s.toggleMute);
  const setLanguage = useGameStore((s) => s.setLanguage);
  const clearError = useGameStore((s) => s.clearError);

  const lang: SupportedLang = career.lang;
  const rankMeta = EVSK_RANKS[career.currentRank] ?? EVSK_RANKS.none;

  const handleToggleLang = () => {
    soundEngine.unlock();
    soundEngine.playUiClick();
    setLanguage(lang === 'ru' ? 'en' : 'ru');
  };

  return (
    <header className="topbar">
      <div className="topbar-row">
        <div className="brand-pill">
          <Medal size={18} color="#38bdf8" />
          <span>{t(lang, 'game.title')}</span>
        </div>

        <div className="resource-strip">
          <span
            data-testid="topbar-coins"
            className="stat-chip tabular-nums"
            title={t(lang, 'common.coins')}
          >
            <Coins size={13} color="#fbbf24" />
            {career.coins}
          </span>
          <span className="stat-chip tabular-nums" title={t(lang, 'common.rating')}>
            <Trophy size={13} color="#38bdf8" />
            {career.ratingPoints}
          </span>
          <span className="stat-chip" title={t(lang, 'evsk.currentRank')}>
            <Award size={13} color="#22c55e" />
            {t(lang, rankMeta.shortKey)}
          </span>
          <span className="stat-chip tabular-nums">
            <Flame size={13} color={career.fatigue > 75 ? '#ef4444' : '#f59e0b'} />
            {Math.round(career.fatigue)}%
          </span>
          <span className="stat-chip tabular-nums">
            {t(lang, 'common.day')} {career.day}
          </span>

          <button
            type="button"
            className="icon-btn"
            data-testid="audio-mute-btn"
            aria-pressed={career.soundMuted}
            data-effective-muted={effectiveMuted ? 'true' : 'false'}
            onClick={() => {
              soundEngine.unlock();
              toggleMute();
            }}
            title={career.soundMuted ? t(lang, 'common.soundOff') : t(lang, 'common.soundOn')}
          >
            {career.soundMuted || effectiveMuted ? (
              <VolumeX size={14} color="#f87171" />
            ) : (
              <Volume2 size={14} color="#38bdf8" />
            )}
            <span>{career.soundMuted ? t(lang, 'common.soundOff') : t(lang, 'common.soundOn')}</span>
          </button>

          <button
            type="button"
            className="icon-btn"
            data-testid="lang-toggle-btn"
            data-lang={lang}
            onClick={handleToggleLang}
            title={t(lang, 'common.language')}
          >
            <Globe size={14} color="#38bdf8" />
            <span>{lang.toUpperCase()}</span>
          </button>

          {lang !== 'tr' && (
            <button
              type="button"
              className="icon-btn"
              data-testid="lang-btn-tr"
              onClick={() => {
                soundEngine.unlock();
                soundEngine.playUiClick();
                setLanguage('tr');
              }}
              style={{ padding: '6px 8px' }}
            >
              TR
            </button>
          )}
        </div>
      </div>

      {!inRace && (
        <nav className="nav-rail" aria-label="Main navigation">
          {NAV_ITEMS.map(({ tab, testId, labelKey, icon: Icon }) => {
            const isActive = activeTab === tab;
            return (
              <button
                key={tab}
                type="button"
                data-testid={testId}
                className={`nav-tab${isActive ? ' active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => {
                  soundEngine.unlock();
                  soundEngine.playUiClick();
                  onSelectTab(tab);
                }}
              >
                <Icon size={14} />
                <span>{t(lang, labelKey)}</span>
              </button>
            );
          })}
        </nav>
      )}

      {lastErrorKey && (
        <div
          role="alert"
          data-testid="error-toast"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            padding: '7px 12px',
            borderRadius: '10px',
            backgroundColor: 'rgba(127, 29, 29, 0.92)',
            border: '1px solid #f87171',
            fontSize: '12px',
            fontWeight: 700,
            color: '#fef2f2',
          }}
        >
          <span>{t(lang, lastErrorKey)}</span>
          <button
            type="button"
            onClick={clearError}
            aria-label={t(lang, 'common.close')}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#fef2f2',
              cursor: 'pointer',
              display: 'inline-flex',
              padding: '2px',
            }}
          >
            <X size={14} />
          </button>
        </div>
      )}
    </header>
  );
}
