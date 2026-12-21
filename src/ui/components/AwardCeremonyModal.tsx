import { Award, Trophy } from 'lucide-react';
import { useState } from 'react';
import { soundEngine } from '../../audio/SoundEngine';
import { DISTANCES_CONFIG } from '../../config/distances';
import { getStadiumById } from '../../config/stadiums';
import { t } from '../../i18n';
import type { PendingAwardDto } from '../../sdk/backendClient';
import { useGameStore } from '../../store/gameStore';
import { ART } from '../art';
import { ArtIcon } from './ArtIcon';
import { ModalPortal } from './ModalPortal';

export interface AwardCeremonyModalProps {
  award: PendingAwardDto | null;
}

export function AwardCeremonyModal({ award }: AwardCeremonyModalProps) {
  const lang = useGameStore((s) => s.career.lang);
  const claimEventAward = useGameStore((s) => s.claimEventAward);
  const [claiming, setClaiming] = useState(false);

  if (!award) return null;

  const stadium = getStadiumById(award.stadiumId);
  const distCfg = DISTANCES_CONFIG[award.distanceId];
  const pctDisplay = Math.max(1, Math.min(100, Math.round(award.percentile * 100)));

  const handleClaim = async () => {
    if (claiming) return;
    setClaiming(true);
    soundEngine.unlock();
    soundEngine.playPersonalBest();
    try {
      await claimEventAward(award.eventId);
    } finally {
      setClaiming(false);
    }
  };

  return (
    <ModalPortal open={Boolean(award)}>
      <div
        className="modal-layer"
        data-testid="award-ceremony-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="award-ceremony-title"
      >
        <div className="panel award-modal">
        <div className="award-modal__crown">
          <Trophy size={40} color="#fde047" />
        </div>
        <h2 id="award-ceremony-title" className="award-modal__title">
          {t(lang, 'awards.ceremonyTitle')}
        </h2>
        <div className="award-modal__event">{t(lang, award.nameKey)}</div>
        <div className="award-modal__meta">
          {t(lang, stadium.cityKey)} • {t(lang, distCfg.nameKey)}
        </div>

        <div className="award-modal__rank">
          <span className="chip chip--gold tabular-nums">
            {t(lang, 'awards.finalPlace', { rank: award.rank })}
          </span>
          <span className="chip chip--cyan tabular-nums">
            {t(lang, 'awards.topPercent', { pct: pctDisplay })}
          </span>
        </div>

        <div className="award-modal__rewards">
          <span className="results__chip results__chip--coins tabular-nums">
            <ArtIcon src={ART.icon('coins')} />+{award.coins}
          </span>
          <span className="results__chip results__chip--rating tabular-nums">
            <ArtIcon src={ART.icon('trophy')} />+{award.rating}
          </span>
          {award.trophyId && (
            <span className="chip chip--amber">
              <Award size={15} />
              {t(lang, 'awards.trophyEarned')}
            </span>
          )}
        </div>

        <button
          type="button"
          className="gbtn gbtn--gold gbtn--lg award-modal__cta"
          data-testid="btn-claim-event-award"
          disabled={claiming}
          onClick={handleClaim}
        >
          {t(lang, 'awards.claimBtn')}
        </button>
      </div>
      </div>
    </ModalPortal>
  );
}
