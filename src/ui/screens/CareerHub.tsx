import { useEffect, useState } from 'react';
import {
  Cloud,
  CloudOff,
  CornerDownRight,
  Flame,
  HeartPulse,
  RefreshCw,
  RotateCcw,
  Shield,
  Trophy,
  UserCheck,
  Wind,
  Wrench,
  Zap,
} from 'lucide-react';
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
import type { AthleteStatKey } from '../../types/domain';
import { formatRaceTime } from '../format';
import { FACES, portraitPath, faceIndex } from '../../config/appearance';
import { ART, heroMediaUrl } from '../art';
import { ArtIcon } from '../components/ArtIcon';
import { ScreenFrame } from '../components/ScreenFrame';

export interface CareerHubProps {
  onOpenWorkshop?: () => void;
  onOpenCoaches?: () => void;
  onBack?: () => void;
  onOpenEvsk?: () => void;
}

const noop = () => {};

const SLOT_LABEL_KEY: Record<(typeof GEAR_SLOTS)[number], string> = {
  blades: 'workshop.slotBlades',
  boots: 'workshop.slotBoots',
  suit: 'workshop.slotSuit',
  visor: 'workshop.slotVisor',
};

function StatGlyph({ statId }: { statId: AthleteStatKey }) {
  const props = { strokeWidth: 2.6 };
  switch (statId) {
    case 'explosiveStart':
      return <Zap {...props} />;
    case 'pushPower':
      return <Flame {...props} />;
    case 'curveTech':
      return <CornerDownRight {...props} />;
    case 'lactateThreshold':
      return <HeartPulse {...props} />;
    case 'aerodynamics':
      return <Wind {...props} />;
    default:
      return <Shield {...props} />;
  }
}

/** Athlete profile in the national-team locker: six upgradeable stats (VISUAL_SPEC §4). */
export function CareerHub({ onOpenWorkshop, onOpenCoaches, onBack, onOpenEvsk }: CareerHubProps) {
  const career = useGameStore((s) => s.career);
  const setFace = useGameStore((s) => s.setFace);
  const setCategory = useGameStore((s) => s.setCategory);
  const selectedFace = faceIndex(career.faces?.[career.category]);
  const setPlayerName = useGameStore((s) => s.setPlayerName);
  const upgradeStat = useGameStore((s) => s.upgradeStat);
  const resetCareer = useGameStore((s) => s.resetCareer);
  const cloudSyncStatus = useGameStore((s) => s.cloudSyncStatus);
  const syncCloudNow = useGameStore((s) => s.syncCloudNow);
  const eventTrophies = career.eventTrophies ?? [];

  const lang = career.lang;
  const [nameDraft, setNameDraft] = useState(career.playerName);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    setNameDraft(career.playerName);
  }, [career.playerName]);

  const commitName = () => {
    setPlayerName(nameDraft);
  };
  const effectiveStats = getEffectiveAthleteStats(career);
  const headCoach = getCoachById(career.activeCoachId);
  const assistantCoach =
    career.secondCoachSlotUnlocked && career.assistantCoachId
      ? getCoachById(career.assistantCoachId)
      : null;

  return (
    <ScreenFrame
      testId="career-screen"
      background={ART.backgrounds.careerLocker}
      backgroundPosition="38% center"
      title={t(lang, 'career.title')}
      onBack={onBack ?? noop}
      onOpenCareer={noop}
      onOpenEvsk={onOpenEvsk ?? noop}
      compactHud
      bodyClassName="career-body"
      scroll
    >
      <div className="career-layout">
        <div className="career-side">
          <section className="panel career-id">
            <div className="career-id__avatar">
              <ArtIcon src={heroMediaUrl(portraitPath(career.category, selectedFace))} alt="" />
            </div>
            <div className="career-id__fields">
              <label className="field-label" htmlFor="career-player-name">
                {t(lang, 'career.playerName')}
              </label>
              <input
                id="career-player-name"
                data-testid="input-player-name"
                className="text-input"
                value={nameDraft}
                maxLength={24}
                onChange={(e) => setNameDraft(e.target.value)}
                onBlur={commitName}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.currentTarget.blur();
                  }
                }}
              />
              <div className="career-id__chips">
                <span className="chip chip--rank tabular-nums" data-testid="career-rating">
                  <ArtIcon src={ART.icon('record_star')} alt="" className="chip__art" />
                  {career.ratingPoints}
                </span>
                <span className="chip tabular-nums" data-testid="career-form">
                  {t(lang, 'training.form')} {career.form > 0 ? `+${career.form}` : career.form}
                </span>
                <span className="chip tabular-nums" data-testid="career-fatigue">
                  {Math.round(career.fatigue)}% {t(lang, 'training.fatigue')}
                </span>
              </div>
            </div>
          </section>

          <section className="panel career-block">
            <div className="career-block__head">
              <h2 className="panel__title">{t(lang, 'career.appearance')}</h2>
              <div className="division-pick">
                {(['men', 'women'] as const).map(category =>
                  <button type="button" key={category} data-testid={'face-' + category}
                    aria-pressed={category === career.category} onClick={() => setCategory(category)}>
                    {t(lang, category === 'men' ? 'common.men' : 'common.women')}
                  </button>
                )}
              </div>
            </div>
            <div className="face-pick">
              {FACES.map((_, id) => <button key={id} type="button"
                aria-pressed={id === selectedFace} data-testid={'face-option-' + id}
                aria-label={t(lang, 'career.appearance') + ' ' + (id + 1)}
                onClick={() => setFace(id)}>
                <ArtIcon src={heroMediaUrl(portraitPath(career.category, id))} alt="" />
              </button>)}
            </div>
          </section>

          <section className="panel career-block">
            <div className="career-block__head">
              <h2 className="panel__title">{t(lang, 'career.gearLoadout')}</h2>
              <button
                type="button"
                className="gbtn gbtn--sm"
                onClick={() => {
                  soundEngine.unlock();
                  soundEngine.playUiClick();
                  onOpenWorkshop?.();
                }}
              >
                <Wrench strokeWidth={3} />
                {t(lang, 'career.openWorkshop')}
              </button>
            </div>
            <div className="loadout-list">
              {GEAR_SLOTS.map((slot) => {
                const eq = getEquipmentById(career.equippedGear[slot]);
                return (
                  <div key={slot} className="loadout-row-item">
                    <ArtIcon src={ART.gear(career.equippedGear[slot])} alt="" className="loadout-row-item__art" />
                    <div className="loadout-row-item__text">
                      <small>{t(lang, SLOT_LABEL_KEY[slot])}</small>
                      <b>{eq ? t(lang, eq.nameKey) : '—'}</b>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="panel career-block">
            <div className="career-block__head">
              <h2 className="panel__title">{t(lang, 'career.coachStaff')}</h2>
              <button
                type="button"
                className="gbtn gbtn--sm"
                onClick={() => {
                  soundEngine.unlock();
                  soundEngine.playUiClick();
                  onOpenCoaches?.();
                }}
              >
                <UserCheck strokeWidth={3} />
                {t(lang, 'nav.coaches')}
              </button>
            </div>
            <div className="career-coach">
              <div className="career-coach__photo">
                <img src={ART.coach(headCoach.id)} alt={t(lang, headCoach.nameKey)} draggable={false} />
              </div>
              <div className="career-coach__text">
                <div className="field-label">{t(lang, 'coaches.activeCoach')}</div>
                <div className="career-coach__name">
                  {t(lang, headCoach.nameKey)} — {t(lang, headCoach.titleKey)}
                </div>
                <div className="career-coach__meta tabular-nums">
                  {t(lang, 'coaches.racesLeft', { n: career.coachContractRacesLeft })}
                </div>
              </div>
            </div>
            <div className="career-coach__assistant">
              <span className="field-label">{t(lang, 'coaches.assistantCoach')}</span>
              {assistantCoach ? (
                <span className="chip chip--green">
                  <img src={ART.coach(assistantCoach.id)} alt="" draggable={false} />
                  {t(lang, assistantCoach.nameKey)}
                </span>
              ) : (
                <span className="career-coach__meta">
                  {career.secondCoachSlotUnlocked
                    ? t(lang, 'career.noAssistant')
                    : t(lang, 'coaches.secondSlotLocked')}
                </span>
              )}
            </div>
          </section>
        </div>

        <section className="panel career-stats">
          <h2 className="panel__title">{t(lang, 'career.statsTitle')}</h2>
          {ATHLETE_STATS_CONFIG.map((meta) => {
            const level = career.stats[meta.id] ?? 1;
            const xp = career.statXp[meta.id] ?? 0;
            const xpThreshold = getStatXpThreshold(level);
            const discount = getStatUpgradeDiscountRatio(career, meta.id);
            const cost = getStatUpgradeCost(level, discount);
            const isMax = level >= STAT_MAX_LEVEL;
            const effective = effectiveStats[meta.id] ?? level;

            return (
              <div key={meta.id} data-testid={`stat-row-${meta.id}`} className="stat-row" title={t(lang, meta.descKey)}>
                <span className="stat-row__icon" aria-hidden="true">
                  <StatGlyph statId={meta.id} />
                </span>
                <div className="stat-row__main">
                  <div className="stat-row__head">
                    <span className="stat-row__name">{t(lang, meta.nameKey)}</span>
                    <span className="chip tabular-nums stat-row__level">
                      {t(lang, 'stats.levelShort')} {level}
                    </span>
                  </div>
                  <span className="meter" role="presentation">
                    <span
                      className={`meter__fill ${isMax ? 'meter__fill--gold' : ''}`}
                      style={{
                        width: `${isMax ? 100 : Math.min(100, Math.round((xp / Math.max(1, xpThreshold)) * 100))}%`,
                      }}
                    />
                  </span>
                  <div className="stat-row__meta tabular-nums">
                    <span>{isMax ? t(lang, 'career.maxLevel') : `XP ${xp}/${xpThreshold}`}</span>
                    <span>{t(lang, 'career.effectiveBonus', { val: effective.toFixed(1) })}</span>
                  </div>
                </div>
                <button
                  type="button"
                  data-testid={`upgrade-stat-${meta.id}`}
                  className="gbtn gbtn--sm stat-row__upgrade"
                  disabled={isMax || career.coins < cost}
                  aria-label={`${t(lang, 'career.upgradeBtn')} (${cost})`}
                  onClick={() => {
                    soundEngine.unlock();
                    soundEngine.playUiConfirm();
                    upgradeStat(meta.id);
                  }}
                >
                  <ArtIcon src={ART.icon('coins')} alt="" className="gbtn__art" />
                  <span className="tabular-nums">
                    {isMax ? t(lang, 'career.maxLevel') : `${t(lang, 'career.upgradeBtn')} ${cost}`}
                  </span>
                </button>
              </div>
            );
          })}
        </section>
      </div>

      <section className="panel career-bottom">
        <div className="career-bottom__block">
          <h2 className="panel__title">{t(lang, 'career.evskSummary')}</h2>
          <div className="rank-strip" data-testid="career-rank-strip">
            {EVSK_ORDER.filter((r) => r !== 'none').map((rankId) => {
              const earned = career.earnedEvskBadges.includes(rankId);
              return (
                <span
                  key={rankId}
                  className={`rank-chip${earned ? ' is-earned' : ''}${career.currentRank === rankId ? ' is-current' : ''}`}
                  title={t(lang, EVSK_RANKS[rankId].nameKey)}
                >
                  <ArtIcon src={ART.evskShield(rankId)} alt="" className="rank-chip__art" />
                  {t(lang, EVSK_RANKS[rankId].shortKey)}
                </span>
              );
            })}
          </div>
        </div>

        <div className="career-bottom__block">
          <h2 className="panel__title">{t(lang, 'career.personalBestsTitle')}</h2>
          <div className="pb-list">
            {DISTANCE_ORDER.map((distId) => {
              const pb = career.personalBests[distId];
              return (
                <div key={distId} className="pb-row" data-testid={`personal-best-${distId}`}>
                  <span>{t(lang, DISTANCES_CONFIG[distId].nameKey)}</span>
                  <span className="tabular-nums" style={{ color: pb ? '#bae6fd' : 'var(--text-dim)' }}>
                    {pb && Number.isFinite(pb.timeSec)
                      ? `${formatRaceTime(pb.timeSec)} (${t(lang, EVSK_RANKS[pb.evskRank]?.shortKey ?? 'evsk.none_short')})`
                      : '—'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="career-bottom__block" data-testid="career-event-trophies">
          <h2 className="panel__title">{t(lang, 'awards.trophiesTitle')}</h2>
          {eventTrophies.length === 0 ? (
            <div className="career-coach__meta">{t(lang, 'awards.noTrophiesYet')}</div>
          ) : (
            <div className="trophies-shelf">
              {eventTrophies.map((tr) => (
                <span key={tr.eventId} className="trophy-badge">
                  <Trophy size={14} />
                  <b>#{tr.rank}</b>
                  <span>{t(lang, `eventsCatalog.${tr.templateId}`)}</span>
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="career-bottom__footer" data-testid="cloud-sync-status">
          <div className="career-bottom__cloud">
            <span className="chip">
              {cloudSyncStatus === 'offline' ? <CloudOff size={14} /> : <Cloud size={14} />}
              {t(
                lang,
                cloudSyncStatus === 'saved'
                  ? 'cloud.saved'
                  : cloudSyncStatus === 'syncing'
                    ? 'cloud.syncing'
                    : 'cloud.offline'
              )}
            </span>
            <button
              type="button"
              className="gbtn gbtn--glass gbtn--sm"
              data-testid="btn-cloud-sync-now"
              onClick={() => void syncCloudNow()}
            >
              <RefreshCw size={14} />
              {t(lang, 'cloud.syncNow')}
            </button>
          </div>
          {confirmReset ? (
            <div className="career-reset-confirm" data-testid="career-reset-confirm" role="alert">
              <span>{t(lang, 'career.resetConfirmText')}</span>
              <div className="career-reset-confirm__btns">
                <button
                  type="button"
                  className="gbtn gbtn--red gbtn--sm"
                  data-testid="btn-reset-career-confirm"
                  onClick={() => {
                    soundEngine.unlock();
                    soundEngine.playUiClick();
                    setConfirmReset(false);
                    resetCareer();
                  }}
                >
                  {t(lang, 'career.resetConfirmYes')}
                </button>
                <button
                  type="button"
                  className="gbtn gbtn--glass gbtn--sm"
                  data-testid="btn-reset-career-cancel"
                  onClick={() => setConfirmReset(false)}
                >
                  {t(lang, 'common.cancel')}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="gbtn gbtn--red gbtn--sm career-reset"
              data-testid="btn-reset-career"
              onClick={() => {
                soundEngine.unlock();
                soundEngine.playUiClick();
                setConfirmReset(true);
              }}
            >
              <RotateCcw strokeWidth={3} />
              {t(lang, 'common.resetCareer')}
            </button>
          )}
        </div>
      </section>
    </ScreenFrame>
  );
}
