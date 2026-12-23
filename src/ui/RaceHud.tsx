import type { ReactNode } from 'react';
import { AlertTriangle, ArrowLeftRight, Wind } from 'lucide-react';
import { HUD_HINT } from '../config/animation';
import { POWER, TURN } from '../config/raceControl';
import { DISTANCES_CONFIG } from '../config/distances';
import { computeGhostDeltaSec } from '../engine/ghostRecorder';
import {
  computeDistanceRaceLayout,
  cyclicSDistance,
  forwardSDistance,
  isInCrossoverZone,
} from '../engine/trackGeometry';
import { t, type SupportedLang } from '../i18n';
import type {
  CameraPreference,
  FootSide,
  GhostRun,
  PaceMode,
  RaceSimulationState,
  SkaterSkinId,
} from '../types/domain';
import { portraitPath } from '../config/appearance';
import { HudLayoutPicker, useHudLayout } from './race/HudLayout';
import { heroMediaUrl } from './art';
import { ArtIcon } from './components/ArtIcon';
import { formatRaceTime, formatSignedDelta } from './format';
import { PauseDialog, RaceMenu } from './race/RaceMenu';
import { SkateControls } from './race/SkateControls';
import { TrackProgress } from './race/TrackProgressCard';
import { nearestRival } from './race/nearestRival';

export interface RaceHudProps {
  powerPct?: number;
  onPowerChange?: (power: number) => void;
  onBoostChange?: (active: boolean) => void;
  simState: RaceSimulationState;
  lang: SupportedLang;
  paceMode: PaceMode;
  activeGhost: GhostRun | null;
  rhythmBanner: string;
  warningBanner: string | null;
  isPaused: boolean;
  /** The race is over: controls are locked and the finish banner is up. */
  raceOver?: boolean;
  /** The results screen is visible above the canvas, so hide HUD layers completely. */
  resultsVisible?: boolean;
  /** Includes the third finisher in team pursuit. Only valid after the race. */
  officialTime?: number;
  /** Sprite skins of the duel, for the portraits and flags on the VS strip. */
  playerSkin?: SkaterSkinId;
  opponentSkin?: SkaterSkinId;
  soundMuted: boolean;
  effectiveMuted: boolean;
  cameraPref: CameraPreference;
  isMobileViewport: boolean;
  sessionKind?: 'regular' | 'event_warmup' | 'event_official';
  isLiveOnline?: boolean;
  isBeginner?: boolean;
  rivalSkins?: Readonly<Record<string, SkaterSkinId>>;
  nextFootSide?: FootSide;
  onPush: (side?: FootSide) => void;
  onSwapLane: () => void;
  onPaceChange: (mode: PaceMode) => void;
  onSteerChange: (dir: number) => void;
  onTogglePause: () => void;
  onToggleMute: () => void;
  onToggleCamera: () => void;
  onOpenHowToPlay?: () => void;
  onExitRace: () => void;
}

type FlagCode = 'ru' | 'nl' | 'ca' | 'jp' | 'ice';

/** National colours shown beside the portraits on the VS strip. */
const FLAG_BY_SKIN: Readonly<Record<SkaterSkinId, FlagCode>> = {
  player: 'ru',
  female: 'ru',
  gold_pro: 'ru',
  rival: 'ru',
  rival_female: 'ru',
  rival_orange: 'nl',
  rival_iceblue: 'ice',
  rival_canada: 'ca',
  rival_japan: 'jp',
};

/** Broadcast clock without the leading zero on minutes: `0:34.82`. */
function formatClock(sec: number): string {
  return formatRaceTime(sec).replace(/^0/, '');
}

function getPhaseLabel(lang: SupportedLang, phase: RaceSimulationState['phase']): string {
  switch (phase) {
    case 'countdown':
      return t(lang, 'race.countdown');
    case 'marks':
      return t(lang, 'race.marks');
    case 'ready':
      return t(lang, 'race.ready');
    case 'hold':
      return t(lang, 'race.hold');
    case 'running':
      return t(lang, 'race.gun');
    case 'photofinish':
      return t(lang, 'race.photofinish');
    case 'finished':
      return t(lang, 'race.finishTitle');
    case 'dq':
      return t(lang, 'race.dqTitle');
    default:
      return phase;
  }
}

function FlagChip({ code }: { code: FlagCode }) {
  return <i className={`flag flag--${code}`} aria-hidden="true" />;
}

export function RaceHud({
  powerPct,
  onPowerChange,
  onBoostChange,
  simState,
  lang,
  paceMode,
  activeGhost,
  rhythmBanner,
  warningBanner,
  isPaused,
  raceOver = false,
  resultsVisible = false,
  officialTime,
  playerSkin = 'player',
  opponentSkin: fallbackSkin = 'rival',
  rivalSkins,
  nextFootSide = 'L',
  soundMuted,
  effectiveMuted,
  cameraPref,
  isMobileViewport,
  sessionKind,
  isLiveOnline = false,
  isBeginner = false,
  onPush,
  onSwapLane,
  onPaceChange,
  onTogglePause,
  onToggleMute,
  onToggleCamera,
  onOpenHowToPlay,
  onExitRace,
}: RaceHudProps) {
  const hud = useHudLayout();
  const menu = {
    lang,
    isPaused,
    onTogglePause,
    onToggleMute,
    soundMuted,
    effectiveMuted,
    cameraPref,
    isMobileViewport,
    onToggleCamera,
    onExitRace,
  };
  const player = simState.skaters.find((s) => s.isPlayer) ?? simState.skaters[0];
  const opponent = nearestRival(simState, player);
  const ghostSkater = simState.skaters.find((s) => s.isGhost) ?? null;
  /** Who the duel strip shows on the right: the live rival, or else the ghost. */
  const duelRival = opponent ?? ghostSkater;
  const opponentSkin = opponent ? (rivalSkins?.[opponent.id] ?? fallbackSkin) : fallbackSkin;

  const distCfg = DISTANCES_CONFIG[simState.distanceId];
  const layout = computeDistanceRaceLayout(
    simState.geometry,
    simState.distanceId,
    simState.category
  );

  const inZone = isInCrossoverZone(simState.geometry, player.sAlongOval);
  const hasCrossovers = distCfg.hasCrossovers;
  const crossoverActive = hasCrossovers && inZone && simState.mustSwapThisStraight;
  const crossoverOmitted =
    hasCrossovers &&
    inZone &&
    distCfg.omitFirstStraightCrossover &&
    !simState.mustSwapThisStraight &&
    simState.crossoverCompletedForLap === 0;

  const playerRemainingM = Math.max(0, player.targetDistanceM - player.distanceM);
  const oppRemainingM = opponent ? Math.max(0, opponent.targetDistanceM - opponent.distanceM) : 0;
  const samePassOverlapEligible = Boolean(
    opponent &&
      !opponent.isGhost &&
      Math.abs(playerRemainingM - oppRemainingM) <= simState.geometry.lapLengthM * 0.45
  );
  const crossoverGapM =
    samePassOverlapEligible && opponent
      ? cyclicSDistance(player.sAlongOval, opponent.sAlongOval, simState.geometry.lapLengthM)
      : null;
  const ovalForwardGapM =
    opponent && !opponent.isGhost
      ? forwardSDistance(player.sAlongOval, opponent.sAlongOval, simState.geometry.lapLengthM)
      : null;
  const playerAheadOfOpp = Boolean(
    opponent && !opponent.isGhost && playerRemainingM < oppRemainingM - 0.1
  );
  const yieldSuggested =
    crossoverActive &&
    player.lane === 'inner' &&
    opponent?.lane === 'outer' &&
    crossoverGapM !== null &&
    crossoverGapM <= 3.0;

  const lapText = `${player.currentLap}/${layout.totalLaps}`;
  const isFinishingStraight =
    playerRemainingM <= simState.geometry.straightLengthM && !crossoverActive;

  const preStart =
    simState.phase === 'countdown' ||
    simState.phase === 'marks' ||
    simState.phase === 'ready' ||
    simState.phase === 'hold';
  const racing = simState.phase === 'running' || simState.phase === 'photofinish';
  const showDrawBanner =
    Boolean(simState.startDraw) && (preStart || (racing && simState.raceClockSec <= 2.5));
  const showPhase = simState.phase !== 'running' || simState.raceClockSec <= HUD_HINT.startSec;
  const control = simState.control;
  const turn = control?.turn ?? 'idle';
  const reportLine = (player.turnFeedbackSec ?? 0) > 0;
  const late = turn === 'open' && (control?.seconds ?? 0) < TURN.lateSec;
  const missed = late || (reportLine && player.turnLine !== 'clean');
  const showRhythm =
    racing && (reportLine || turn !== 'idle' || control?.starting || !!rhythmBanner);
  const feedback =
    turn === 'open'
      ? t(lang, late ? 'race.lateNow' : 'race.enterNow')
      : turn === 'approach'
        ? rhythmBanner || t(lang, 'race.turnSoon')
        : turn === 'locked' || reportLine
          ? t(
              lang,
              player.turnLine === 'cut'
                ? 'race.cut'
                : player.turnLine === 'wide'
                  ? 'race.wide'
                  : 'race.turnGood'
            )
          : turn === 'fall'
            ? t(lang, 'race.fall')
            : rhythmBanner ||
              (control?.starting ? t(lang, 'race.quickTaps', { count: POWER.launchTaps }) : '');
  // The simulation tick may end a few milliseconds past the line.
  const finishTime = simState.phase === 'finished' ? (officialTime ?? player.finishTimeSec) : null;
  const showFalseStartWarning = player.falseStarts > 0 && preStart;
  // Status chips stay in the DOM for the test harness but only take the ice when they
  // have something to say, so the top of the frame stays as clean as the references.
  const statusVisible =
    racing ||
    crossoverActive ||
    crossoverOmitted ||
    player.inDraft ||
    simState.distanceId === 'mass_start' ||
    (preStart && !raceOver) ||
    showFalseStartWarning ||
    warningBanner !== null;

  const ghostDeltaSec =
    ghostSkater && activeGhost
      ? computeGhostDeltaSec(activeGhost, player.distanceM, simState.raceClockSec, player.speedMs)
      : null;

  const liveRival =
    simState.hasLiveHumanPeer && duelRival?.isRemoteHuman && racing ? duelRival : null;
  let liveRivalGapNode: ReactNode = null;
  if (liveRival) {
    if (liveRival.disqualReason) {
      liveRivalGapNode = (
        <span
          className="scoreboard__delta scoreboard__delta--live is-ahead"
          data-testid="live-rival-gap"
          data-ahead="true"
        >
          {t(lang, 'online.rivalDqHud', { name: liveRival.name })}
        </span>
      );
    } else if (liveRival.finishTimeSec != null) {
      liveRivalGapNode = (
        <span
          className="scoreboard__delta scoreboard__delta--live tabular-nums"
          data-testid="live-rival-gap"
          data-ahead="false"
        >
          {t(lang, 'online.rivalFinishedHud', {
            name: liveRival.name,
            time: formatClock(liveRival.finishTimeSec),
          })}
        </span>
      );
    } else {
      const distDeltaM = player.distanceM - liveRival.distanceM;
      if (Math.abs(distDeltaM) >= 0.3) {
        const refSpeed = Math.max(6, player.speedMs, liveRival.speedMs);
        const secDelta = -(distDeltaM / refSpeed);
        const ahead = distDeltaM >= 0;
        const signed = `${secDelta > 0 ? '+' : secDelta < 0 ? '−' : ''}${Math.abs(secDelta).toFixed(2)}`;
        liveRivalGapNode = (
          <span
            className={`scoreboard__delta scoreboard__delta--live tabular-nums${
              ahead ? ' is-ahead' : ' is-behind'
            }`}
            data-testid="live-rival-gap"
            data-ahead={String(ahead)}
          >
            {liveRival.name}: {signed} {t(lang, 'common.secondsShort')}
          </span>
        );
      }
    }
  }

  const scaleRounded = Math.round(simState.timeScale * 10) / 10;
  const lactateVal = Math.round(player.lactatePct);
  const hrVal = Math.round(player.heartRateBpm);
  const swapShortLabel =
    simState.distanceId === 'team_pursuit'
      ? t(lang, 'race.rotateLeadShort')
      : t(lang, 'race.swapLaneShort');

  const cursorPct = Math.max(0, Math.min(100, simState.rhythmCursor * 100));
  const winStartPct = Math.max(
    0,
    (simState.rhythmWindow.center - simState.rhythmWindow.halfWidth) * 100
  );
  const winWidthPct = Math.min(100, simState.rhythmWindow.halfWidth * 2 * 100);

  const lapLabel = t(lang, 'race.lap', {
    current: player.currentLap,
    total: layout.totalLaps,
  });
  const beginnerTip =
    isBeginner && racing && !raceOver
      ? control?.starting
        ? t(lang, 'race.beginnerLaunch', { count: POWER.launchTaps })
        : yieldSuggested
          ? t(lang, 'race.beginnerYield')
          : crossoverActive
            ? t(lang, 'race.beginnerCrossover')
            : turn === 'open' || turn === 'approach'
              ? t(lang, 'race.beginnerTurn')
              : isFinishingStraight
                ? t(lang, 'race.beginnerFinish')
                : t(lang, 'race.beginnerStraight')
      : null;
  const armbandTitle = (band: 'white' | 'red'): string =>
    band === 'white' ? t(lang, 'race.whiteArmband') : t(lang, 'race.redArmband');
  const laneShort = (lane: 'inner' | 'outer'): string =>
    lane === 'inner' ? t(lang, 'race.laneInnerShort') : t(lang, 'race.laneOuterShort');

  return (
    <div
      className="race-hud"
      data-layout={hud.layout}
      data-ended={raceOver}
      data-results={resultsVisible ? 'true' : undefined}
    >
      <div className="race-panel">
        <div className="scoreboard">
          <span className="scoreboard__distance">{t(lang, distCfg.nameKey)}</span>
          <span className="scoreboard__sep" aria-hidden="true" />
          <span className="scoreboard__time tabular-nums" data-testid="race-timer">
            {formatClock(finishTime ?? simState.raceClockSec)}
          </span>

          <span
            className="hud-pill hud-pill--lap"
            data-testid="race-lap-counter"
            aria-label={lapLabel}
          >
            {t(lang, 'race.lapShort')} <b>{lapText}</b>
          </span>
          {simState.hasLiveHumanPeer && (
            <span className="hud-live-pill" data-testid="hud-live-badge">
              <i className="hud-live-pill__dot" aria-hidden="true" />
              {duelRival?.isRemoteHuman && duelRival.name
                ? `${t(lang, 'online.liveBadge')} · ${duelRival.name}`
                : t(lang, 'online.liveBadge')}
            </span>
          )}
          {sessionKind === 'event_official' && (
            <span className="chip chip--amber" data-testid="hud-event-badge" style={{ marginLeft: 6, fontSize: 10 }}>
              {t(lang, 'events.badgeOfficial')}
            </span>
          )}
          {sessionKind === 'event_warmup' && (
            <span className="chip chip--cyan" data-testid="hud-warmup-badge" style={{ marginLeft: 6, fontSize: 10 }}>
              {t(lang, 'events.badgeWarmup')}
            </span>
          )}
        </div>
        <div className="race-progress" aria-hidden="true">
          <i
            style={{
              transform: 'scaleX(' + Math.min(1, player.distanceM / player.targetDistanceM) + ')',
            }}
          />
        </div>
        <div className="duel">
          <span
            className={`duel__band duel__band--${player.armband}`}
            data-testid="skater-armband-player"
            data-lane={player.lane}
            title={`${armbandTitle(player.armband)} · ${laneShort(player.lane)}`}
          >
            <span className="sr-only">
              {armbandTitle(player.armband)}, {laneShort(player.lane)}
            </span>
          </span>
          <span className="duel__skater">
            <FlagChip code={FLAG_BY_SKIN[playerSkin]} />
            <ArtIcon src={heroMediaUrl(portraitPath(simState.category, player.faceId))} className="duel__avatar" />
          </span>
          <span className="duel__vs">{t(lang, 'race.vsShort')}</span>
          <span
            className={`duel__skater duel__skater--opponent${
              duelRival
                ? ` duel__skater--${duelRival.armband}${duelRival.isGhost ? ' is-ghost' : ''}`
                : ''
            }`}
            data-testid="skater-armband-opponent"
            data-lane={duelRival?.lane ?? ''}
            title={
              duelRival
                ? `${armbandTitle(duelRival.armband)} · ${laneShort(duelRival.lane)}`
                : undefined
            }
          >
            <span className="sr-only">
              {duelRival ? `${armbandTitle(duelRival.armband)}, ${laneShort(duelRival.lane)}` : ''}
            </span>
            <FlagChip code={FLAG_BY_SKIN[opponentSkin]} />
            <ArtIcon src={heroMediaUrl(portraitPath(simState.category, duelRival?.faceId ?? 1))} className="duel__avatar" />
            {duelRival?.isRemoteHuman && (
              <span className="duel__live-tag" data-testid="hud-rival-live-tag">
                {t(lang, 'online.liveBadge')}
              </span>
            )}
          </span>
          <span
            className={`duel__energy sr-only${
              player.isBonked || lactateVal >= 85
                ? ' is-critical'
                : lactateVal >= 60
                  ? ' is-high'
                  : ''
            }`}
            data-testid="lactate-gauge"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={lactateVal}
            aria-label={t(lang, 'race.lactate')}
          >
            <span
              className="duel__energy-fill"
              style={{ width: `${Math.min(100, Math.max(0, lactateVal))}%` }}
            />
          </span>
          <span className="duel__hr tabular-nums" data-testid="heart-rate-value">
            {hrVal} {t(lang, 'race.bpmUnit')}
          </span>
        </div>

        <div className="race-splits">
          {liveRivalGapNode}
          {simState.coachSplitDeltaSec !== null && (
            <span
              className="scoreboard__delta tabular-nums"
              data-testid="coach-split-board"
              title={t(lang, 'race.coachBoard')}
            >
              {formatSignedDelta(simState.coachSplitDeltaSec).replace(/s$/, '')}
              {t(lang, 'common.secondsShort')}
            </span>
          )}
          {ghostDeltaSec !== null && activeGhost && (
            <span
              className="scoreboard__delta scoreboard__delta--ghost tabular-nums"
              data-testid="ghost-delta-badge"
            >
              {formatSignedDelta(ghostDeltaSec).replace(/s$/, '')}
              {t(lang, 'common.secondsShort')}
            </span>
          )}
        </div>
      </div>
      <div className="race-hud__meta sr-only">
        <span className="hud-chip tabular-nums" data-testid="race-track-length">
          {Math.round(simState.geometry.lapLengthM)}
          {t(lang, 'common.metersShort')}
        </span>
      </div>
      <RaceMenu {...menu} />
      {racing && (
        <TrackProgress
          geometry={simState.geometry}
          player={player}
          rival={duelRival}
          remainingToFinishM={playerRemainingM}
          lang={lang}
        />
      )}
      <div className={`race-hud__status${statusVisible && !raceOver ? '' : ' is-hidden'}`}>
        <span
          className={`hud-chip hud-chip--phase hud-chip--phase-${simState.phase}${showPhase ? '' : ' is-idle'}`}
          data-testid="race-phase"
          data-phase={simState.phase}
        >
          {getPhaseLabel(lang, simState.phase)}
        </span>
        <span
          className={`hud-chip hud-chip--rhythm${!missed && (turn === 'open' || turn === 'locked') ? ' is-hot' : ''}${turn === 'fall' || missed ? ' hud-chip--danger' : ''}${showRhythm ? '' : ' is-idle'}`}
          data-testid="rhythm-feedback"
        >
          {feedback}
        </span>
        <span
          className={`hud-chip tabular-nums${scaleRounded === 1 ? ' is-idle' : ''}`}
          data-testid="race-timescale"
          data-scale={String(scaleRounded)}
        >
          ×{scaleRounded}
        </span>
        {hasCrossovers && (
          <span
            className={`hud-chip hud-chip--corridor${crossoverActive ? ' is-active' : ''}${
              yieldSuggested ? ' is-warn' : ''
            }${crossoverActive || crossoverOmitted ? '' : ' is-idle'}`}
            data-testid="crossover-corridor"
            data-active={String(crossoverActive)}
            data-omitted={String(crossoverOmitted)}
            data-crossover-gap={crossoverGapM !== null ? crossoverGapM.toFixed(2) : ''}
            data-player-ahead={String(playerAheadOfOpp)}
          >
            <ArrowLeftRight size={12} />
            {yieldSuggested
              ? t(lang, 'race.yieldCue')
              : crossoverActive
                ? t(lang, 'race.crossoverActive')
                : crossoverOmitted
                  ? t(lang, 'race.crossoverOmitted')
                  : swapShortLabel}
          </span>
        )}
        <span
          className={`hud-chip hud-chip--wind${player.inDraft ? ' is-active' : ' is-idle'}`}
          data-testid="slipstream-indicator"
          data-active={String(player.inDraft)}
          data-oval-forward-gap={ovalForwardGapM !== null ? ovalForwardGapM.toFixed(2) : ''}
        >
          <Wind size={12} />
          {t(lang, 'race.slipstream')}
        </span>
        {simState.distanceId === 'mass_start' && (
          <span
            className={`hud-chip hud-chip--points${preStart || player.sprintPoints > 0 ? '' : ' is-idle'}`}
            data-testid="mass-start-sprint-hint"
          >
            {t(lang, 'race.sprintLapsHint', { laps: layout.intermediateSprintLaps.join(', ') })}
            {' · '}
            {t(lang, 'race.points')}: {player.sprintPoints}
          </span>
        )}
        {preStart && !raceOver && (
          <span className="hud-chip hud-chip--hint" data-testid="race-controls-hint">
            {isMobileViewport
              ? t(lang, 'race.controlsHintTouch', { count: POWER.launchTaps })
              : t(lang, 'race.controlsHintDesktop', { count: POWER.launchTaps })}
          </span>
        )}
        {showDrawBanner && simState.startDraw && (
          <span
            className={`hud-chip hud-chip--draw${
              simState.startDraw.kind === 'paired'
                ? ` hud-chip--draw-${simState.startDraw.armband}`
                : ''
            }`}
            data-testid="lane-draw-banner"
          >
            {simState.startDraw.kind === 'paired' && (
              <i
                className={`draw-dot draw-dot--${simState.startDraw.armband}`}
                aria-hidden="true"
              />
            )}
            {simState.startDraw.kind === 'paired'
              ? t(
                  lang,
                  simState.startDraw.lane === 'inner'
                    ? 'race.drawInnerWhite'
                    : 'race.drawOuterRed'
                )
              : simState.startDraw.kind === 'mass_start'
                ? t(lang, 'race.drawPackSlot', {
                    slot: simState.startDraw.packSlot + 1,
                    total: simState.startDraw.packSize,
                  })
                : t(
                    lang,
                    simState.startDraw.straight === 'finish'
                      ? 'race.drawStraightFinish'
                      : 'race.drawStraightBack'
                  )}
          </span>
        )}
        {showFalseStartWarning && (
          <span
            className="hud-chip hud-chip--danger"
            data-testid="false-start-warning"
            role="alert"
          >
            <AlertTriangle size={12} />
            {t(lang, 'race.falseStartWarning')}
          </span>
        )}
        {warningBanner && (
          <span className="hud-chip hud-chip--warn" data-testid="race-warning-banner" role="alert">
            {warningBanner}
          </span>
        )}
        {beginnerTip && (
          <span className="hud-chip hud-chip--beginner" data-testid="race-beginner-tip">
            {beginnerTip}
          </span>
        )}
      </div>
      <SkateControls
        {...{
          lang,
          isPaused,
          raceOver,
          onPush,
          onSwapLane,
          onPaceChange,
          simState,
          powerPct,
          onPowerChange,
          onBoostChange,
          paceMode,
          nextFootSide,
          isMobileViewport,
          crossoverActive,
          yieldSuggested,
          isFinishingStraight,
          swapShortLabel,
        }}
        team={simState.distanceId === 'team_pursuit'}
      />
      {/* Rhythm read-out for assistive tech and the test harness. */}
      <div
        className="sr-only"
        data-testid="rhythm-bar"
        data-cursor={simState.rhythmCursor.toFixed(4)}
        data-window-center={simState.rhythmWindow.center.toFixed(4)}
        data-window-half={simState.rhythmWindow.halfWidth.toFixed(4)}
      >
        <span style={{ left: `${winStartPct}%`, width: `${winWidthPct}%` }}>
          {cursorPct.toFixed(1)}%
        </span>
      </div>

      {raceOver && !resultsVisible && (
        <div
          className={`race-finish-banner${simState.phase === 'dq' ? ' race-finish-banner--dq' : ''}`}
          data-testid="race-finish-banner"
          role="status"
        >
          <span className="race-finish-banner__title">
            {simState.phase === 'dq'
              ? getPhaseLabel(lang, simState.phase)
              : t(lang, 'race.finishBanner')}
          </span>
          {finishTime != null && (
            <span className="race-finish-banner__time tabular-nums">{formatClock(finishTime)}</span>
          )}
        </div>
      )}

      {isPaused && !raceOver && (
        <PauseDialog
          {...menu}
          isLiveOnline={isLiveOnline}
          sessionKind={sessionKind}
          onOpenHowToPlay={onOpenHowToPlay}
        >
          <HudLayoutPicker {...hud} lang={lang} />
        </PauseDialog>
      )}
    </div>
  );
}
