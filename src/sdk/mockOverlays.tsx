import { useEffect, useState, type CSSProperties } from 'react';
import { t, type SupportedLang } from '../i18n';
import { formatRaceTime } from '../ui/format';
import { type ExtendedMockOverlay, platformService } from './platform';

export interface MockOverlaysProps {
  lang?: SupportedLang;
}

const backdropStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 9999,
  backgroundColor: 'rgba(2, 6, 23, 0.82)',
  backdropFilter: 'blur(6px)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: '16px',
};

const cardStyle: CSSProperties = {
  width: '100%',
  maxWidth: '420px',
  backgroundColor: '#0f172a',
  border: '1px solid #38bdf8',
  borderRadius: '14px',
  padding: '20px',
  color: '#f8fafc',
  boxShadow: '0 20px 50px rgba(0, 0, 0, 0.55)',
  display: 'flex',
  flexDirection: 'column',
  gap: '12px',
};

const primaryBtnStyle: CSSProperties = {
  padding: '10px 16px',
  borderRadius: '10px',
  border: 'none',
  backgroundColor: '#0284c7',
  color: '#ffffff',
  fontWeight: 700,
  fontSize: '14px',
  cursor: 'pointer',
};

const secondaryBtnStyle: CSSProperties = {
  padding: '10px 14px',
  borderRadius: '10px',
  border: '1px solid #475569',
  backgroundColor: '#1e293b',
  color: '#e2e8f0',
  fontWeight: 600,
  fontSize: '14px',
  cursor: 'pointer',
};

export function MockOverlays({ lang = 'ru' }: MockOverlaysProps) {
  const [overlay, setOverlay] = useState<ExtendedMockOverlay | null>(() =>
    platformService.getCurrentMockOverlay()
  );

  useEffect(() => {
    return platformService.subscribeMockOverlay(setOverlay);
  }, []);

  if (!overlay) return null;

  if (overlay.type === 'rewarded' || overlay.type === 'interstitial') {
    const isRewarded = overlay.type === 'rewarded';
    return (
      <div style={backdropStyle}>
        <div
          data-testid="mock-ad-modal"
          role="dialog"
          aria-modal="true"
          style={cardStyle}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ fontSize: '16px', color: '#38bdf8' }}>
              {overlay.title || t(lang, 'mock.adTitle')}
            </strong>
            <span
              style={{
                fontSize: '12px',
                padding: '2px 8px',
                borderRadius: '999px',
                backgroundColor: '#1e293b',
                color: '#7dd3fc',
              }}
            >
              {isRewarded ? 'REWARDED' : 'INTERSTITIAL'}
            </span>
          </div>

          <p style={{ margin: 0, fontSize: '14px', color: '#cbd5e1', lineHeight: 1.45 }}>
            {overlay.subtitle}
          </p>

          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '6px' }}>
            {isRewarded && (
              <button
                type="button"
                data-testid="mock-ad-cancel-btn"
                style={secondaryBtnStyle}
                onClick={() => platformService.resolveMockOverlay(false)}
              >
                {t(lang, 'common.cancel')}
              </button>
            )}
            <button
              type="button"
              data-testid="mock-ad-complete-btn"
              style={primaryBtnStyle}
              onClick={() => platformService.resolveMockOverlay(true)}
            >
              {isRewarded ? t(lang, 'mock.claimReward') : t(lang, 'mock.close')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (overlay.type === 'iap') {
    return (
      <div style={backdropStyle}>
        <div
          data-testid="mock-iap-modal"
          role="dialog"
          aria-modal="true"
          style={cardStyle}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ fontSize: '16px', color: '#38bdf8' }}>
              {overlay.title || t(lang, 'mock.iapTitle')}
            </strong>
            {overlay.priceLabel && (
              <span
                style={{
                  fontSize: '14px',
                  fontWeight: 700,
                  padding: '3px 10px',
                  borderRadius: '999px',
                  backgroundColor: '#0c4a6e',
                  color: '#e0f2fe',
                }}
              >
                {overlay.priceLabel}
              </span>
            )}
          </div>

          <p style={{ margin: 0, fontSize: '14px', color: '#cbd5e1', lineHeight: 1.45 }}>
            {overlay.subtitle}
          </p>

          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '6px' }}>
            <button
              type="button"
              data-testid="mock-iap-cancel-btn"
              style={secondaryBtnStyle}
              onClick={() => platformService.resolveMockOverlay(false)}
            >
              {t(lang, 'common.cancel')}
            </button>
            <button
              type="button"
              data-testid="mock-iap-confirm-btn"
              style={primaryBtnStyle}
              onClick={() => platformService.resolveMockOverlay(true)}
            >
              {t(lang, 'mock.completePurchase')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const distLabel = overlay.rankPayload
    ? t(lang, `distances.${overlay.rankPayload.distanceId}`)
    : null;
  const timeFormatted = overlay.rankPayload
    ? formatRaceTime(overlay.rankPayload.timeSec)
    : null;

  return (
    <div style={backdropStyle}>
      <div
        data-testid="mock-share-modal"
        role="dialog"
        aria-modal="true"
        style={cardStyle}
      >
        <strong style={{ fontSize: '16px', color: '#38bdf8' }}>
          {overlay.title || t(lang, 'mock.shareTitle')}
        </strong>

        <div
          style={{
            padding: '12px',
            borderRadius: '10px',
            backgroundColor: '#1e293b',
            border: '1px solid #334155',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          }}
        >
          {overlay.stadiumName && (
            <div style={{ fontSize: '13px', color: '#94a3b8' }}>{overlay.stadiumName}</div>
          )}
          {(distLabel || timeFormatted) && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <span style={{ fontWeight: 700, fontSize: '15px' }}>{distLabel}</span>
              <span className="tabular-nums" style={{ fontWeight: 800, fontSize: '18px', color: '#38bdf8' }}>
                {timeFormatted}
              </span>
            </div>
          )}
          {overlay.rankLabel && (
            <div style={{ fontSize: '13px', fontWeight: 700, color: '#fbbf24' }}>
              {overlay.rankLabel}
            </div>
          )}
          {overlay.shareMessage && (
            <div style={{ fontSize: '12px', color: '#cbd5e1', wordBreak: 'break-word' }}>
              {overlay.shareMessage}
            </div>
          )}
        </div>

        {overlay.ghostEncoded && (
          <code
            data-testid="ghost-share-link"
            data-ghost={`#ghost=${overlay.ghostEncoded}`}
            style={{
              display: 'block',
              padding: '8px 10px',
              borderRadius: '8px',
              backgroundColor: '#020617',
              color: '#7dd3fc',
              fontSize: '11px',
              wordBreak: 'break-all',
              userSelect: 'text',
            }}
          >
            #ghost={overlay.ghostEncoded}
          </code>
        )}

        <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '6px' }}>
          <button
            type="button"
            data-testid="mock-share-close-btn"
            style={secondaryBtnStyle}
            onClick={() => platformService.resolveMockOverlay(false)}
          >
            {t(lang, 'mock.close')}
          </button>
          <button
            type="button"
            data-testid="mock-share-confirm-btn"
            style={primaryBtnStyle}
            onClick={() => platformService.resolveMockOverlay(true)}
          >
            {t(lang, 'mock.publishPost')}
          </button>
        </div>
      </div>
    </div>
  );
}
