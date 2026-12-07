import { AlertTriangle, BedDouble, Dumbbell, Sparkles } from 'lucide-react';
import { TRAINING_CAMP_LIST } from '../../config/training';
import { soundEngine } from '../../audio/SoundEngine';
import { t } from '../../i18n';
import { getCampXpMultiplier, isHighFatigue } from '../../meta/careerLogic';
import { useGameStore } from '../../store/gameStore';

export function Training() {
  const career = useGameStore((s) => s.career);
  const runTrainingCamp = useGameStore((s) => s.runTrainingCamp);
  const restRecovery = useGameStore((s) => s.restRecovery);
  const claimRewarded = useGameStore((s) => s.claimRewarded);

  const lang = career.lang;
  const highFatigue = isHighFatigue(career.fatigue);
  const xpMult = getCampXpMultiplier(career);

  return (
    <div className="page-container">
      <section className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 800 }}>{t(lang, 'training.title')}</h1>
          <span className="stat-chip tabular-nums">
            {t(lang, 'common.day')} {career.day}
          </span>
        </div>

        <div className="grid-2">
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', fontWeight: 700, marginBottom: '4px' }}>
              <span>{t(lang, 'training.form')}</span>
              <span className="tabular-nums">{career.form > 0 ? `+${career.form}` : career.form}</span>
            </div>
            <div className="progress-track">
              <div
                className="progress-fill"
                style={{
                  width: `${Math.round(((career.form + 20) / 35) * 100)}%`,
                  background: '#22c55e',
                }}
              />
            </div>
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', fontWeight: 700, marginBottom: '4px' }}>
              <span>{t(lang, 'training.fatigue')}</span>
              <span
                data-testid="fatigue-value"
                className="tabular-nums"
                style={{ color: highFatigue ? '#ef4444' : '#38bdf8' }}
              >
                {Math.round(career.fatigue)}%
              </span>
            </div>
            <div className="progress-track">
              <div
                className="progress-fill"
                style={{
                  width: `${Math.round(career.fatigue)}%`,
                  background: highFatigue ? '#ef4444' : '#38bdf8',
                }}
              />
            </div>
          </div>
        </div>

        {highFatigue && (
          <div
            data-testid="training-fatigue-warning"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '9px 12px',
              borderRadius: '10px',
              background: 'rgba(127, 29, 29, 0.85)',
              border: '1px solid #f87171',
              color: '#fef2f2',
              fontSize: '13px',
              fontWeight: 700,
            }}
          >
            <AlertTriangle size={16} />
            <span>{t(lang, 'training.fatigueWarning', { pct: Math.round(career.fatigue) })}</span>
          </div>
        )}
      </section>

      <div className="grid-2">
        {TRAINING_CAMP_LIST.map((camp) => {
          const xpVal = Math.round(camp.statXpGain * xpMult);
          return (
            <article
              key={camp.id}
              className="glass-card"
              style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Dumbbell size={18} color="#38bdf8" />
                <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>{t(lang, camp.nameKey)}</h2>
              </div>
              <p style={{ margin: 0, fontSize: '13px', color: '#cbd5e1' }}>{t(lang, camp.descKey)}</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {camp.primaryStats.map((st) => (
                  <span key={st} className="badge-pill" style={{ background: 'rgba(56, 189, 248, 0.16)', color: '#7dd3fc' }}>
                    {t(lang, `stats.${st}`)} {t(lang, 'training.xpGain', { xp: xpVal })}
                  </span>
                ))}
                <span className="badge-pill" style={{ background: 'rgba(34, 197, 94, 0.16)', color: '#bbf7d0' }}>
                  {t(lang, 'training.formDelta', { delta: camp.formDelta >= 0 ? `+${camp.formDelta}` : camp.formDelta })}
                </span>
                <span className="badge-pill" style={{ background: 'rgba(245, 158, 11, 0.16)', color: '#fde68a' }}>
                  {t(lang, 'training.fatigueDelta', { delta: `+${camp.fatigueDelta}%` })}
                </span>
              </div>

              <button
                type="button"
                data-testid={`camp-btn-${camp.id}`}
                className="btn-cyan"
                style={{ marginTop: 'auto' }}
                onClick={() => {
                  soundEngine.unlock();
                  const res = runTrainingCamp(camp.id);
                  if (res.ok) soundEngine.playUiConfirm();
                }}
              >
                {t(lang, 'training.startCamp', { coins: camp.costCoins })}
              </button>
            </article>
          );
        })}
      </div>

      <section className="glass-card" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
        <div>
          <div style={{ fontWeight: 800, fontSize: '16px' }}>{t(lang, 'training.rest')}</div>
          <div style={{ fontSize: '13px', color: '#cbd5e1' }}>{t(lang, 'training.restDesc')}</div>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          <button
            type="button"
            data-testid="btn-rest-recovery"
            className="btn-primary"
            onClick={() => {
              soundEngine.unlock();
              soundEngine.playUiConfirm();
              restRecovery();
            }}
          >
            <BedDouble size={15} />
            {t(lang, 'training.rest')}
          </button>

          <button
            type="button"
            data-testid="btn-instant-recovery"
            className="btn-amber"
            onClick={() => {
              soundEngine.unlock();
              void claimRewarded('instant_recovery');
            }}
          >
            <Sparkles size={15} />
            {t(lang, 'training.instantRecoveryBtn')}
          </button>
        </div>
      </section>
    </div>
  );
}
