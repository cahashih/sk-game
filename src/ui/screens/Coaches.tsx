import { CoachRoster } from '../components/CoachRoster';
import { getCampXpMultiplier } from '../../meta/careerLogic';
import { Lock, Users } from 'lucide-react';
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

const cap = (value: string): string => value[0].toUpperCase() + value.slice(1);

export function Coaches({
  onOpenShop,
  onBack,
  onOpenCareer,
  onOpenEvsk,
  onSwitchTab,
}: CoachesProps) {
  const career = useGameStore((s) => s.career);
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

      <CoachRoster onOpenShop={onOpenShop} />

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
            <small className="camp-cost">
              +{Math.round(camp.statXpGain * getCampXpMultiplier(career))} XP · {camp.costCoins}
              <img src={ART.icon('coins')} alt="" />
            </small>
            <span className="camp-tile__label">{t(lang, `training.camp${cap(camp.id)}`)}</span>
          </button>
        ))}
        <button
          type="button"
          data-testid="btn-rest-recovery"
          className="gbtn gbtn--green camp-ribbon__rest"
          disabled={career.fatigue <= 0}
          onClick={() => {
            soundEngine.unlock();
            soundEngine.playUiConfirm();
            restRecovery();
          }}
        >
          <ArtIcon src={ART.icon('energy')} alt="" className="gbtn__art" />
          {career.fatigue <= 0 ? t(lang, 'training.energyFull') : t(lang, 'training.restBtn')}
        </button>
      </section>
    </StaffShell>
  );
}
