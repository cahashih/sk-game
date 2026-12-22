import type { ReactNode } from 'react';
import { Camera, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { t } from '../../i18n';
import { cameraLabels } from './cameraOptions';

import type { RaceHudProps } from '../RaceHud';
type Props = Pick<
  RaceHudProps,
  | 'lang'
  | 'isPaused'
  | 'onTogglePause'
  | 'onToggleMute'
  | 'soundMuted'
  | 'effectiveMuted'
  | 'cameraPref'
  | 'isMobileViewport'
  | 'onToggleCamera'
  | 'onExitRace'
>;
export function RaceMenu({
  lang,
  isPaused,
  onTogglePause,
  onToggleMute,
  soundMuted,
  effectiveMuted,
  cameraPref,
  isMobileViewport,
  onToggleCamera,
}: Props) {
  return (
    <div className="race-hud__float">
      <button
        type="button"
        className="hud-float-btn"
        data-testid="btn-race-pause"
        onClick={onTogglePause}
        aria-label={isPaused ? t(lang, 'common.resume') : t(lang, 'race.pauseBtn')}
        title={isPaused ? t(lang, 'common.resume') : t(lang, 'race.pauseBtn')}
      >
        {isPaused ? <Play size={20} /> : <Pause size={20} />}
      </button>

      <button
        type="button"
        className={`hud-float-btn hud-float-btn--camera${cameraPref === 'chase_cam' ? ' is-on' : ''}`}
        data-testid="btn-race-camera"
        data-camera={cameraPref}
        onClick={onToggleCamera}
        aria-pressed={cameraPref === 'chase_cam'}
        aria-label={t(lang, 'quickSetup.camera')}
        title={t(lang, 'quickSetup.camera')}
      >
        <Camera size={20} />
        {!isMobileViewport && (
          <span className="hud-float-btn__label">{t(lang, cameraLabels[cameraPref])}</span>
        )}
      </button>
      <button
        type="button"
        className="hud-float-btn"
        data-testid="audio-mute-btn"
        aria-pressed={soundMuted}
        data-effective-muted={effectiveMuted ? 'true' : 'false'}
        onClick={onToggleMute}
        aria-label={soundMuted ? t(lang, 'common.soundOff') : t(lang, 'common.soundOn')}
        title={soundMuted ? t(lang, 'common.soundOff') : t(lang, 'common.soundOn')}
      >
        {soundMuted || effectiveMuted ? <VolumeX size={20} /> : <Volume2 size={20} />}
      </button>
    </div>
  );
}
export function PauseDialog({
  lang,
  onTogglePause,
  onToggleMute,
  soundMuted,
  onExitRace,
  isLiveOnline = false,
  children,
}: Props & { isLiveOnline?: boolean; children?: ReactNode }) {
  return (
    <div
      className="race-pause"
      data-testid="race-pause-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={t(lang, 'common.paused')}
    >
      <div className="race-pause__card">
        <h2 className="race-pause__title">{t(lang, 'common.paused')}</h2>
        {isLiveOnline && (
          <p className="race-pause__notice" data-testid="online-pause-notice">
            {t(lang, 'online.pauseNotice')}
          </p>
        )}
        {children}
        <button
          type="button"
          className="gbtn gbtn--green gbtn--lg"
          data-testid="btn-race-resume"
          onClick={onTogglePause}
        >
          <Play size={16} />
          {t(lang, 'common.resume')}
        </button>
        <button
          type="button"
          className="gbtn gbtn--glass"
          data-testid="btn-race-sound"
          onClick={onToggleMute}
        >
          {soundMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          {soundMuted ? t(lang, 'common.soundOff') : t(lang, 'common.soundOn')}
        </button>
        <button
          type="button"
          className="gbtn gbtn--red"
          data-testid="btn-race-exit"
          onClick={onExitRace}
        >
          {t(lang, 'race.exitRace')}
        </button>
      </div>
    </div>
  );
}
