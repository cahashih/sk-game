import { Check, Lock, ShoppingBag, Star, UserCheck, Users } from 'lucide-react';
import { COACH_LIST } from '../../config/coaches';
import { soundEngine } from '../../audio/SoundEngine';
import { t } from '../../i18n';
import { useGameStore } from '../../store/gameStore';

export interface CoachesProps {
  onOpenShop: () => void;
}

export function Coaches({ onOpenShop }: CoachesProps) {
  const career = useGameStore((s) => s.career);
  const hireCoach = useGameStore((s) => s.hireCoach);
  const setAssistantCoach = useGameStore((s) => s.setAssistantCoach);

  const lang = career.lang;

  return (
    <div className="page-container">
      <section className="glass-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 800 }}>{t(lang, 'coaches.title')}</h1>
          <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '3px' }}>
            {t(lang, 'career.assistantEfficacyNote')}
          </div>
        </div>
        {!career.secondCoachSlotUnlocked && (
          <button type="button" className="btn-amber" onClick={onOpenShop}>
            <ShoppingBag size={14} />
            {t(lang, 'coaches.secondSlotLocked')}
          </button>
        )}
      </section>

      <div className="grid-2">
        {COACH_LIST.map((coach) => {
          const isHead = career.activeCoachId === coach.id;
          const isAssistant =
            career.secondCoachSlotUnlocked && career.assistantCoachId === coach.id;

          return (
            <article
              key={coach.id}
              data-testid={`coach-card-${coach.id}`}
              className="glass-card"
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                borderColor: isHead
                  ? '#fbbf24'
                  : isAssistant
                    ? '#4ade80'
                    : 'rgba(56, 189, 248, 0.3)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                <div>
                  <div style={{ fontWeight: 800, fontSize: '16px' }}>{t(lang, coach.nameKey)}</div>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: '#38bdf8' }}>
                    {t(lang, coach.titleKey)}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                  {Array.from({ length: coach.stars }).map((_, idx) => (
                    <Star key={idx} size={13} fill="#fbbf24" color="#fbbf24" />
                  ))}
                </div>
              </div>

              <p style={{ margin: 0, fontSize: '13px', color: '#cbd5e1', lineHeight: 1.4 }}>
                {t(lang, coach.descKey)}
              </p>

              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: '8px',
                  background: 'rgba(6, 13, 24, 0.65)',
                  border: '1px solid rgba(56, 189, 248, 0.2)',
                  fontSize: '12px',
                  fontWeight: 700,
                  color: '#bae6fd',
                }}
              >
                {t(lang, coach.perkKey)}
              </div>

              {isHead && (
                <div className="badge-pill" style={{ background: 'rgba(251, 191, 36, 0.2)', color: '#fde68a', alignSelf: 'flex-start' }}>
                  <UserCheck size={12} />
                  {t(lang, 'coaches.headActive')} • {t(lang, 'coaches.racesLeft', { n: career.coachContractRacesLeft })}
                </div>
              )}

              {isAssistant && (
                <div className="badge-pill" style={{ background: 'rgba(34, 197, 94, 0.2)', color: '#bbf7d0', alignSelf: 'flex-start' }}>
                  <Users size={12} />
                  {t(lang, 'coaches.assistantActive')}
                </div>
              )}

              <div style={{ marginTop: 'auto', display: 'flex', flexWrap: 'wrap', gap: '8px', paddingTop: '4px' }}>
                <button
                  type="button"
                  data-testid={`hire-coach-${coach.id}`}
                  className={isHead ? 'btn-primary' : 'btn-cyan'}
                  style={{ flex: 1 }}
                  disabled={isHead && career.coachContractRacesLeft > 0}
                  onClick={() => {
                    soundEngine.unlock();
                    const res = hireCoach(coach.id);
                    if (res.ok) soundEngine.playUiConfirm();
                  }}
                >
                  {isHead && <Check size={14} />}
                  {isHead
                    ? t(lang, 'coaches.activeCoach')
                    : coach.contractFeeCoins === 0
                      ? t(lang, 'common.free')
                      : t(lang, 'coaches.hire', { coins: coach.contractFeeCoins })}
                </button>

                {!isHead && (
                  <button
                    type="button"
                    data-testid={`assistant-coach-${coach.id}`}
                    className="btn-ghost"
                    onClick={() => {
                      soundEngine.unlock();
                      if (!career.secondCoachSlotUnlocked) {
                        setAssistantCoach(coach.id);
                        return;
                      }
                      const res = setAssistantCoach(isAssistant ? null : coach.id);
                      if (res.ok) soundEngine.playUiClick();
                    }}
                  >
                    {!career.secondCoachSlotUnlocked && <Lock size={13} />}
                    {isAssistant
                      ? t(lang, 'coaches.removeAssistant')
                      : t(lang, 'coaches.setAssistant', { coins: coach.contractFeeCoins })}
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
