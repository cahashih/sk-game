import '../../styles/coachRoster.css';
import { useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  LockKeyhole,
  Star,
  Users,
} from 'lucide-react';
import { ATHLETE_STATS_CONFIG } from '../../config/athlete';
import { COACH_LIST } from '../../config/coaches';
import { soundEngine } from '../../audio/SoundEngine';
import { t } from '../../i18n';
import {
  getCampXpMultiplier,
  getEffectiveAthleteStats,
  getRestRecoveryBonus,
} from '../../meta/careerLogic';
import type { CareerState, CoachConfig } from '../../types/domain';
import { useGameStore } from '../../store/gameStore';
import { ART } from '../art';
import { click } from '../click';

function comparison(career: CareerState, coach: CoachConfig) {
  // Same team as after signing. Promoting an assistant vacates their slot.
  const next = {
    ...career,
    activeCoachId: coach.id,
    assistantCoachId: career.assistantCoachId === coach.id ? null : career.assistantCoachId,
  };
  const from = getEffectiveAthleteStats(career),
    to = getEffectiveAthleteStats(next);
  const number = new Intl.NumberFormat(career.lang, { maximumFractionDigits: 2 });
  const rows = ATHLETE_STATS_CONFIG.filter(
    ({ id }) => from[id] !== to[id] || coach.statMultipliers[id]
  ).map(({ id, nameKey }) => ({
    label: t(career.lang, nameKey),
    before: from[id],
    after: to[id],
    unit: '',
  }));
  rows.push(
    {
      label: t(career.lang, 'coaches.campBonus'),
      before: Math.round((getCampXpMultiplier(career) - 1) * 100),
      after: Math.round((getCampXpMultiplier(next) - 1) * 100),
      unit: '%',
    },
    {
      label: t(career.lang, 'coaches.recovery'),
      before: getRestRecoveryBonus(career),
      after: getRestRecoveryBonus(next),
      unit: '',
    }
  );
  return (
    <div className="staff-deltas" data-testid="coach-comparison">
      {rows.map(({ label, before, after, unit }) => (
        <div key={label}>
          <span>{label}</span>
          <b>
            {number.format(before)}
            {unit}
          </b>
          <ArrowRight size={13} />
          <strong className={after === before ? '' : after > before ? 'gain' : 'loss'}>
            {number.format(after)}
            {unit}
          </strong>
        </div>
      ))}
    </div>
  );
}

export function CoachRoster({ onOpenShop }: { onOpenShop?: () => void }) {
  const career = useGameStore((s) => s.career);
  const hire = useGameStore((s) => s.hireCoach);
  const assign = useGameStore((s) => s.setAssistantCoach);
  const [picked, select] = useState(career.activeCoachId);
  const [compare, toggle] = useState(false);
  const [message, setMessage] = useState('');
  const lang = career.lang;
  const index = Math.max(
    0,
    COACH_LIST.findIndex((c) => c.id === picked)
  );
  const coach = COACH_LIST[index];
  const head = coach.id === career.activeCoachId && career.coachContractRacesLeft > 0;
  const pick = (id: CoachConfig['id']) => {
    select(id);
    setMessage('');
  };
  const step = (d: number) =>
    pick(COACH_LIST[(index + d + COACH_LIST.length) % COACH_LIST.length].id);
  const confirm = (res: { ok: boolean; reason?: string }) => {
    if (res.ok) {
      soundEngine.playUiConfirm();
      setMessage('');
      return;
    }
    setMessage(res.reason ? t(lang, `errors.${res.reason}`) : t(lang, 'errors.unknown'));
  };
  return (
    <div
      className="staff-desk"
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          step(e.key === 'ArrowLeft' ? -1 : 1);
        }
      }}
    >
      <section className="staff-profile" data-testid="coach-profile" aria-live="polite">
        <div className="staff-portrait">
          <img
            key={coach.id}
            src={ART.coach(coach.id)}
            alt={t(lang, coach.nameKey)}
            draggable={false}
          />
          <div className="staff-rating" aria-label={coach.stars + '/3'}>
            {[1, 2, 3].map((n) => (
              <Star key={n} size={19} fill={coach.stars >= n ? 'currentColor' : 'none'} />
            ))}
          </div>
          {[-1, 1].map((d) => {
            const next = COACH_LIST[(index + d + COACH_LIST.length) % COACH_LIST.length];
            return (
              <button
                type="button"
                className={d > 0 ? 'right' : 'left'}
                key={d}
                onClick={click(() => step(d))}
                aria-label={t(lang, next.nameKey)}
              >
                {d > 0 ? <ChevronRight /> : <ChevronLeft />}
              </button>
            );
          })}
        </div>
        <div className="staff-info">
          <small>{t(lang, coach.titleKey)}</small>
          <h2>{t(lang, coach.nameKey)}</h2>
          <div className="staff-term">
            {t(lang, head ? 'coaches.racesLeft' : 'coaches.term', {
              n: head ? career.coachContractRacesLeft : coach.contractRaces,
            })}
          </div>
          {compare ? (
            comparison(career, coach)
          ) : (
            <>
              <p>{t(lang, coach.descKey)}</p>
              <div className="staff-perk">{t(lang, coach.perkKey)}</div>
            </>
          )}
          <button
            className="staff-compare"
            type="button"
            aria-pressed={compare}
            data-testid="compare-coach"
            onClick={click(() => toggle(!compare))}
          >
            {t(lang, compare ? 'coaches.profile' : 'coaches.compare')}
            <ArrowRight size={16} />
          </button>
          {message && <strong role="status">{message}</strong>}
        </div>
      </section>
      <div className="staff-list">
        {COACH_LIST.map((c) => {
          const active = career.activeCoachId === c.id && career.coachContractRacesLeft > 0;
          const assistant = career.secondCoachSlotUnlocked && career.assistantCoachId === c.id;
          const name = t(lang, c.nameKey);
          const assistantAction = assistant
            ? t(lang, 'coaches.removeAssistant')
            : t(lang, 'coaches.setAssistantShort', { coins: c.contractFeeCoins });
          const action = active
            ? t(lang, 'coaches.activeCoach')
            : c.contractFeeCoins
              ? t(lang, 'coaches.hireShort', { coins: c.contractFeeCoins })
              : t(lang, 'common.free');
          return (
            <article
              className={'staff-choice' + (picked === c.id ? ' is-selected' : '')}
              key={c.id}
              data-testid={'coach-card-' + c.id}
            >
              <button
                type="button"
                className="staff-select"
                data-testid={'preview-coach-' + c.id}
                aria-pressed={picked === c.id}
                onClick={click(() => pick(c.id))}
              >
                <img src={ART.coach(c.id)} alt="" draggable={false} />
                <span>
                  <b>{name}</b>
                  <small>{t(lang, 'coaches.' + c.id + '_perkShort')}</small>
                </span>
              </button>
              <div className="staff-actions">
                <button
                  type="button"
                  className="staff-hire"
                  aria-label={name + ' · ' + action}
                  aria-pressed={active}
                  disabled={active}
                  data-testid={'hire-coach-' + c.id}
                  onClick={click(() => {
                    pick(c.id);
                    confirm(hire(c.id));
                  })}
                >
                  {active ? (
                    <Check size={17} />
                  ) : c.contractFeeCoins > 0 ? (
                    <img src={ART.icon('coins')} alt="" />
                  ) : null}
                  {active ? (
                    t(lang, 'coaches.activeCoach')
                  ) : !c.contractFeeCoins ? (
                    action
                  ) : (
                    <>
                      <span>{t(lang, 'coaches.recruit')}</span>
                      {c.contractFeeCoins}
                    </>
                  )}
                </button>
                {!active && (
                  <button
                    type="button"
                    className="staff-assist"
                    title={assistantAction}
                    aria-label={name + ' · ' + assistantAction}
                    aria-pressed={assistant}
                    data-testid={'assistant-coach-' + c.id}
                    onClick={click(() => {
                      pick(c.id);
                      if (!career.secondCoachSlotUnlocked) {
                        onOpenShop?.();
                        return;
                      }
                      confirm(assign(assistant ? null : c.id));
                    })}
                  >
                    {career.secondCoachSlotUnlocked ? (
                      <Users size={16} />
                    ) : (
                      <LockKeyhole size={15} />
                    )}
                    {assistantAction}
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
