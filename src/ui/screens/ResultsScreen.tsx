import { heroPath } from '../../config/appearance';
import { Home, RotateCcw, Send, Share2 } from 'lucide-react';
import { INFINITE_COINS } from '../../config/athlete';
import { CROSSOVER_OBSTRUCTION_PENALTY_SEC } from '../../config/balance';
import { DISTANCES_CONFIG } from '../../config/distances';
import {
  EVSK_ORDER,
  EVSK_RANKS,
  EVSK_VENUE_CLASS_META,
  getStadiumEvskClass,
} from '../../config/evsk';
import { getStadiumById } from '../../config/stadiums';
import { t } from '../../i18n';
import { encodeGhostRun } from '../../sdk/ghostShare';
import { platformService } from '../../sdk/platform';
import { useGameStore, type LastRaceSummary } from '../../store/gameStore';
import type { EvskRankId, GhostRun, RaceSimulationState } from '../../types/domain';
import { ART } from '../art';
import { CoinsPill } from '../components/HudBits';
import { ArtIcon } from '../components/ArtIcon';
import { useEquippedHeroSrc } from '../components/HeroPortrait';
import { formatRaceTime } from '../format';

export interface ResultsScreenProps {
  simState: RaceSimulationState;
  summary: LastRaceSummary | null;
  recordedGhost: GhostRun | null;
  sessionKind?: 'regular' | 'event_warmup' | 'event_official';
  isLiveOnlineRace?: boolean;
  eventRank?: number | null;
  eventTotal?: number | null;
  onRetryRewarded: () => void;
  onRaceAgain: () => void;
  onOpenEvents?: () => void;
  onBackToHub: () => void;
  /** Shortcut offered when the blades are worn after the race. */
  onOpenWorkshop?: () => void;
}

/** Below this sharpness the results card offers a trip to the workshop. */
const WORN_BLADES_PCT = 50;
/** Rank ladder shown on the progress bar runs from "no rank" up to Master of Sport. */
const PROGRESS_LADDER_TOP: EvskRankId = 'ms';

export function ResultsScreen({
  simState,
  summary,
  recordedGhost,
  sessionKind,
  isLiveOnlineRace = false,
  eventRank,
  eventTotal,
  onRetryRewarded,
  onRaceAgain,
  onOpenEvents,
  onBackToHub,
  onOpenWorkshop,
}: ResultsScreenProps) {
  const isOfficialEvent = sessionKind === 'event_official';
  const isWarmupEvent = sessionKind === 'event_warmup';
  const career = useGameStore((s) => s.career);
  const claimRewarded = useGameStore((s) => s.claimRewarded);

  const lang = career.lang;
  const stadium = getStadiumById(simState.stadiumId);
  const distCfg = DISTANCES_CONFIG[simState.distanceId];
  const player = simState.skaters.find((s) => s.isPlayer) ?? simState.skaters[0];
  const lapLengthM = Math.round(simState.geometry.lapLengthM);

  const isDq = simState.phase === 'dq' || Boolean(player?.disqualReason);
  const teamPursuitFinishSec =
    !isDq && simState.distanceId === 'team_pursuit'
      ? Math.max(
          ...simState.skaters
            .filter((s) => s.teamId === 'player' && !s.isGhost)
            .map((s) => s.finishTimeSec ?? Number.POSITIVE_INFINITY)
        )
      : null;
  const fallbackFinishSec =
    teamPursuitFinishSec !== null && Number.isFinite(teamPursuitFinishSec) && teamPursuitFinishSec > 0
      ? teamPursuitFinishSec
      : player?.finishTimeSec ?? null;
  const finishTimeSec = summary?.finishTimeSec ?? fallbackFinishSec;

  // Finishing place among the live skaters: mass start counts sprint points, the
  // other distances count who got to the line first.
  const rivalsAhead = (simState.skaters ?? []).filter((s) => {
    if (s.isGhost || s === player || s.disqualReason !== null) return false;
    if (simState.distanceId === 'mass_start') return s.sprintPoints > (player?.sprintPoints ?? 0);
    return s.finishTimeSec != null && (player?.finishTimeSec ?? Number.POSITIVE_INFINITY) > s.finishTimeSec;
  }).length;
  const place = isDq ? 0 : 1 + rivalsAhead;
  const won = !isDq && (summary?.wonMatchup ?? place === 1);
  const medal = isDq ? null : place === 1 ? 'gold' : place === 2 ? 'silver' : place === 3 ? 'bronze' : null;

  const evsk = summary?.evsk;
  const venueClassMeta = EVSK_VENUE_CLASS_META[evsk?.venueClass ?? getStadiumEvskClass(stadium)];
  const achievedRank = evsk?.achievedRank ?? 'none';
  const rankMeta = EVSK_RANKS[achievedRank] ?? EVSK_RANKS.none;
  const careerRankMeta = EVSK_RANKS[career.currentRank] ?? EVSK_RANKS.none;
  const nextRankId = evsk?.nextRank;
  const nextRankMeta = nextRankId ? (EVSK_RANKS[nextRankId] ?? null) : null;
  const ladderTop = Math.max(1, EVSK_ORDER.indexOf(PROGRESS_LADDER_TOP));
  const rankProgress = Math.max(0.08, Math.min(1, EVSK_ORDER.indexOf(rankMeta.id) / ladderTop));

  const showTimingNotice =
    !isDq &&
    (Boolean(evsk?.wasCappedByArena) ||
      !stadium.hasElectronicTiming ||
      (simState.distanceId === '10000m' && simState.category === 'women'));

  const obstructionPenaltySec = player?.penaltyTimeSec ?? 0;
  const hadObstructionWarning = simState.events.some(
    (e) =>
      e.type === 'crossover_violation' &&
      e.skaterId === player?.id &&
      e.detail === 'obstruction'
  );
  const showObstructionPenaltyNotice =
    !isDq && (obstructionPenaltySec > 0 || hadObstructionWarning);

  const handleShareRankCard = async () => {
    if (isDq || finishTimeSec == null) return;
    await platformService.shareRankCard(
      {
        rank: achievedRank,
        distanceId: simState.distanceId,
        stadiumId: stadium.id,
        timeSec: finishTimeSec,
      },
      {
        lang,
        stadiumName: t(lang, stadium.nameKey),
        rankLabel: t(lang, rankMeta.nameKey),
      }
    );
  };

  const handleShareGhost = async () => {
    if (isDq || !recordedGhost) return;
    const encoded = encodeGhostRun(recordedGhost);
    await platformService.inviteWithGhost(encoded, {
      lang,
      playerName: career.playerName,
      distanceId: simState.distanceId,
      stadiumId: stadium.id,
      finishTimeCs: recordedGhost.finishTimeCs,
    });
  };

  const handleDoubleCoins = async () => {
    await claimRewarded('double_coins');
  };

  const handleRetryDq = async () => {
    const ok = await claimRewarded('false_start_retry');
    if (ok) {
      onRetryRewarded();
    }
  };

  const handleContinueWithInterstitial = async (next: () => void) => {
    await platformService.showInterstitial({ lang });
    next();
  };

  const splits = player?.splitsSec ?? [];
  const dqReason = t(lang, player?.disqualReason ?? 'race.dqFalseStart');
  const ribbonText = isDq ? t(lang, 'race.dqTitle') : t(lang, won ? 'results.victory' : 'results.finish');
  const bladesWorn = career.bladeSharpnessPct < WORN_BLADES_PCT;
  const heroBase = heroPath(simState.category, player?.faceId ?? career.faces?.[simState.category]);
  const { src: heroSrc, tinted: heroTinted } = useEquippedHeroSrc(heroBase, career.equippedGear);

  return (
    <div className={`results${isDq || !won ? ' results--lost' : ''}`} data-testid="results-screen">
      <picture className="results__bg">
        <img
          src={ART.backgrounds.finishIce}
          alt=""
          draggable={false}
          decoding="async"
        />
      </picture>
      <img
        className={`results__athlete${won && !isDq ? ' results__athlete--win' : ' results__athlete--rest'}`}
        data-testid="results-hero-img"
        data-gear-suit={career.equippedGear.suit}
        data-gear-boots={career.equippedGear.boots}
        data-gear-blades={career.equippedGear.blades}
        data-gear-visor={career.equippedGear.visor}
        data-gear-tinted={String(heroTinted)}
        alt=""
        draggable={false}
        decoding="async"
        src={heroSrc}
      />
      <CoinsPill />

      <section className={`results__panel${isDq ? ' results__panel--dq' : ''}`} aria-label={ribbonText}>
        <h1 className={`results__ribbon${isDq ? ' results__ribbon--dq' : won ? '' : ' results__ribbon--plain'}`}>
          {ribbonText}
        </h1>

        {!isDq && summary?.evsk.isPersonalBest && (
          <div className="results__record">
            <ArtIcon src={ART.icon('record_star')} />
            {t(lang, 'race.personalBest')}
          </div>
        )}

        <div className={`results__time tabular-nums${isDq ? ' results__time--dq' : ''}`} data-testid="finish-time-value">
          {isDq || finishTimeSec == null ? 'DQ' : formatRaceTime(finishTimeSec)}
        </div>

        <div className="results__venue tabular-nums">
          {t(lang, stadium.nameKey)} • {t(lang, distCfg.nameKey)}
          <span className="results__venue-lap">
            {lapLengthM}
            {t(lang, 'common.metersShort')}
          </span>
        </div>

        <div className="results__tags">
          <span
            className="sr-only"
            data-testid="race-phase"
            data-phase={simState.phase}
          >
            {isDq ? 'DQ' : t(lang, 'race.finishTitle')}
          </span>
          {!isDq && place > 0 && (simState.distanceId === 'mass_start' || simState.distanceId === 'team_pursuit' || !won) && (
            <span className="hud-chip">
              {simState.distanceId === 'mass_start' || simState.distanceId === 'team_pursuit'
                ? t(lang, 'results.place', { place })
                : t(lang, 'race.lossMatchup')}
            </span>
          )}
          {isLiveOnlineRace && (
            <span className="chip chip--green" data-testid="results-online-badge">
              {t(lang, 'online.raceResultLive')}
            </span>
          )}
          {simState.lastReactionSec !== null && (
            <span className="hud-chip tabular-nums">
              {t(lang, 'race.reaction', { sec: simState.lastReactionSec.toFixed(2) })}
            </span>
          )}
          {!isDq && (
            <span className="hud-chip" data-testid="results-evsk-class">
              {t(lang, venueClassMeta.shortKey)}
            </span>
          )}
          {isOfficialEvent && (
            <span className="chip chip--amber" data-testid="results-event-rank">
              {eventRank && eventTotal
                ? t(lang, 'events.rankSummary', { rank: eventRank, total: eventTotal })
                : t(lang, 'events.badgeOfficial')}
            </span>
          )}
          {isWarmupEvent && (
            <span className="chip chip--cyan" data-testid="results-warmup-badge">
              {t(lang, 'events.badgeWarmup')}
            </span>
          )}
        </div>

        {isDq ? (
          <>
            <div className="results__dq" data-testid="evsk-result-badge">
              {dqReason}
            </div>
            {/* A disqualification costs the race, not the rank. */}
            <div className="results__rank results__rank--kept">
              <i className="results__rank-glow" aria-hidden="true" />
              <ArtIcon src={ART.evskShield(careerRankMeta.id)} />
              <span className="results__rank-label">{t(lang, careerRankMeta.shortKey)}</span>
            </div>
            <span className="results__kept">{t(lang, 'results.currentRank')}</span>
          </>
        ) : (
          <>
            <div
              className="results__rank"
              data-testid="evsk-result-badge"
              title={`${t(lang, 'race.evskRankEarned')}: ${t(lang, rankMeta.nameKey)}`}
            >
              <i className="results__rank-glow" aria-hidden="true" />
              <ArtIcon src={ART.evskShield(rankMeta.id)} />
              <span className="results__rank-label">{t(lang, rankMeta.shortKey)}</span>
              <span className="sr-only">
                {t(lang, 'race.evskRankEarned')}: {t(lang, rankMeta.nameKey)}
              </span>
            </div>

            {nextRankMeta && (
              <div className="results__progress" aria-label={t(lang, 'results.rankProgress')}>
                <span className="results__progress-track">
                  <span className="results__progress-fill" style={{ width: `${Math.round(rankProgress * 100)}%` }} />
                </span>
                <span
                  className="results__progress-next"
                  title={
                    evsk?.deltaToNextSec != null
                      ? t(lang, 'results.nextRankGap', {
                          rank: t(lang, nextRankMeta.shortKey),
                          sec: evsk.deltaToNextSec.toFixed(2),
                        })
                      : undefined
                  }
                >
                  <ArtIcon src={ART.evskShield(nextRankMeta.id)} />
                  {evsk?.deltaToNextSec != null && (
                    <span className="results__progress-delta tabular-nums">
                      +{evsk.deltaToNextSec.toFixed(2)}
                      {t(lang, 'common.secondsShort')}
                    </span>
                  )}
                </span>
              </div>
            )}
          </>
        )}

        {!isDq && summary && (
          <div className="results__rewards">
            <span className="results__chip results__chip--coins tabular-nums">
              <ArtIcon src={ART.icon('coins')} />
              +{summary.coinsEarned}
            </span>
            <span className="results__chip results__chip--rating tabular-nums">
              <ArtIcon src={ART.icon('trophy')} />
              +{summary.ratingEarned}
            </span>
            {medal && (
              <span className="results__chip results__chip--medal tabular-nums">
                <ArtIcon src={ART.medal(medal)} />
                {place}
              </span>
            )}
          </div>
        )}

        {!isDq && splits.length > 0 && (
          <table className="results__splits" data-testid="splits-table">
            <tbody>
              {splits.map((cumSec, idx) => {
                const prevSec = idx > 0 ? splits[idx - 1] : 0;
                const lapDur = Math.max(0, cumSec - prevSec);
                return (
                  <tr key={idx} data-testid={`split-row-${idx + 1}`} title={formatRaceTime(cumSec)}>
                    <td className="tabular-nums">
                      {t(lang, 'results.splitChip', { lap: idx + 1, sec: lapDur.toFixed(2) })}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        {showObstructionPenaltyNotice && (
          <div className="results__notice" data-testid="obstruction-penalty-notice" role="alert">
            {t(lang, 'race.obstructionPenaltyResult', {
              sec: (obstructionPenaltySec > 0
                ? obstructionPenaltySec
                : CROSSOVER_OBSTRUCTION_PENALTY_SEC
              ).toFixed(2),
            })}
          </div>
        )}

        {showTimingNotice && (
          <div className="results__notice" data-testid="evsk-timing-notice">
            {!distCfg.officialEvskCategories.includes(simState.category)
              ? t(lang, 'race.exhibitionNote')
              : !stadium.hasElectronicTiming
                ? t(lang, 'stadiums.timingCapNotice')
                : t(lang, 'evsk.cappedByArena', { rank: t(lang, rankMeta.shortKey) })}
          </div>
        )}

        <div className="results__actions">
          <div className="results__actions-primary">
            {isDq && !isOfficialEvent ? (
              <button
                type="button"
                data-testid="btn-retry-rewarded"
                className="gbtn gbtn--gold gbtn--lg"
                aria-label={t(lang, 'race.rewardedRetry')}
                title={t(lang, 'race.rewardedRetry')}
                onClick={handleRetryDq}
              >
                <RotateCcw size={18} />
                {t(lang, 'results.retryShort')}
              </button>
            ) : isOfficialEvent ? (
              <button
                type="button"
                data-testid="btn-open-events"
                className="gbtn gbtn--gold gbtn--lg"
                onClick={() => handleContinueWithInterstitial(onOpenEvents ?? onBackToHub)}
              >
                {t(lang, 'events.tournamentTableBtn')}
              </button>
            ) : (
              <button
                type="button"
                data-testid="btn-race-again"
                className="gbtn gbtn--green gbtn--lg"
                onClick={() => handleContinueWithInterstitial(onRaceAgain)}
              >
                {isWarmupEvent ? t(lang, 'events.warmupAgain') : t(lang, 'race.raceAgain')}
              </button>
            )}

            <button
              type="button"
              data-testid="btn-back-to-hub"
              className="gbtn gbtn--glass gbtn--lg results__base"
              aria-label={t(lang, 'race.backToHub')}
              title={t(lang, 'race.backToHub')}
              onClick={() => handleContinueWithInterstitial(onBackToHub)}
            >
              <Home size={18} />
              {t(lang, 'results.baseShort')}
            </button>
          </div>

          {!isDq && (
            <div className="results__actions-secondary">
              {!INFINITE_COINS && summary && !summary.doubleCoinsClaimed && summary.coinsEarned > 0 && (
                <button
                  type="button"
                  data-testid="btn-double-coins"
                  className="gbtn gbtn--gold gbtn--sm"
                  aria-label={t(lang, 'race.rewardedDouble')}
                  title={t(lang, 'race.rewardedDouble')}
                  onClick={handleDoubleCoins}
                >
                  <ArtIcon src={ART.icon('coins')} className="gbtn__art" />
                  {t(lang, 'results.doubleCoinsShort')}
                </button>
              )}

              <button
                type="button"
                data-testid="btn-share-rank-card"
                className="gbtn gbtn--glass gbtn--sm"
                aria-label={t(lang, 'race.shareVk')}
                title={t(lang, 'race.shareVk')}
                onClick={handleShareRankCard}
              >
                <Share2 size={15} />
                {t(lang, 'results.shareVkShort')}
              </button>

              {recordedGhost && (
                <button
                  type="button"
                  data-testid="btn-share-ghost"
                  className="gbtn gbtn--glass gbtn--sm"
                  aria-label={t(lang, 'race.inviteGhost')}
                  title={t(lang, 'race.inviteGhost')}
                  onClick={handleShareGhost}
                >
                  <Send size={15} />
                  {t(lang, 'results.inviteGhostShort')}
                </button>
              )}

              {bladesWorn && onOpenWorkshop && (
                <button
                  type="button"
                  data-testid="nav-workshop"
                  className="gbtn gbtn--orange gbtn--sm"
                  onClick={onOpenWorkshop}
                >
                  {t(lang, 'results.workshopHint')}
                </button>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
