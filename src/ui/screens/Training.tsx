import { AlertTriangle, Sparkles } from 'lucide-react';
import { TRAINING_CAMP_LIST } from '../../config/training';
import { soundEngine } from '../../audio/SoundEngine';
import { t } from '../../i18n';
import { getCampXpMultiplier, isHighFatigue } from '../../meta/careerLogic';
import { useGameStore } from '../../store/gameStore';
import { ART } from '../art';
import { ArtIcon } from '../components/ArtIcon';
import { CampArt, StaffShell, type StaffTab } from '../components/StaffShell';

const cap = (value: string): string => value[0].toUpperCase() + value.slice(1);

export interface TrainingProps {
  onBack?: () => void;
  onOpenCareer?: () => void;
  onOpenEvsk?: () => void;
  onSwitchTab?: (tab: StaffTab) => void;
}

/** Screen 7, tab "Camps": form & fatigue meters, illustrated camp cards and recovery. */
export function Training({ onBack, onOpenCareer, onOpenEvsk, onSwitchTab }: TrainingProps) {
  const career = useGameStore((s) => s.career);
  const runTrainingCamp = useGameStore((s) => s.runTrainingCamp);
  const restRecovery = useGameStore((s) => s.restRecovery);
  const claimRewarded = useGameStore((s) => s.claimRewarded);

  const lang = career.lang;
  const highFatigue = isHighFatigue(career.fatigue);
  const xpMult = getCampXpMultiplier(career);

  return (
    <StaffShell
      tab="training"
      onSwitchTab={onSwitchTab}
      onBack={onBack}
      onOpenCareer={onOpenCareer}
      onOpenEvsk={onOpenEvsk}
      bodyClassName="staff-body"
      scroll
    >
      <section className="panel condition-panel">
        <div className="condition-panel__row">
          <div className="condition">
            <div className="condition__head">
              <span>{t(lang, 'training.form')}</span>
              <span className="tabular-nums" style={{ color: '#bbf7d0' }}>
                {career.form > 0 ? `+${career.form}` : career.form}
              </span>
            </div>
            <span className="meter meter--form" role="presentation">
              <span
                className="meter__fill meter__fill--green"
                style={{ width: `${Math.round(((career.form + 20) / 35) * 100)}%` }}
              />
            </span>
          </div>
          <div className="condition">
            <div className="condition__head">
              <span>{t(lang, 'training.fatigue')}</span>
              <span
                data-testid="fatigue-value"
                className="tabular-nums"
                style={{ color: highFatigue ? '#ffb4b4' : '#bae6fd' }}
              >
                {Math.round(career.fatigue)}%
              </span>
            </div>
            <span className="meter meter--form" role="presentation">
              <span
                className={`meter__fill ${highFatigue ? 'meter__fill--red' : ''}`}
                style={{ width: `${Math.round(career.fatigue)}%` }}
              />
            </span>
          </div>
          <div className="condition-panel__rest">
            <button
              type="button"
              data-testid="btn-rest-recovery"
              className="gbtn gbtn--green gbtn--md"
              disabled={career.fatigue <= 0}
              onClick={() => {
                soundEngine.unlock();
                soundEngine.playUiConfirm();
                restRecovery();
              }}
            >
              {career.fatigue <= 0 ? t(lang, 'training.energyFull') : t(lang, 'training.restBtn')}
            </button>
            <button
              type="button"
              data-testid="btn-instant-recovery"
              className="gbtn gbtn--gold gbtn--sm"
              disabled={career.fatigue <= 0}
              onClick={() => {
                soundEngine.unlock();
                void claimRewarded('instant_recovery');
              }}
            >
              {career.fatigue > 0 && <Sparkles strokeWidth={3} />}
              {career.fatigue <= 0
                ? t(lang, 'training.energyFull')
                : t(lang, 'training.instantRecoveryBtn')}
            </button>
          </div>
        </div>
        <div className="condition-panel__note">{t(lang, 'training.restDesc')}</div>

        {highFatigue && (
          <div
            className="alert-banner"
            data-testid="training-fatigue-warning"
            role="alert"
            style={{ marginTop: 'calc(8 * var(--u))' }}
          >
            <AlertTriangle size={18} strokeWidth={3} />
            <span>{t(lang, 'training.fatigueWarning', { pct: Math.round(career.fatigue) })}</span>
          </div>
        )}
      </section>

      <div className="training-grid">
        {TRAINING_CAMP_LIST.map((camp) => {
          const xpVal = Math.round(camp.statXpGain * xpMult);
          const tooTired = highFatigue && camp.fatigueDelta > 0;
          return (
            <article key={camp.id} className="camp-card">
              <div className="camp-card__art">
                <CampArt campId={camp.id} />
              </div>
              <div className="camp-card__name">{t(lang, `training.camp${cap(camp.id)}`)}</div>
              <div className="camp-card__desc">{t(lang, `training.${camp.id}_desc`)}</div>
              <div className="camp-card__badges">
                {camp.primaryStats.map((stat) => (
                  <span key={stat} className="chip tabular-nums">
                    {t(lang, `stats.${stat}`)} +{xpVal} XP
                  </span>
                ))}
                <span className={`chip tabular-nums ${camp.formDelta < 0 ? 'chip--red' : 'chip--green'}`}>
                  {camp.formDelta >= 0 ? '+' : ''}
                  {camp.formDelta} {t(lang, 'training.form')}
                </span>
                <span className={`chip tabular-nums ${tooTired ? 'chip--red' : 'chip--amber'}`}>
                  +{camp.fatigueDelta}% {t(lang, 'training.fatigue')}
                </span>
              </div>
              <button
                type="button"
                data-testid={`camp-btn-${camp.id}`}
                className="gbtn gbtn--md camp-card__action"
                onClick={() => {
                  soundEngine.unlock();
                  const res = runTrainingCamp(camp.id);
                  if (res.ok) soundEngine.playUiConfirm();
                }}
              >
                <ArtIcon src={ART.icon('coins')} alt="" className="gbtn__art" />
                <span className="tabular-nums">
                  {t(lang, 'training.startCamp', { coins: camp.costCoins })}
                </span>
              </button>
            </article>
          );
        })}
      </div>
    </StaffShell>
  );
}
