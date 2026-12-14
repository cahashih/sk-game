import { Check, Lock, Users } from 'lucide-react';
import { COACH_LIST } from '../../config/coaches';
import { TRAINING_CAMP_LIST } from '../../config/training';
import { soundEngine } from '../../audio/SoundEngine';
import { t } from '../../i18n';
import { useGameStore } from '../../store/gameStore';
import { ART } from '../art';
import { ArtIcon } from '../components/ArtIcon';
import { CampArt, StaffShell, type StaffTab } from '../components/StaffShell';

export interface CoachesProps {
  onOpenShop?: () => void;
  onBack?: () => void;
  onOpenCareer?: () => void;
  onOpenEvsk?: () => void;
  onSwitchTab?: (tab: StaffTab) => void;
}

function coachPerkShortKey(coachId: string): string {
  return `coaches.${coachId}_perkShort`;
}

const cap = (value: string): string => value[0].toUpperCase() + value.slice(1);

/** Screen 7, tab "Coaches": four glossy portrait cards + the training-camps ribbon (ref 07). */
export function Coaches({ onOpenShop, onBack, onOpenCareer, onOpenEvsk, onSwitchTab }: CoachesProps) {
  const career = useGameStore((s) => s.career);
  const hireCoach = useGameStore((s) => s.hireCoach);
  const setAssistantCoach = useGameStore((s) => s.setAssistantCoach);
  const runTrainingCamp = useGameStore((s) => s.runTrainingCamp);
  const restRecovery = useGameStore((s) => s.restRecovery);

  const lang = career.lang;
  const assistantCoach = COACH_LIST.find((c) => c.id === career.assistantCoachId);

  return (
    <StaffShell
      tab="coaches"
      onSwitchTab={onSwitchTab}
      onBack={onBack}
      onOpenCareer={onOpenCareer}
      onOpenEvsk={onOpenEvsk}
      bodyClassName="staff-body"
      scroll
    >
      {career.secondCoachSlotUnlocked ? (
        <div className="chip chip--cyan staff-note" data-testid="assistant-summary">
          <Users size={14} strokeWidth={3} />
          {`${t(lang, 'coaches.assistantCoach')}: ${
            assistantCoach ? t(lang, assistantCoach.nameKey) : t(lang, 'career.noAssistant')
          }`}
        </div>
      ) : (
        <button
          type="button"
          className="chip chip--amber slot-note"
          data-testid="assistant-slot-note"
          onClick={() => {
            soundEngine.unlock();
            soundEngine.playUiClick();
            onOpenShop?.();
          }}
        >
          <Lock size={14} strokeWidth={3} />
          {t(lang, 'coaches.secondSlotLocked')}
        </button>
      )}

      <div className="coach-grid">
        {COACH_LIST.map((coach) => {
          const isHead = career.activeCoachId === coach.id;
          const isAssistant =
            career.secondCoachSlotUnlocked && career.assistantCoachId === coach.id;

          return (
            <article
              key={coach.id}
              data-testid={`coach-card-${coach.id}`}
              className={`coach-card${isHead ? ' is-head' : ''}${isAssistant ? ' is-assistant' : ''}`}
            >
              <div className="coach-card__photo">
                <img src={ART.coach(coach.id)} alt={t(lang, coach.nameKey)} draggable={false} />
              </div>
              <div className="coach-card__name">{t(lang, coach.nameKey)}</div>
              <div className="coach-card__title">{t(lang, coach.titleKey)}</div>
              <span className="chip chip--perk" title={t(lang, coach.perkKey)}>
                {t(lang, coachPerkShortKey(coach.id))}
              </span>
              <div className="coach-card__stars" aria-label={`${coach.stars}/3`}>
                {Array.from({ length: 3 }, (_, idx) => (
                  <span key={idx} className={`coach-star${idx < coach.stars ? ' is-on' : ''}`} aria-hidden="true">
                    <svg viewBox="0 0 24 24">
                      <path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4 6.1 20.5l1.2-6.5L2.5 9.4l6.6-.9z" />
                    </svg>
                  </span>
                ))}
              </div>
              <div className="coach-card__desc">{t(lang, coach.descKey)}</div>

              <div className="coach-card__actions">
                <button
                  type="button"
                  data-testid={`hire-coach-${coach.id}`}
                  className={`gbtn gbtn--md coach-card__action${isHead ? ' gbtn--green' : ''}`}
                  aria-pressed={isHead}
                  disabled={isHead && career.coachContractRacesLeft > 0}
                  onClick={() => {
                    soundEngine.unlock();
                    const res = hireCoach(coach.id);
                    if (res.ok) soundEngine.playUiConfirm();
                  }}
                >
                  {isHead ? (
                    <>
                      <Check strokeWidth={3.4} />
                      {t(lang, 'coaches.activeCoach')}
                    </>
                  ) : coach.contractFeeCoins === 0 ? (
                    t(lang, 'common.free')
                  ) : (
                    <>
                      <ArtIcon src={ART.icon('coins')} alt="" className="gbtn__art" />
                      <span className="tabular-nums">
                        {t(lang, 'coaches.hireShort', { coins: coach.contractFeeCoins })}
                      </span>
                    </>
                  )}
                </button>

                {!isHead && (
                  <button
                    type="button"
                    data-testid={`assistant-coach-${coach.id}`}
                    className="gbtn gbtn--glass gbtn--sm coach-card__action"
                    aria-pressed={isAssistant}
                    onClick={() => {
                      soundEngine.unlock();
                      soundEngine.playUiClick();
                      if (!career.secondCoachSlotUnlocked) {
                        onOpenShop?.();
                        return;
                      }
                      const res = setAssistantCoach(isAssistant ? null : coach.id);
                      if (res.ok) soundEngine.playUiConfirm();
                    }}
                  >
                    {!career.secondCoachSlotUnlocked && <Lock strokeWidth={3} />}
                    {isAssistant
                      ? t(lang, 'coaches.removeAssistant')
                      : t(lang, 'coaches.setAssistantShort', { coins: coach.contractFeeCoins })}
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {/* Training camps ribbon: one-tap camps + rest (ref 07 bottom strip) */}
      <section className="camp-ribbon" aria-label={t(lang, 'training.ribbonTitle')}>
        <div className="camp-ribbon__title">{t(lang, 'training.ribbonTitle')}</div>
        {TRAINING_CAMP_LIST.map((camp) => (
          <button
            key={camp.id}
            type="button"
            className="camp-tile"
            data-testid={`camp-btn-${camp.id}`}
            onClick={() => {
              soundEngine.unlock();
              const res = runTrainingCamp(camp.id);
              if (res.ok) soundEngine.playUiConfirm();
            }}
          >
            <CampArt campId={camp.id} />
            <span className="camp-tile__label">{t(lang, `training.camp${cap(camp.id)}`)}</span>
          </button>
        ))}
        <button
          type="button"
          data-testid="btn-rest-recovery"
          className="gbtn gbtn--green camp-ribbon__rest"
          onClick={() => {
            soundEngine.unlock();
            soundEngine.playUiConfirm();
            restRecovery();
          }}
        >
          <ArtIcon src={ART.camp('ice')} alt="" className="gbtn__art" />
          {t(lang, 'training.restBtn')}
        </button>
      </section>
    </StaffShell>
  );
}
