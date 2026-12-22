import { AlertTriangle, Flame, Play, X } from 'lucide-react';
import { soundEngine } from '../../audio/SoundEngine';
import { DISTANCES_CONFIG } from '../../config/distances';
import { getStadiumById } from '../../config/stadiums';
import { t } from '../../i18n';
import type { EventDto } from '../../sdk/backendClient';
import { useGameStore } from '../../store/gameStore';
import { applyArenaFallback, arenaMediaUrl } from '../art';
import { ModalPortal } from './ModalPortal';

export interface EventConfirmModalProps {
  event: EventDto | null;
  busy?: boolean;
  onConfirmStart: (event: EventDto) => void;
  onWarmupFirst: (event: EventDto) => void;
  onClose: () => void;
}

export function EventConfirmModal({
  event,
  busy = false,
  onConfirmStart,
  onWarmupFirst,
  onClose,
}: EventConfirmModalProps) {
  const lang = useGameStore((s) => s.career.lang);
  if (!event) return null;

  const stadium = getStadiumById(event.stadiumId);
  const distCfg = DISTANCES_CONFIG[event.distanceId];

  return (
    <ModalPortal open={Boolean(event)} onClose={busy ? undefined : onClose}>
      <div
        className="modal-layer"
        data-testid="event-confirm-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="event-confirm-title"
        onClick={(e) => {
          if (e.target === e.currentTarget && !busy) onClose();
        }}
      >
        <div className="panel event-modal">
        <button
          type="button"
          className="round-btn round-btn--sm modal__close"
          aria-label={t(lang, 'common.close')}
          onClick={() => {
            soundEngine.unlock();
            soundEngine.playUiClick();
            onClose();
          }}
        >
          <X strokeWidth={3} />
        </button>

        <div className="event-modal__warn">
          <AlertTriangle size={22} />
          <h2 id="event-confirm-title">{t(lang, 'events.confirmTitle')}</h2>
        </div>

        <div className="event-modal__info">
          <img
            src={arenaMediaUrl(stadium.media.localPath)}
            alt={t(lang, stadium.nameKey)}
            className="event-modal__thumb"
            width={640}
            height={360}
            decoding="async"
            draggable={false}
            onError={(e) => applyArenaFallback(e.currentTarget, stadium.media.fallbackSvgPath)}
          />
          <div>
            <div className="event-modal__name">{t(lang, event.nameKey)}</div>
            <div className="event-modal__meta">
              {t(lang, stadium.cityKey)} • {t(lang, distCfg.nameKey)} • {event.lapLengthM}{' '}
              {t(lang, 'common.metersShort')}
            </div>
          </div>
        </div>

        <p className="event-modal__copy">{t(lang, 'events.confirmBody')}</p>

        <div className="event-modal__actions">
          <button
            type="button"
            className="gbtn gbtn--gold gbtn--lg"
            data-testid="btn-confirm-event-start"
            disabled={busy}
            onClick={() => {
              soundEngine.unlock();
              soundEngine.playUiConfirm();
              onConfirmStart(event);
            }}
          >
            <Play size={18} fill="currentColor" />
            {t(lang, 'events.confirmStartBtn')}
          </button>

          <button
            type="button"
            className="gbtn gbtn--glass"
            data-testid="btn-confirm-event-warmup"
            disabled={busy}
            onClick={() => {
              soundEngine.unlock();
              soundEngine.playUiClick();
              onWarmupFirst(event);
            }}
          >
            <Flame size={16} />
            {t(lang, 'events.warmupBtn')}
          </button>

          <button
            type="button"
            className="gbtn gbtn--glass"
            disabled={busy}
            onClick={onClose}
          >
            {t(lang, 'common.cancel')}
          </button>
        </div>
      </div>
      </div>
    </ModalPortal>
  );
}
