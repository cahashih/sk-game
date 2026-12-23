import { Cloud, CloudOff, HelpCircle, RefreshCw, Settings } from 'lucide-react';
import { useState } from 'react';
import { soundEngine } from '../../audio/SoundEngine';
import { t, type SupportedLang } from '../../i18n';
import { getEffectiveAthleteStats } from '../../meta/careerLogic';
import { useGameStore } from '../../store/gameStore';
import { ART } from '../art';
import { click } from '../click';
import { ArtIcon } from './ArtIcon';
import {
  AvatarButton,
  CoinsPill,
  EnergyPill,
  LangButton,
  MuteButton,
  RankShieldButton,
} from './HudBits';

interface HeaderProps {
  lang: SupportedLang;
  portrait: string;
  onOpenCareer?: () => void;
  onOpenEvsk?: () => void;
  onOpenTraining?: () => void;
  onOpenLeaderboards: () => void;
  onOpenCoaches: () => void;
  onOpenHowToPlay?: () => void;
}

const LANG_OPTIONS: readonly SupportedLang[] = ['ru', 'en', 'tr'];

export function CampusHeader({
  lang,
  portrait,
  onOpenCareer,
  onOpenEvsk,
  onOpenTraining,
  onOpenLeaderboards,
  onOpenCoaches,
  onOpenHowToPlay,
}: HeaderProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const setLanguage = useGameStore((s) => s.setLanguage);
  const cloudSyncStatus = useGameStore((s) => s.cloudSyncStatus);
  const syncCloudNow = useGameStore((s) => s.syncCloudNow);

  return (
    <header className="hub-top">
      <div className="res-strip">
        <AvatarButton portrait={portrait} caption={t(lang, 'nav.career')} onOpen={onOpenCareer} />
        <RankShieldButton testId="nav-evsk" onOpen={onOpenEvsk} />
        <CoinsPill />
        <EnergyPill onOpenTraining={onOpenTraining} />
      </div>
      <div className="hub-rounds">
        {onOpenTraining && (
          <button
            type="button"
            className="round-btn round-btn--training"
            data-testid="nav-training"
            aria-label={t(lang, 'nav.training')}
            title={t(lang, 'nav.training')}
            onClick={click(onOpenTraining)}
          >
            <ArtIcon src={ART.icon('energy')} alt="" className="round-btn__art" />
            <span className="round-btn__text">{t(lang, 'nav.training')}</span>
          </button>
        )}
        <button
          type="button"
          className="round-btn round-btn--coaches"
          data-testid="nav-coaches"
          aria-label={t(lang, 'nav.coaches')}
          title={t(lang, 'nav.coaches')}
          onClick={click(onOpenCoaches)}
        >
          <ArtIcon src={ART.icon('coaches')} alt="" className="round-btn__art" />
          <span className="round-btn__text">{t(lang, 'nav.coaches')}</span>
        </button>
        <button
          type="button"
          className="round-btn round-btn--lb"
          data-testid="nav-leaderboards"
          aria-label={t(lang, 'nav.leaderboards')}
          title={t(lang, 'nav.leaderboards')}
          onClick={click(onOpenLeaderboards)}
        >
          <ArtIcon src={ART.icon('trophy')} alt="" className="round-btn__art" />
          <span className="round-btn__text">{t(lang, 'nav.leaderboards')}</span>
        </button>
        {onOpenHowToPlay && (
          <button
            type="button"
            className="round-btn round-btn--help"
            data-testid="hub-help-btn"
            aria-label={t(lang, 'howto.buttonLabel')}
            title={t(lang, 'howto.buttonLabel')}
            onClick={click(onOpenHowToPlay)}
          >
            <HelpCircle strokeWidth={2.5} />
          </button>
        )}
        <MuteButton />
        <button
          type="button"
          className={`round-btn round-btn--settings${settingsOpen ? ' is-active' : ''}`}
          data-testid="hub-settings-btn"
          aria-expanded={settingsOpen}
          aria-label={t(lang, 'hub.settings')}
          title={t(lang, 'hub.settings')}
          onClick={() => {
            soundEngine.unlock();
            soundEngine.playUiClick();
            setSettingsOpen((v) => !v);
          }}
        >
          <Settings strokeWidth={2.5} />
        </button>
      </div>

      {/* Kept mounted with hidden attribute so test/a11y queries find lang-toggle-btn cleanly */}
      <div
        className="panel hub-settings-popover"
        data-testid="hub-settings-popover"
        hidden={!settingsOpen}
      >
        <div className="hub-settings-row">
          <span>{t(lang, 'common.language')}</span>
          <div className="hub-lang-pills">
            {LANG_OPTIONS.map((code) => (
              <button
                key={code}
                type="button"
                className={`filter-pill${lang === code ? ' is-active' : ''}`}
                data-testid={`hub-lang-${code}`}
                onClick={() => {
                  soundEngine.unlock();
                  soundEngine.playUiClick();
                  setLanguage(code);
                }}
              >
                {code.toUpperCase()}
              </button>
            ))}
            <LangButton compact className="sr-only" />
          </div>
        </div>
        <div className="hub-settings-row hub-settings-row--sync">
          <span className="hub-sync-label">
            {cloudSyncStatus === 'offline' ? <CloudOff size={14} /> : <Cloud size={14} />}
            {t(
              lang,
              cloudSyncStatus === 'saved'
                ? 'cloud.saved'
                : cloudSyncStatus === 'syncing'
                  ? 'cloud.syncing'
                  : 'cloud.offline'
            )}
          </span>
          <button
            type="button"
            className="gbtn gbtn--glass gbtn--sm"
            data-testid="hub-sync-btn"
            onClick={() => void syncCloudNow()}
          >
            <RefreshCw size={13} />
            {t(lang, 'cloud.syncNow')}
          </button>
        </div>
      </div>
    </header>
  );
}

function computePctRing(val: number): number {
  return Math.max(20, Math.min(99, Math.round(45 + val * 2.2)));
}

export function AthleteRatings() {
  const career = useGameStore((s) => s.career);
  const lang = career.lang;
  const effStats = getEffectiveAthleteStats(career);

  const speedPct = computePctRing((effStats.pushPower + effStats.explosiveStart) * 0.5);
  const staminaPct = computePctRing(effStats.lactateThreshold);
  const controlPct = computePctRing((effStats.curveTech + effStats.composure) * 0.5);

  return (
    <div className="hub-rings" role="list">
      {[
        { label: t(lang, 'quickSetup.statSpeed'), pct: speedPct },
        { label: t(lang, 'quickSetup.statStamina'), pct: staminaPct },
        { label: t(lang, 'quickSetup.statControl'), pct: controlPct },
      ].map((ring) => (
        <div key={ring.label} className="stat-ring" role="listitem">
          <svg aria-hidden="true" viewBox="0 0 100 100" className="stat-ring__svg">
            <circle cx="50" cy="50" r="42" className="stat-ring__track" />
            <circle
              cx="50"
              cy="50"
              r="42"
              className="stat-ring__value"
              pathLength="100"
              strokeDasharray={`${ring.pct} 100`}
            />
          </svg>
          <b className="stat-ring__num tabular-nums">{ring.pct}%</b>
          <span className="stat-ring__label">{ring.label}</span>
        </div>
      ))}
    </div>
  );
}
