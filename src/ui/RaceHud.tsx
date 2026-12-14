import { AlertTriangle, ArrowLeftRight, Wind } from 'lucide-react';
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
import { avatarForSkin } from './art';
import { ArtIcon } from './components/ArtIcon';
import { formatSignedDelta } from './format';
import { PauseDialog, RaceMenu } from './race/RaceMenu';
import { SkateControls } from './race/SkateControls';
import { nearestRival } from './race/nearestRival';

export interface RaceHudProps {
  simState: RaceSimulationState;
  lang: SupportedLang;
  paceMode: PaceMode;
  activeGhost: GhostRun | null;
  rhythmBanner: string;
  warningBanner: string | null;
  isPaused: boolean;
  /** The race is over: controls are locked and the finish banner is up. */
  raceOver?: boolean;
  /** Sprite skins of the duel, for the portraits and flags on the VS strip. */
  playerSkin?: SkaterSkinId;
  opponentSkin?: SkaterSkinId;
  soundMuted: boolean;
  effectiveMuted: boolean;
  cameraPref: CameraPreference;
  isMobileViewport: boolean;
  rivalSkins?: Readonly<Record<string, SkaterSkinId>>;
  nextFootSide?: FootSide;
  onPush: (side?: FootSide) => void;
  onSwapLane: () => void;
  onPaceChange: (mode: PaceMode) => void;
  onSteerChange: (dir: number) => void;
  onTogglePause: () => void;
  onToggleMute: () => void;
  onToggleCamera: () => void;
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
  if (!Number.isFinite(sec) || sec < 0) return '0:00.00';
  const totalCs = Math.round(sec * 100);
  const mins = Math.floor(totalCs / 6000);
  const secs = Math.floor((totalCs % 6000) / 100);
  const cs = totalCs % 100;
  return `${mins}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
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
  simState,
  lang,
  paceMode,
  activeGhost,
  rhythmBanner,
  warningBanner,
  isPaused,
  raceOver = false,
  playerSkin = 'player',
  opponentSkin: fallbackSkin = 'rival',
  rivalSkins,
  nextFootSide = 'L',
  soundMuted,
  effectiveMuted,
  cameraPref,
  isMobileViewport,
  onPush,
  onSwapLane,
  onPaceChange,
  onSteerChange,
  onTogglePause,
  onToggleMute,
  onToggleCamera,
  onExitRace,
}: RaceHudProps) {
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
  const layout = computeDistanceRaceLayout(simState.geometry, simState.distanceId, simState.category);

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

  const lapText =
    simState.distanceId === 'mass_start' || simState.distanceId === 'team_pursuit'
      ? `${player.currentLap}/${layout.totalLaps}`
      : `${player.currentLap}/${layout.exactLaps.toFixed(2)}`;

  const preStart =
    simState.phase === 'countdown' ||
    simState.phase === 'marks' ||
    simState.phase === 'ready' ||
    simState.phase === 'hold';
  const racing = simState.phase === 'running' || simState.phase === 'photofinish';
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
  const isInSweetSpot =
    Math.abs(simState.rhythmCursor - simState.rhythmWindow.center) <= simState.rhythmWindow.halfWidth;

  const lapLabel = t(lang, 'race.lap', {
    current: player.currentLap,
    total:
      simState.distanceId === 'mass_start' || simState.distanceId === 'team_pursuit'
        ? layout.totalLaps
        : layout.exactLaps.toFixed(2),
  });
  const armbandTitle = (band: 'white' | 'red'): string =>
    band === 'white' ? t(lang, 'race.whiteArmband') : t(lang, 'race.redArmband');
  const laneShort = (lane: 'inner' | 'outer'): string =>
    lane === 'inner' ? t(lang, 'race.laneInnerShort') : t(lang, 'race.laneOuterShort');

  return (
    <div className="race-hud">
      {/* Top broadcast row: lap pill, scoreboard + duel strip, floating controls. */}
      <div className="race-hud__top">
        <div className="race-hud__corner">
          <div className="race-hud__lap-row">
            <span
              className="hud-pill hud-pill--lap"
              data-testid="race-lap-counter"
              aria-label={lapLabel}
            >
              {t(lang, 'race.lapShort')} <b>{lapText}</b>
            </span>
            <span
              className={`hud-chip hud-chip--phase hud-chip--phase-${simState.phase}`}
              data-testid="race-phase"
              data-phase={simState.phase}
            >
              {getPhaseLabel(lang, simState.phase)}
            </span>
          </div>
          <div className="race-hud__meta">
            <span className="hud-chip tabular-nums" data-testid="race-track-length">
              {Math.round(simState.geometry.lapLengthM)}
              {t(lang, 'common.metersShort')}
            </span>
            <span
              className="hud-chip tabular-nums"
              data-testid="race-timescale"
              data-scale={String(scaleRounded)}
            >
              ×{scaleRounded}
            </span>
          </div>
        </div>

        <div className="race-hud__centre">
          <div className="scoreboard">
            <span className="scoreboard__distance">{t(lang, distCfg.nameKey)}</span>
            <span className="scoreboard__sep" aria-hidden="true" />
            <span className="scoreboard__time tabular-nums" data-testid="race-timer">
              {formatClock(simState.raceClockSec)}
            </span>
            {simState.coachSplitDeltaSec !== null && (
              <>
                <span className="scoreboard__sep" aria-hidden="true" />
                <span
                  className="scoreboard__delta tabular-nums"
                  data-testid="coach-split-board"
                  title={t(lang, 'race.coachBoard')}
                >
                  {formatSignedDelta(simState.coachSplitDeltaSec)}
                  {t(lang, 'common.secondsShort')}
                </span>
              </>
            )}
            {ghostDeltaSec !== null && activeGhost && (
              <span
                className="scoreboard__delta scoreboard__delta--ghost tabular-nums"
                data-testid="ghost-delta-badge"
              >
                {formatSignedDelta(ghostDeltaSec)}
                {t(lang, 'common.secondsShort')}
              </span>
            )}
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
              <ArtIcon src={avatarForSkin(playerSkin)} className="duel__avatar" />
            </span>
            <span className="duel__vs">VS</span>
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
              <ArtIcon src={avatarForSkin(opponentSkin)} className="duel__avatar" />
            </span>
            <span
              className={`duel__energy${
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

          <div className={`race-hud__status${statusVisible ? '' : ' is-hidden'}`}>
            <span
              className={`hud-chip hud-chip--rhythm${isInSweetSpot ? ' is-hot' : ''}${racing ? '' : ' is-idle'}`}
              data-testid="rhythm-feedback"
            >
              {rhythmBanner || (isInSweetSpot ? t(lang, 'race.tapOnGreen') : t(lang, 'race.pushCue'))}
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
              <span className="hud-chip hud-chip--points" data-testid="mass-start-sprint-hint">
                {t(lang, 'race.sprintLapsHint', { laps: layout.intermediateSprintLaps.join(', ') })}
                {' · '}
                {t(lang, 'race.points')}: {player.sprintPoints}
              </span>
            )}
            {preStart && !raceOver && (
              <span className="hud-chip hud-chip--hint" data-testid="race-controls-hint">
                {isMobileViewport
                  ? t(lang, 'race.controlsHintTouch')
                  : t(lang, 'race.controlsHintDesktop')}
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
          </div>
        </div>

        <RaceMenu {...menu} canChase={distCfg.supportsChaseCam} />
      </div>

      <SkateControls
        {...{
          lang,
          isPaused,
          raceOver,
          onPush,
          onSwapLane,
          onPaceChange,
          onSteerChange,
          paceMode,
          nextFootSide,
          crossoverActive,
          swapShortLabel,
          isInSweetSpot,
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

      {raceOver && (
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
          {player.finishTimeSec != null && (
            <span className="race-finish-banner__time tabular-nums">
              {formatClock(player.finishTimeSec)}
            </span>
          )}
        </div>
      )}

      {isPaused && <PauseDialog {...menu} />}
    </div>
  );
}
