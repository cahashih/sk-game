import { Flag, Gauge, HelpCircle, Play, X } from 'lucide-react';
import { t, type SupportedLang } from '../../i18n';
import { ModalPortal } from './ModalPortal';

export interface HowToPlayModalProps {
  open: boolean;
  lang: SupportedLang;
  onClose: () => void;
}

/** Friendly 3-step illustrated skating guide for newcomers and kids. */
export function HowToPlayModal({ open, lang, onClose }: HowToPlayModalProps) {
  if (!open) return null;
  return (
    <ModalPortal open={open} onClose={onClose}>
      <div
        className="modal-layer"
        data-testid="howto-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="howto-title"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="panel howto-modal">
          <button
            type="button"
            className="round-btn round-btn--sm modal__close"
            data-testid="btn-close-howto"
            aria-label={t(lang, 'common.close')}
            onClick={onClose}
          >
            <X strokeWidth={3} />
          </button>

          <div className="howto-modal__head">
            <HelpCircle size={22} />
            <h2 id="howto-title">{t(lang, 'howto.title')}</h2>
          </div>

          <div className="howto-steps">
            <div className="howto-step howto-step--start">
              <span className="howto-step__badge">
                <Play size={18} fill="currentColor" />
              </span>
              <div>
                <h3>{t(lang, 'howto.step1Title')}</h3>
                <p>{t(lang, 'howto.step1Body')}</p>
              </div>
            </div>

            <div className="howto-step howto-step--turn">
              <span className="howto-step__badge">
                <Flag size={18} />
              </span>
              <div>
                <h3>{t(lang, 'howto.step2Title')}</h3>
                <p>{t(lang, 'howto.step2Body')}</p>
              </div>
            </div>

            <div className="howto-step howto-step--power">
              <span className="howto-step__badge">
                <Gauge size={18} />
              </span>
              <div>
                <h3>{t(lang, 'howto.step3Title')}</h3>
                <p>{t(lang, 'howto.step3Body')}</p>
              </div>
            </div>
          </div>

          <button
            type="button"
            className="gbtn gbtn--green gbtn--lg howto-modal__cta"
            data-testid="btn-howto-got-it"
            onClick={onClose}
          >
            {t(lang, 'howto.gotIt')}
          </button>
        </div>
      </div>
    </ModalPortal>
  );
}
