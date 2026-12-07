import { Award, Coins, RotateCcw, Share2, Sparkles, Trophy } from 'lucide-react';
import { CROSSOVER_OBSTRUCTION_PENALTY_SEC } from '../../config/balance';
import { DISTANCES_CONFIG } from '../../config/distances';
import { EVSK_RANKS } from '../../config/evsk';
import { getStadiumById } from '../../config/stadiums';
import { t } from '../../i18n';
import { encodeGhostRun } from '../../sdk/ghostShare';
import { platformService } from '../../sdk/platform';
import { useGameStore, type LastRaceSummary } from '../../store/gameStore';
import type { GhostRun, RaceSimulationState } from '../../types/domain';
import { formatRaceTime } from '../format';

export interface ResultsScreenProps {
  simState: RaceSimulationState;
  summary: LastRaceSummary | null;
  recordedGhost: GhostRun | null;
  onRetryRewarded: () => void;
  onRaceAgain: () => void;
  onBackToHub: () => void;
}

export function ResultsScreen({
  simState,
  summary,
  recordedGhost,
  onRetryRewarded,
  onRaceAgain,
  onBackToHub,
}: ResultsScreenProps) {
  const career = useGameStore((s) => s.career);
  const claimRewarded = useGameStore((s) => s.claimRewarded);

  const lang = career.lang;
  const stadium = getStadiumById(simState.stadiumId);
  const distCfg = DISTANCES_CONFIG[simState.distanceId];
  const player = simState.skaters.find((s) => s.isPlayer) ?? simState.skaters[0];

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
  const evsk = summary?.evsk;
  const achievedRank = evsk?.achievedRank ?? 'none';
  const rankMeta = EVSK_RANKS[achievedRank] ?? EVSK_RANKS.none;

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

  return (
    <div
      data-testid="results-screen"
      className="scroll-region"
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 45,
        background: 'rgba(4, 10, 20, 0.9)',
        backdropFilter: 'blur(8px)',
        padding: '16px',
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'flex-start',
      }}
    >
      <div
        className="glass-card"
        style={{
          width: '100%',
          maxWidth: '640px',
          margin: 'auto 0',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontSize: '12px', color: '#94a3b8', fontWeight: 700 }}>
              {t(lang, stadium.nameKey)} • {t(lang, distCfg.nameKey)} ({Math.round(simState.geometry.lapLengthM)}{' '}
              {t(lang, 'common.metersShort')})
            </div>
            <h1 style={{ margin: '2px 0 0', fontSize: '24px', fontWeight: 900, color: isDq ? '#f87171' : '#f8fafc' }}>
              {isDq ? t(lang, 'race.dqTitle') : t(lang, 'race.finishTitle')}
            </h1>
          </div>

          <span
            data-testid="race-phase"
            data-phase={simState.phase}
            className="badge-pill"
            style={{
              background: isDq ? 'rgba(220, 38, 38, 0.85)' : 'rgba(22, 163, 74, 0.85)',
              color: '#ffffff',
            }}
          >
            {isDq ? 'DQ' : t(lang, 'race.finishTitle')}
          </span>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
            padding: '14px',
            borderRadius: '12px',
            background: 'rgba(6, 13, 24, 0.78)',
            border: `1px solid ${isDq ? 'rgba(239, 68, 68, 0.45)' : 'rgba(56, 189, 248, 0.4)'}`,
          }}
        >
          <div>
            <div className="field-label">{t(lang, 'leaderboard.time')}</div>
            <div
              data-testid="finish-time-value"
              className="tabular-nums"
              style={{
                fontSize: '34px',
                fontWeight: 900,
                color: isDq ? '#f87171' : '#38bdf8',
                lineHeight: 1.1,
              }}
            >
              {isDq || finishTimeSec == null ? 'DQ' : formatRaceTime(finishTimeSec)}
            </div>
            {simState.lastReactionSec !== null && (
              <div className="tabular-nums" style={{ fontSize: '12px', color: '#94a3b8', marginTop: '4px' }}>
                {t(lang, 'race.reaction', { sec: simState.lastReactionSec.toFixed(2) })}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '6px' }}>
            <div
              data-testid="evsk-result-badge"
              className="badge-pill"
              style={{
                padding: '6px 12px',
                fontSize: '13px',
                background: isDq ? 'rgba(127, 29, 29, 0.85)' : 'rgba(20, 83, 45, 0.85)',
                border: `1px solid ${isDq ? '#f87171' : '#4ade80'}`,
                color: '#f8fafc',
              }}
            >
              <Award size={14} />
              <span>
                {isDq
                  ? t(lang, player?.disqualReason ?? 'race.dqFalseStart')
                  : `${t(lang, 'race.evskRankEarned')}: ${t(lang, rankMeta.shortKey)} (${t(lang, rankMeta.nameKey)})`}
              </span>
            </div>

            {!isDq && summary && (
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                <span className="badge-pill tabular-nums" style={{ background: 'rgba(251, 191, 36, 0.16)', color: '#fde68a' }}>
                  <Coins size={12} />
                  {t(lang, 'race.coinsEarned', { coins: summary.coinsEarned })}
                </span>
                <span className="badge-pill tabular-nums" style={{ background: 'rgba(56, 189, 248, 0.16)', color: '#bae6fd' }}>
                  <Trophy size={12} />
                  {t(lang, 'race.ratingEarned', { rating: summary.ratingEarned })}
                </span>
                {summary.evsk.isPersonalBest && (
                  <span className="badge-pill" style={{ background: 'rgba(34, 197, 94, 0.25)', color: '#bbf7d0' }}>
                    <Sparkles size={12} />
                    {t(lang, 'race.personalBest')}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {showObstructionPenaltyNotice && (
          <div
            data-testid="obstruction-penalty-notice"
            style={{
              padding: '9px 12px',
              borderRadius: '10px',
              background: 'rgba(180, 83, 9, 0.32)',
              border: '1px solid rgba(251, 191, 36, 0.65)',
              fontSize: '12px',
              fontWeight: 700,
              color: '#fef3c7',
            }}
          >
            {t(lang, 'race.obstructionPenaltyResult', {
              sec: (obstructionPenaltySec > 0
                ? obstructionPenaltySec
                : CROSSOVER_OBSTRUCTION_PENALTY_SEC
              ).toFixed(2),
            })}
          </div>
        )}

        {showTimingNotice && (
          <div
            data-testid="evsk-timing-notice"
            style={{
              padding: '9px 12px',
              borderRadius: '10px',
              background: 'rgba(180, 83, 9, 0.25)',
              border: '1px solid rgba(251, 191, 36, 0.5)',
              fontSize: '12px',
              fontWeight: 700,
              color: '#fde68a',
            }}
          >
            {!distCfg.officialEvskCategories.includes(simState.category)
              ? t(lang, 'race.exhibitionNote')
              : !stadium.hasElectronicTiming
                ? t(lang, 'stadiums.timingCapNotice')
                : t(lang, 'evsk.cappedByArena', { rank: t(lang, rankMeta.shortKey) })}
          </div>
        )}

        {!isDq && splits.length > 0 && (
          <div style={{ overflowX: 'auto' }}>
            <table
              data-testid="splits-table"
              style={{
                width: '100%',
                borderCollapse: 'collapse',
                fontSize: '13px',
              }}
            >
              <thead>
                <tr style={{ color: '#94a3b8', textAlign: 'left', borderBottom: '1px solid rgba(148,163,184,0.2)' }}>
                  <th style={{ padding: '6px 8px' }}>{t(lang, 'race.lapShort')}</th>
                  <th style={{ padding: '6px 8px' }}>{t(lang, 'race.split')}</th>
                  <th style={{ padding: '6px 8px' }}>{t(lang, 'leaderboard.time')}</th>
                </tr>
              </thead>
              <tbody>
                {splits.map((cumSec, idx) => {
                  const prevSec = idx > 0 ? splits[idx - 1] : 0;
                  const lapDur = Math.max(0, cumSec - prevSec);
                  return (
                    <tr
                      key={idx}
                      data-testid={`split-row-${idx + 1}`}
                      style={{ borderBottom: '1px solid rgba(148,163,184,0.1)' }}
                    >
                      <td className="tabular-nums" style={{ padding: '6px 8px', fontWeight: 700 }}>
                        {idx + 1}
                      </td>
                      <td className="tabular-nums" style={{ padding: '6px 8px', color: '#cbd5e1' }}>
                        +{lapDur.toFixed(2)} {t(lang, 'common.secondsShort')}
                      </td>
                      <td className="tabular-nums" style={{ padding: '6px 8px', fontWeight: 800, color: '#38bdf8' }}>
                        {formatRaceTime(cumSec)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          {isDq ? (
            <button
              type="button"
              data-testid="btn-retry-rewarded"
              className="btn-amber"
              onClick={handleRetryDq}
            >
              <RotateCcw size={15} />
              {t(lang, 'race.rewardedRetry')}
            </button>
          ) : (
            <>
              {summary && !summary.doubleCoinsClaimed && summary.coinsEarned > 0 && (
                <button
                  type="button"
                  data-testid="btn-double-coins"
                  className="btn-amber"
                  onClick={handleDoubleCoins}
                >
                  <Coins size={15} />
                  {t(lang, 'race.rewardedDouble')}
                </button>
              )}

              <button
                type="button"
                data-testid="btn-share-rank-card"
                className="btn-cyan"
                onClick={handleShareRankCard}
              >
                <Share2 size={15} />
                {t(lang, 'race.shareVk')}
              </button>

              {recordedGhost && (
                <button
                  type="button"
                  data-testid="btn-share-ghost"
                  className="btn-cyan"
                  onClick={handleShareGhost}
                >
                  <Sparkles size={15} />
                  {t(lang, 'race.inviteGhost')}
                </button>
              )}
            </>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', marginTop: '4px' }}>
          <button
            type="button"
            data-testid="btn-back-to-hub"
            className="btn-ghost"
            onClick={() => handleContinueWithInterstitial(onBackToHub)}
          >
            {t(lang, 'race.backToHub')}
          </button>

          <button
            type="button"
            data-testid="btn-race-again"
            className="btn-primary"
            onClick={() => handleContinueWithInterstitial(onRaceAgain)}
          >
            {t(lang, 'race.raceAgain')}
          </button>
        </div>
      </div>
    </div>
  );
}
