import { useState, type ReactNode } from 'react';
import { Camera, HelpCircle, Pause, Play, Volume2, VolumeX } from 'lucide-react';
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
  sessionKind,
  onOpenHowToPlay,
  children,
}: Props & {
  isLiveOnline?: boolean;
  sessionKind?: 'regular' | 'event_warmup' | 'event_official';
  onOpenHowToPlay?: () => void;
  children?: ReactNode;
}) {
  const [confirmForfeit, setConfirmForfeit] = useState(false);
  const isOfficialEvent = sessionKind === 'event_official';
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
        {onOpenHowToPlay && (
          <button
            type="button"
            className="gbtn gbtn--glass"
            data-testid="btn-pause-howto"
            onClick={onOpenHowToPlay}
          >
            <HelpCircle size={16} />
            {t(lang, 'howto.buttonLabel')}
          </button>
        )}
        <button
          type="button"
          className="gbtn gbtn--glass"
          data-testid="btn-race-sound"
          onClick={onToggleMute}
        >
          {soundMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          {soundMuted ? t(lang, 'common.soundOff') : t(lang, 'common.soundOn')}
        </button>
        {isOfficialEvent && confirmForfeit ? (
          <div className="race-pause__forfeit" data-testid="pause-forfeit-confirm">
            <p className="race-pause__notice race-pause__notice--warn">
              {t(lang, 'events.forfeitExitWarn')}
            </p>
            <div className="race-pause__forfeit-actions">
              <button
                type="button"
                className="gbtn gbtn--red gbtn--sm"
                data-testid="btn-race-exit-confirm"
                onClick={onExitRace}
              >
                {t(lang, 'events.confirmExitBtn')}
              </button>
              <button
                type="button"
                className="gbtn gbtn--glass gbtn--sm"
                onClick={() => setConfirmForfeit(false)}
              >
                {t(lang, 'common.cancel')}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            className="gbtn gbtn--red"
            data-testid="btn-race-exit"
            onClick={() => {
              if (isOfficialEvent) {
                setConfirmForfeit(true);
              } else {
                onExitRace();
              }
            }}
          >
            {t(lang, 'race.exitRace')}
          </button>
        )}
      </div>
    </div>
  );
}
