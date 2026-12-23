import { heroPath } from '../../config/appearance';
import { Home, RotateCcw, Send, Share2, Sparkles } from 'lucide-react';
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
import type { RoomResultsMessage, RoomStandingEntry } from '../../sdk/onlineRaceClient';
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
  liveRoomResults?: RoomResultsMessage | null;
  myRoomPlayerId?: string | null;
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
  liveRoomResults = null,
  myRoomPlayerId = null,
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

  // Derive authoritative live online standings (from server room_results, with local fallback while awaiting first broadcast)
  const fallbackOnlineStandings: RoomStandingEntry[] = isLiveOnlineRace
    ? simState.skaters
        .filter((s) => !s.isGhost && (s.isPlayer || s.isRemoteHuman || s.isHuman))
        .map((s) => ({
          rank: 0,
          playerId: s.isPlayer ? (myRoomPlayerId ?? 'player') : (s.remotePlayerId ?? s.id),
          name: s.name,
          lane: s.lane,
          finishTimeSec: s.disqualReason ? null : s.finishTimeSec,
          disqualified: Boolean(s.disqualReason),
          disqualReason: s.disqualReason,
          sprintPoints: s.sprintPoints,
          finished: Boolean(s.finishTimeSec !== null || s.disqualReason),
          disconnected: false,
          lastDistanceM: s.distanceM,
          deltaSec: null,
        }))
    : [];
  const onlineStandings: RoomStandingEntry[] = isLiveOnlineRace
    ? liveRoomResults?.standings?.length
      ? liveRoomResults.standings
      : fallbackOnlineStandings
    : [];
  const onlineAllFinished = isLiveOnlineRace
    ? liveRoomResults
      ? liveRoomResults.allFinished
      : onlineStandings.length > 0 && onlineStandings.every((r) => r.finished || r.disconnected)
    : false;
  const selfOnlineRow = isLiveOnlineRace
    ? onlineStandings.find((r) => (myRoomPlayerId ? r.playerId === myRoomPlayerId : r.playerId === 'player')) ??
      onlineStandings.find((r) => r.name === player?.name && r.lane === player?.lane) ??
      onlineStandings[0] ??
      null
    : null;
  const rivalOnlineRows = isLiveOnlineRace
    ? onlineStandings.filter((r) => r !== selfOnlineRow)
    : [];
  const primaryRival = rivalOnlineRows[0] ?? null;

  // Finishing place among the live skaters: mass start counts sprint points, the
  // other distances count who got to the line first.
  const rivalsAhead = (simState.skaters ?? []).filter((s) => {
    if (s.isGhost || s === player || s.disqualReason !== null) return false;
    if (simState.distanceId === 'mass_start') return s.sprintPoints > (player?.sprintPoints ?? 0);
    return s.finishTimeSec != null && (player?.finishTimeSec ?? Number.POSITIVE_INFINITY) > s.finishTimeSec;
  }).length;
  const basePlace = isDq ? 0 : 1 + rivalsAhead;
  const place = isLiveOnlineRace
    ? onlineAllFinished
      ? isDq
        ? 0
        : selfOnlineRow && selfOnlineRow.rank > 0
          ? selfOnlineRow.rank
          : basePlace
      : 0
    : basePlace;
  const won = isLiveOnlineRace
    ? !isDq &&
      onlineAllFinished &&
      (liveRoomResults?.winnerPlayerId != null
        ? liveRoomResults.winnerPlayerId === selfOnlineRow?.playerId
        : place === 1)
    : !isDq && (summary?.wonMatchup ?? basePlace === 1);
  const medal = isDq || (isLiveOnlineRace && !onlineAllFinished)
    ? null
    : place === 1
      ? 'gold'
      : place === 2
        ? 'silver'
        : place === 3
          ? 'bronze'
          : null;

  let onlineVerdictText = '';
  let onlineVerdictTone: 'pending' | 'win' | 'loss' | 'draw' = 'pending';
  if (isLiveOnlineRace) {
    if (!onlineAllFinished) {
      onlineVerdictText = t(lang, 'online.waitingRival');
      onlineVerdictTone = 'pending';
    } else if (simState.distanceId === 'mass_start' && onlineStandings.length > 2) {
      if (isDq) {
        onlineVerdictText = t(lang, 'online.verdictLossDq');
        onlineVerdictTone = 'loss';
      } else if (place === 1) {
        onlineVerdictText = t(lang, 'online.verdictPlaceWin', { place });
        onlineVerdictTone = 'win';
      } else {
        onlineVerdictText = t(lang, 'online.verdictPlace', { place });
        onlineVerdictTone = 'loss';
      }
    } else if (isDq && primaryRival?.disqualified) {
      onlineVerdictText = t(lang, 'online.verdictBothDq');
      onlineVerdictTone = 'draw';
    } else if (isDq) {
      onlineVerdictText = t(lang, 'online.verdictLossDq', { name: primaryRival?.name ?? '—' });
      onlineVerdictTone = 'loss';
    } else if (primaryRival?.disqualified) {
      onlineVerdictText = t(lang, 'online.verdictWinRivalDq', { name: primaryRival.name });
      onlineVerdictTone = 'win';
    } else if (primaryRival?.disconnected) {
      onlineVerdictText = t(lang, 'online.verdictWinRivalLeft', { name: primaryRival.name });
      onlineVerdictTone = 'win';
    } else if (
      selfOnlineRow?.finishTimeSec != null &&
      primaryRival?.finishTimeSec != null
    ) {
      const diff = Math.round((selfOnlineRow.finishTimeSec - primaryRival.finishTimeSec) * 100) / 100;
      if (Math.abs(diff) < 0.005) {
        onlineVerdictText = t(lang, 'online.verdictDraw', { name: primaryRival.name });
        onlineVerdictTone = 'draw';
      } else if (diff < 0) {
        onlineVerdictText = t(lang, 'online.verdictWinLead', {
          name: primaryRival.name,
          sec: Math.abs(diff).toFixed(2),
        });
        onlineVerdictTone = 'win';
      } else {
        onlineVerdictText = t(lang, 'online.verdictLoss', {
          name: primaryRival.name,
          sec: diff.toFixed(2),
        });
        onlineVerdictTone = 'loss';
      }
    } else if (won) {
      onlineVerdictText = t(lang, 'online.verdictWinRivalLeft', { name: primaryRival?.name ?? '—' });
      onlineVerdictTone = 'win';
    } else {
      onlineVerdictText = t(lang, 'online.raceResultLive');
      onlineVerdictTone = 'draw';
    }
  }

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

  const isPendingOnline = isLiveOnlineRace && !onlineAllFinished;
  const dqShort = t(lang, 'race.dqShort');
  const nominalM =
    simState.category === 'men' ? distCfg.nominalMetersMen : distCfg.nominalMetersWomen;
  const openingSegmentM =
    lapLengthM > 0 ? Math.round(nominalM - Math.floor(nominalM / lapLengthM) * lapLengthM) : 0;
  const hasOpeningSplit = openingSegmentM > 20 && openingSegmentM < lapLengthM - 20;

  return (
    <div className={`results${isDq || (!won && !isPendingOnline) ? ' results--lost' : ''}`} data-testid="results-screen">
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
          {isDq || finishTimeSec == null ? dqShort : formatRaceTime(finishTimeSec)}
        </div>

        <div className="results__venue tabular-nums">
          {t(lang, stadium.nameKey)} • {t(lang, distCfg.nameKey)}
          <span className="results__venue-lap">
            {lapLengthM}{' '}
            {t(lang, 'common.metersShort')}
          </span>
        </div>

        <div className="results__tags">
          <span
            className="sr-only"
            data-testid="race-phase"
            data-phase={simState.phase}
          >
            {isDq ? dqShort : t(lang, 'race.finishTitle')}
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

        {isLiveOnlineRace && onlineStandings.length > 0 && (
          <div
            className={`results__online results__online--${onlineVerdictTone}`}
            data-testid="online-results-card"
            data-all-finished={String(onlineAllFinished)}
          >
            <div className="results__online-verdict" data-testid="online-results-verdict">
              {!onlineAllFinished && <i className="results__online-pulse" aria-hidden="true" />}
              <span>{onlineVerdictText}</span>
            </div>
            <div className="results__online-table" data-testid="online-standings-table">
              {onlineStandings.map((row) => {
                const isMe = row === selfOnlineRow;
                const rankBadge = row.disqualified
                  ? dqShort
                  : !row.finished && !row.disconnected
                    ? '…'
                    : row.rank > 0
                      ? `#${row.rank}`
                      : '—';
                const statusText = row.disqualified
                  ? t(lang, 'online.statusDq')
                  : row.disconnected
                    ? t(lang, 'online.statusLeft')
                    : row.finishTimeSec != null
                      ? formatRaceTime(row.finishTimeSec)
                      : row.lastDistanceM > 0
                        ? t(lang, 'online.statusRacingDist', {
                            dist: Math.min(
                              Math.round(player?.targetDistanceM ?? row.lastDistanceM),
                              Math.round(row.lastDistanceM)
                            ),
                            total: Math.round(player?.targetDistanceM ?? 500),
                          })
                        : t(lang, 'online.statusRacing');
                const deltaText =
                  row.disqualified || row.disconnected || !row.finished || row.finishTimeSec == null
                    ? '—'
                    : row.rank === 1 && (row.deltaSec ?? 0) === 0
                      ? t(lang, 'online.deltaLeader')
                      : `+${(row.deltaSec ?? 0).toFixed(2)}${t(lang, 'common.secondsShort')}`;
                const armbandClass = row.lane === 'outer' ? 'red' : 'white';
                return (
                  <div
                    key={row.playerId}
                    className={`results__online-row${isMe ? ' is-me' : ''}${row.rank === 1 ? ' is-leader' : ''}`}
                    data-testid="online-standing-row"
                    data-player-id={row.playerId}
                    data-rank={String(row.rank)}
                  >
                    <span
                      className={`results__online-rank${
                        row.disqualified
                          ? ' is-dq'
                          : row.rank === 1
                            ? ' is-gold'
                            : row.rank === 2
                              ? ' is-silver'
                              : row.rank === 3
                                ? ' is-bronze'
                                : ''
                      }`}
                    >
                      {rankBadge}
                    </span>
                    <span className="results__online-name">
                      <i className={`draw-dot draw-dot--${armbandClass}`} aria-hidden="true" />
                      <span className="results__online-name-text">{row.name}</span>
                      {isMe && <em className="results__online-you">{t(lang, 'online.youTag')}</em>}
                    </span>
                    <span className="results__online-time tabular-nums">{statusText}</span>
                    <span className="results__online-delta tabular-nums">{deltaText}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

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
                      {t(lang, 'results.nextRankShort', {
                        rank: t(lang, nextRankMeta.shortKey),
                        sec: evsk.deltaToNextSec.toFixed(2),
                      })}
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
              +{summary.ratingEarned} {t(lang, 'results.ratingUnit')}
            </span>
            {medal && (
              <span className="results__chip results__chip--medal tabular-nums">
                <ArtIcon src={ART.medal(medal)} />
                {t(lang, 'results.place', { place })}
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
                const chipText =
                  idx === 0 && hasOpeningSplit
                    ? t(lang, 'results.openingSplitChip', {
                        m: openingSegmentM,
                        sec: lapDur.toFixed(2),
                      })
                    : t(lang, 'results.splitChip', {
                        lap: hasOpeningSplit ? idx : idx + 1,
                        sec: lapDur.toFixed(2),
                      });
                return (
                  <tr key={idx} data-testid={`split-row-${idx + 1}`} title={formatRaceTime(cumSec)}>
                    <td className="tabular-nums">{chipText}</td>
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
            {isOfficialEvent ? (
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
                <RotateCcw size={18} />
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

          {isDq && !isOfficialEvent && (
            <div className="results__actions-secondary">
              <button
                type="button"
                data-testid="btn-retry-rewarded"
                className="gbtn gbtn--gold gbtn--sm"
                aria-label={t(lang, 'race.rewardedRetry')}
                title={t(lang, 'race.rewardedRetry')}
                onClick={handleRetryDq}
              >
                <Sparkles size={15} />
                {t(lang, 'results.retryAdBonus')}
              </button>
            </div>
          )}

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
