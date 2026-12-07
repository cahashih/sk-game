import { Award, RotateCcw, ShieldCheck, UserCheck, Wrench } from 'lucide-react';
import {
  ATHLETE_STATS_CONFIG,
  getStatUpgradeCost,
  getStatXpThreshold,
  STAT_MAX_LEVEL,
} from '../../config/athlete';
import { getCoachById } from '../../config/coaches';
import { DISTANCE_ORDER, DISTANCES_CONFIG } from '../../config/distances';
import { GEAR_SLOTS, getEquipmentById } from '../../config/equipment';
import { EVSK_ORDER, EVSK_RANKS } from '../../config/evsk';
import { soundEngine } from '../../audio/SoundEngine';
import { t } from '../../i18n';
import {
  getEffectiveAthleteStats,
  getStatUpgradeDiscountRatio,
} from '../../meta/careerLogic';
import { useGameStore } from '../../store/gameStore';
import { formatRaceTime } from '../format';

export interface CareerHubProps {
  onOpenWorkshop: () => void;
  onOpenCoaches: () => void;
}

export function CareerHub({ onOpenWorkshop, onOpenCoaches }: CareerHubProps) {
  const career = useGameStore((s) => s.career);
  const setPlayerName = useGameStore((s) => s.setPlayerName);
  const upgradeStat = useGameStore((s) => s.upgradeStat);
  const resetCareer = useGameStore((s) => s.resetCareer);

  const lang = career.lang;
  const effectiveStats = getEffectiveAthleteStats(career);
  const headCoach = getCoachById(career.activeCoachId);
  const assistantCoach =
    career.secondCoachSlotUnlocked && career.assistantCoachId
      ? getCoachById(career.assistantCoachId)
      : null;

  return (
    <div className="page-container">
      <section className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
          <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 800 }}>{t(lang, 'career.title')}</h1>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span className="badge-pill" style={{ background: 'rgba(34, 197, 94, 0.2)', border: '1px solid #4ade80', color: '#bbf7d0' }}>
              <Award size={13} />
              {t(lang, EVSK_RANKS[career.currentRank]?.nameKey ?? 'evsk.none_name')}
            </span>
          </div>
        </div>

        <div className="grid-2" style={{ gap: '10px' }}>
          <div className="field-group">
            <label className="field-label" htmlFor="career-player-name">
              {t(lang, 'career.playerName')}
            </label>
            <input
              id="career-player-name"
              data-testid="input-player-name"
              className="ice-input"
              value={career.playerName}
              maxLength={24}
              onChange={(e) => setPlayerName(e.target.value)}
            />
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-around',
              padding: '10px',
              borderRadius: '10px',
              background: 'rgba(6, 13, 24, 0.65)',
              border: '1px solid rgba(148, 163, 184, 0.2)',
            }}
          >
            <div style={{ textAlign: 'center' }}>
              <div className="field-label">{t(lang, 'training.form')}</div>
              <div className="tabular-nums" style={{ fontSize: '18px', fontWeight: 800, color: career.form >= 0 ? '#4ade80' : '#f87171' }}>
                {career.form > 0 ? `+${career.form}` : career.form}
              </div>
            </div>
            <div style={{ textAlign: 'center' }}>
              <div className="field-label">{t(lang, 'training.fatigue')}</div>
              <div className="tabular-nums" style={{ fontSize: '18px', fontWeight: 800, color: career.fatigue > 75 ? '#ef4444' : '#38bdf8' }}>
                {Math.round(career.fatigue)}%
              </div>
            </div>
            <div style={{ textAlign: 'center' }}>
              <div className="field-label">{t(lang, 'common.rating')}</div>
              <div className="tabular-nums" style={{ fontSize: '18px', fontWeight: 800, color: '#fbbf24' }}>
                {career.ratingPoints}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>{t(lang, 'career.statsTitle')}</h2>
        <div className="grid-2">
          {ATHLETE_STATS_CONFIG.map((meta) => {
            const level = career.stats[meta.id] ?? 1;
            const xp = career.statXp[meta.id] ?? 0;
            const xpThreshold = getStatXpThreshold(level);
            const discount = getStatUpgradeDiscountRatio(career, meta.id);
            const cost = getStatUpgradeCost(level, discount);
            const isMax = level >= STAT_MAX_LEVEL;
            const effective = effectiveStats[meta.id] ?? level;

            return (
              <div
                key={meta.id}
                data-testid={`stat-row-${meta.id}`}
                style={{
                  padding: '10px',
                  borderRadius: '10px',
                  background: 'rgba(6, 13, 24, 0.72)',
                  border: '1px solid rgba(56, 189, 248, 0.22)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: '14px' }}>{t(lang, meta.nameKey)}</div>
                    <div style={{ fontSize: '11px', color: '#94a3b8' }}>{t(lang, meta.descKey)}</div>
                  </div>
                  <div className="tabular-nums" style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <div style={{ fontSize: '14px', fontWeight: 800, color: '#38bdf8' }}>
                      {t(lang, 'stats.levelShort')} {level}
                    </div>
                    <div style={{ fontSize: '11px', color: '#4ade80' }}>
                      {t(lang, 'career.effectiveBonus', { val: effective.toFixed(1) })}
                    </div>
                  </div>
                </div>

                <div className="progress-track">
                  <div
                    className="progress-fill"
                    style={{
                      width: `${isMax ? 100 : Math.min(100, Math.round((xp / Math.max(1, xpThreshold)) * 100))}%`,
                      background: '#38bdf8',
                    }}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                  <span className="tabular-nums" style={{ fontSize: '11px', color: '#94a3b8' }}>
                    {isMax ? t(lang, 'career.maxLevel') : `XP ${xp}/${xpThreshold}`}
                  </span>
                  <button
                    type="button"
                    data-testid={`upgrade-stat-${meta.id}`}
                    className="btn-cyan"
                    disabled={isMax || career.coins < cost}
                    onClick={() => {
                      soundEngine.unlock();
                      soundEngine.playUiConfirm();
                      upgradeStat(meta.id);
                    }}
                    style={{ padding: '6px 10px', fontSize: '12px' }}
                  >
                    {isMax
                      ? t(lang, 'career.maxLevel')
                      : t(lang, 'career.upgradeCost', { coins: cost })}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <div className="grid-2">
        <section className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>{t(lang, 'career.gearLoadout')}</h2>
            <button type="button" className="btn-ghost" onClick={onOpenWorkshop}>
              <Wrench size={14} />
              {t(lang, 'career.openWorkshop')}
            </button>
          </div>
          {GEAR_SLOTS.map((slot) => {
            const eq = getEquipmentById(career.equippedGear[slot]);
            const slotKey =
              slot === 'blades'
                ? 'workshop.slotBlades'
                : slot === 'boots'
                  ? 'workshop.slotBoots'
                  : slot === 'suit'
                    ? 'workshop.slotSuit'
                    : 'workshop.slotVisor';
            return (
              <div
                key={slot}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  padding: '8px 10px',
                  borderRadius: '8px',
                  background: 'rgba(6, 13, 24, 0.6)',
                  fontSize: '13px',
                }}
              >
                <span style={{ color: '#94a3b8', fontWeight: 700 }}>{t(lang, slotKey)}</span>
                <span style={{ fontWeight: 800 }}>{eq ? t(lang, eq.nameKey) : '—'}</span>
              </div>
            );
          })}
        </section>

        <section className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>{t(lang, 'career.coachStaff')}</h2>
            <button type="button" className="btn-ghost" onClick={onOpenCoaches}>
              <UserCheck size={14} />
              {t(lang, 'nav.coaches')}
            </button>
          </div>

          <div style={{ padding: '10px', borderRadius: '10px', background: 'rgba(6, 13, 24, 0.65)' }}>
            <div className="field-label">{t(lang, 'coaches.activeCoach')}</div>
            <div style={{ fontWeight: 800, fontSize: '14px', marginTop: '3px' }}>
              {t(lang, headCoach.nameKey)} — {t(lang, headCoach.titleKey)}
            </div>
            <div style={{ fontSize: '12px', color: '#38bdf8', marginTop: '2px' }}>
              {t(lang, headCoach.perkKey)} • {t(lang, 'coaches.racesLeft', { n: career.coachContractRacesLeft })}
            </div>
          </div>

          <div style={{ padding: '10px', borderRadius: '10px', background: 'rgba(6, 13, 24, 0.65)' }}>
            <div className="field-label">{t(lang, 'coaches.assistantCoach')}</div>
            {assistantCoach ? (
              <>
                <div style={{ fontWeight: 800, fontSize: '14px', marginTop: '3px' }}>
                  {t(lang, assistantCoach.nameKey)}
                </div>
                <div style={{ fontSize: '12px', color: '#4ade80', marginTop: '2px' }}>
                  {t(lang, 'career.assistantEfficacyNote')}
                </div>
              </>
            ) : (
              <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '3px' }}>
                {career.secondCoachSlotUnlocked
                  ? t(lang, 'career.noAssistant')
                  : t(lang, 'coaches.secondSlotLocked')}
              </div>
            )}
          </div>
        </section>
      </div>

      <section className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>{t(lang, 'career.evskSummary')}</h2>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {EVSK_ORDER.filter((r) => r !== 'none').map((rankId) => {
            const earned = career.earnedEvskBadges.includes(rankId);
            return (
              <span
                key={rankId}
                className="badge-pill"
                style={{
                  background: earned ? 'rgba(22, 163, 74, 0.35)' : 'rgba(15, 23, 42, 0.6)',
                  border: `1px solid ${earned ? '#4ade80' : 'rgba(148, 163, 184, 0.25)'}`,
                  color: earned ? '#dcfce7' : '#64748b',
                }}
              >
                <ShieldCheck size={12} />
                {t(lang, EVSK_RANKS[rankId].shortKey)}
              </span>
            );
          })}
        </div>

        <div className="grid-auto" style={{ marginTop: '4px' }}>
          {DISTANCE_ORDER.map((distId) => {
            const pb = career.personalBests[distId];
            return (
              <div
                key={distId}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  padding: '7px 10px',
                  borderRadius: '8px',
                  background: 'rgba(6, 13, 24, 0.65)',
                  fontSize: '12px',
                }}
              >
                <span style={{ fontWeight: 700 }}>{t(lang, DISTANCES_CONFIG[distId].nameKey)}</span>
                <span className="tabular-nums" style={{ fontWeight: 800, color: pb ? '#38bdf8' : '#64748b' }}>
                  {pb && Number.isFinite(pb.timeSec)
                    ? `${formatRaceTime(pb.timeSec)} (${t(lang, EVSK_RANKS[pb.evskRank]?.shortKey ?? 'evsk.none_short')})`
                    : '—'}
                </span>
              </div>
            );
          })}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '6px' }}>
          <button
            type="button"
            className="btn-ghost"
            onClick={() => {
              soundEngine.unlock();
              soundEngine.playUiClick();
              resetCareer();
            }}
          >
            <RotateCcw size={14} />
            {t(lang, 'common.resetCareer')}
          </button>
        </div>
      </section>
    </div>
  );
}
