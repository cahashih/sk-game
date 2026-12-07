import {
  AlertTriangle,
  ArrowLeftRight,
  Camera,
  ChevronLeft,
  ChevronRight,
  Flame,
  Gauge,
  Pause,
  Play,
  Rabbit,
  Turtle,
  Volume2,
  VolumeX,
  Wind,
  Zap,
} from 'lucide-react';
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
  GhostRun,
  PaceMode,
  RaceSimulationState,
} from '../types/domain';
import { formatRaceTime, formatSignedDelta } from './format';

export interface RaceHudProps {
  simState: RaceSimulationState;
  lang: SupportedLang;
  paceMode: PaceMode;
  activeGhost: GhostRun | null;
  rhythmBanner: string;
  warningBanner: string | null;
  isPaused: boolean;
  soundMuted: boolean;
  effectiveMuted: boolean;
  cameraPref: CameraPreference;
  isMobileViewport: boolean;
  onPush: () => void;
  onSwapLane: () => void;
  onPaceChange: (mode: PaceMode) => void;
  onSteerChange: (dir: number) => void;
  onTogglePause: () => void;
  onToggleMute: () => void;
  onToggleCamera: () => void;
  onExitRace: () => void;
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

export function RaceHud({
  simState,
  lang,
  paceMode,
  activeGhost,
  rhythmBanner,
  warningBanner,
  isPaused,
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
  const player = simState.skaters.find((s) => s.isPlayer) ?? simState.skaters[0];
  const lapLengthM = simState.geometry.lapLengthM;
  const opponentCandidates = simState.skaters.filter(
    (s) =>
      !s.isPlayer &&
      !s.isGhost &&
      s.disqualReason === null &&
      (player.teamId == null || s.teamId !== player.teamId)
  );
  const opponent =
    opponentCandidates.length === 0
      ? null
      : [...opponentCandidates].sort((a, b) => {
          const fwdA = forwardSDistance(player.sAlongOval, a.sAlongOval, lapLengthM);
          const fwdB = forwardSDistance(player.sAlongOval, b.sAlongOval, lapLengthM);
          const aheadA = fwdA > 0 && fwdA <= lapLengthM * 0.5;
          const aheadB = fwdB > 0 && fwdB <= lapLengthM * 0.5;
          if (aheadA !== aheadB) return aheadA ? -1 : 1;
          if (aheadA && aheadB) return fwdA - fwdB;
          return (
            cyclicSDistance(player.sAlongOval, a.sAlongOval, lapLengthM) -
            cyclicSDistance(player.sAlongOval, b.sAlongOval, lapLengthM)
          );
        })[0];
  const ghostSkater = simState.skaters.find((s) => s.isGhost) ?? null;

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
  const oppRemainingM = opponent
    ? Math.max(0, opponent.targetDistanceM - opponent.distanceM)
    : 0;
  const samePassOverlapEligible = Boolean(
    opponent &&
      !opponent.isGhost &&
      Math.abs(playerRemainingM - oppRemainingM) <=
        simState.geometry.lapLengthM * 0.45
  );
  const crossoverGapM =
    samePassOverlapEligible && opponent
      ? cyclicSDistance(
          player.sAlongOval,
          opponent.sAlongOval,
          simState.geometry.lapLengthM
        )
      : null;
  const ovalForwardGapM =
    opponent && !opponent.isGhost
      ? forwardSDistance(
          player.sAlongOval,
          opponent.sAlongOval,
          simState.geometry.lapLengthM
        )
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
      ? `${player.currentLap} / ${layout.totalLaps}`
      : `${player.currentLap} / ${layout.exactLaps.toFixed(2)}`;

  const showFalseStartWarning =
    player.falseStarts > 0 &&
    (simState.phase === 'marks' ||
      simState.phase === 'ready' ||
      simState.phase === 'hold');

  const ghostDeltaSec =
    ghostSkater && activeGhost
      ? computeGhostDeltaSec(
          activeGhost,
          player.distanceM,
          simState.raceClockSec,
          player.speedMs
        )
      : null;

  const scaleRounded = Math.round(simState.timeScale * 10) / 10;
  const lactateVal = Math.round(player.lactatePct);
  const hrVal = Math.round(player.heartRateBpm);
  const swapLabel =
    simState.distanceId === 'team_pursuit'
      ? t(lang, 'race.rotateLead')
      : t(lang, 'race.swapLane');
  const swapShortLabel =
    simState.distanceId === 'team_pursuit'
      ? t(lang, 'race.rotateLeadShort')
      : t(lang, 'race.swapLaneShort');

  // Sweet-spot indicator placement (0..1 -> %)
  const cursorPct = Math.max(0, Math.min(100, simState.rhythmCursor * 100));
  const winStartPct = Math.max(
    0,
    (simState.rhythmWindow.center - simState.rhythmWindow.halfWidth) * 100
  );
  const winWidthPct = Math.min(100, simState.rhythmWindow.halfWidth * 2 * 100);

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: isMobileViewport ? '8px' : '12px',
      }}
    >
      {/* TOP BROADCAST TELEMETRY BAR */}
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: '8px',
          flexWrap: 'wrap',
        }}
      >
        <div
          style={{
            pointerEvents: 'auto',
            background: 'rgba(6, 13, 24, 0.86)',
            backdropFilter: 'blur(8px)',
            border: '1px solid rgba(56, 189, 248, 0.35)',
            borderRadius: '12px',
            padding: isMobileViewport ? '6px 9px' : '8px 12px',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: isMobileViewport ? '6px' : '10px',
            maxWidth: isMobileViewport ? 'calc(100% - 92px)' : '75%',
          }}
        >
          <span style={{ fontWeight: 800, fontSize: isMobileViewport ? '12px' : '14px', color: '#38bdf8' }}>
            {t(lang, distCfg.nameKey)}
          </span>

          <span
            data-testid="race-phase"
            data-phase={simState.phase}
            className="badge-pill"
            style={{
              background:
                simState.phase === 'dq'
                  ? 'rgba(220, 38, 38, 0.85)'
                  : simState.phase === 'running'
                    ? 'rgba(22, 163, 74, 0.85)'
                    : 'rgba(245, 158, 11, 0.85)',
              color: '#ffffff',
            }}
          >
            {getPhaseLabel(lang, simState.phase)}
          </span>

          <span
            data-testid="race-timer"
            className="tabular-nums"
            style={{
              fontWeight: 800,
              fontSize: isMobileViewport ? '15px' : '19px',
              color: '#f8fafc',
            }}
          >
            {formatRaceTime(simState.raceClockSec)}
          </span>

          <span
            data-testid="race-lap-counter"
            className="tabular-nums"
            style={{ fontSize: '12px', fontWeight: 700, color: '#cbd5e1' }}
          >
            {t(lang, 'race.lapShort')} {lapText}
          </span>

          <span
            data-testid="race-track-length"
            className="tabular-nums badge-pill"
            style={{
              background: 'rgba(15, 23, 42, 0.9)',
              border: '1px solid rgba(148, 163, 184, 0.3)',
              color: '#bae6fd',
            }}
          >
            {Math.round(simState.geometry.lapLengthM)} {t(lang, 'common.metersShort')}
          </span>

          <span
            data-testid="race-timescale"
            data-scale={String(scaleRounded)}
            className="tabular-nums badge-pill"
            style={{
              background: scaleRounded > 1 ? 'rgba(245, 158, 11, 0.25)' : 'rgba(15, 23, 42, 0.8)',
              border: `1px solid ${scaleRounded > 1 ? '#fbbf24' : 'rgba(148, 163, 184, 0.3)'}`,
              color: scaleRounded > 1 ? '#fde68a' : '#94a3b8',
            }}
          >
            x{scaleRounded}
          </span>

          {/* Armbands */}
          <span
            data-testid="skater-armband-player"
            data-lane={player.lane}
            className="badge-pill"
            style={{
              background: 'rgba(15, 23, 42, 0.9)',
              border: '1px solid rgba(56, 189, 248, 0.35)',
              color: '#f8fafc',
            }}
          >
            <span
              style={{
                width: '9px',
                height: '9px',
                borderRadius: '2px',
                backgroundColor: player.armband === 'white' ? '#f8fafc' : '#ef4444',
                border: '1px solid #475569',
                display: 'inline-block',
              }}
            />
            {player.armband === 'white'
              ? t(lang, 'race.whiteArmband')
              : t(lang, 'race.redArmband')}
          </span>

          {opponent && (
            <span
              data-testid="skater-armband-opponent"
              data-lane={opponent.lane}
              className="badge-pill"
              style={{
                background: 'rgba(15, 23, 42, 0.85)',
                border: '1px solid rgba(148, 163, 184, 0.25)',
                color: '#cbd5e1',
              }}
            >
              <span
                style={{
                  width: '9px',
                  height: '9px',
                  borderRadius: '2px',
                  backgroundColor: opponent.armband === 'white' ? '#f8fafc' : '#ef4444',
                  border: '1px solid #475569',
                  display: 'inline-block',
                }}
              />
              {opponent.lane === 'inner'
                ? t(lang, 'race.laneInnerShort')
                : t(lang, 'race.laneOuterShort')}
            </span>
          )}
        </div>

        {/* Top-Right Controls: Camera, Mute, Pause */}
        <div
          style={{
            pointerEvents: 'auto',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          {distCfg.supportsChaseCam && (
            <button
              type="button"
              className="icon-btn"
              onClick={onToggleCamera}
              title={t(lang, 'quickSetup.camera')}
              style={{ padding: '7px 9px' }}
            >
              <Camera size={14} color="#38bdf8" />
              {!isMobileViewport && (
                <span>{cameraPref === 'chase_cam' ? 'Chase' : 'TV'}</span>
              )}
            </button>
          )}

          <button
            type="button"
            className="icon-btn"
            data-testid="audio-mute-btn"
            aria-pressed={soundMuted}
            data-effective-muted={effectiveMuted ? 'true' : 'false'}
            onClick={onToggleMute}
            style={{ padding: '7px 9px' }}
          >
            {soundMuted || effectiveMuted ? (
              <VolumeX size={15} color="#f87171" />
            ) : (
              <Volume2 size={15} color="#38bdf8" />
            )}
          </button>

          <button
            type="button"
            className="icon-btn"
            data-testid="btn-race-pause"
            onClick={onTogglePause}
            title={t(lang, 'race.pauseBtn')}
            style={{ padding: '7px 9px' }}
          >
            {isPaused ? <Play size={15} color="#4ade80" /> : <Pause size={15} color="#f8fafc" />}
          </button>
        </div>
      </div>

      {/* FLOATING STATUS STRIPS: Crossover, Slipstream, Ghost Delta, Coach Board, False Start */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '6px',
          marginTop: '4px',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '6px' }}>
          <span
            data-testid="crossover-corridor"
            data-active={String(crossoverActive)}
            data-omitted={String(crossoverOmitted)}
            data-crossover-gap={crossoverGapM !== null ? crossoverGapM.toFixed(2) : ''}
            data-player-ahead={String(playerAheadOfOpp)}
            className="badge-pill"
            style={{
              background: yieldSuggested
                ? 'rgba(180, 83, 9, 0.94)'
                : crossoverActive
                  ? 'rgba(8, 145, 178, 0.9)'
                  : crossoverOmitted
                    ? 'rgba(51, 65, 85, 0.85)'
                    : 'rgba(15, 23, 42, 0.72)',
              border: `1px solid ${yieldSuggested ? '#fbbf24' : crossoverActive ? '#22d3ee' : 'rgba(148, 163, 184, 0.3)'}`,
              color: yieldSuggested ? '#fef3c7' : crossoverActive ? '#ecfeff' : '#cbd5e1',
            }}
          >
            <ArrowLeftRight size={12} />
            {yieldSuggested
              ? t(lang, 'race.yieldCue')
              : crossoverActive
                ? t(lang, 'race.crossoverActive')
                : crossoverOmitted
                  ? t(lang, 'race.crossoverOmitted')
                  : swapLabel}
          </span>

          <span
            data-testid="slipstream-indicator"
            data-active={String(player.inDraft)}
            data-oval-forward-gap={
              ovalForwardGapM !== null ? ovalForwardGapM.toFixed(2) : ''
            }
            className="badge-pill"
            style={{
              background: player.inDraft ? 'rgba(2, 132, 199, 0.92)' : 'rgba(15, 23, 42, 0.65)',
              border: `1px solid ${player.inDraft ? '#7dd3fc' : 'rgba(148, 163, 184, 0.22)'}`,
              color: player.inDraft ? '#ffffff' : '#64748b',
              opacity: player.inDraft ? 1 : 0.72,
            }}
          >
            <Wind size={12} />
            {t(lang, 'race.slipstream')}
          </span>

          {simState.coachSplitDeltaSec !== null && (
            <span
              data-testid="coach-split-board"
              className="badge-pill tabular-nums"
              style={{
                background: 'rgba(2, 6, 23, 0.92)',
                border: '1px solid #38bdf8',
                color: simState.coachSplitDeltaSec <= 0 ? '#4ade80' : '#f87171',
              }}
            >
              {t(lang, 'race.coachBoard')}: {formatSignedDelta(simState.coachSplitDeltaSec)}
            </span>
          )}

          {ghostDeltaSec !== null && activeGhost && (
            <span
              data-testid="ghost-delta-badge"
              className="badge-pill tabular-nums"
              style={{
                background: 'rgba(8, 47, 73, 0.92)',
                border: '1px solid #22d3ee',
                color: ghostDeltaSec <= 0 ? '#4ade80' : '#fca5a5',
              }}
            >
              {activeGhost.playerName}: {formatSignedDelta(ghostDeltaSec)}
            </span>
          )}

          {simState.distanceId === 'mass_start' && (
            <span
              data-testid="mass-start-sprint-hint"
              className="badge-pill"
              style={{
                background: 'rgba(15, 23, 42, 0.85)',
                border: '1px solid rgba(251, 191, 36, 0.4)',
                color: '#fde68a',
              }}
            >
              {t(lang, 'race.sprintLapsHint', {
                laps: layout.intermediateSprintLaps.join(', '),
              })}{' '}
              • {t(lang, 'race.points')}: {player.sprintPoints}
            </span>
          )}
        </div>

        {showFalseStartWarning && (
          <div
            data-testid="false-start-warning"
            className="badge-pill"
            style={{
              background: 'rgba(220, 38, 38, 0.92)',
              border: '1px solid #fecaca',
              color: '#ffffff',
              fontSize: '13px',
              padding: '6px 12px',
            }}
          >
            <AlertTriangle size={14} />
            {t(lang, 'race.falseStartWarning')}
          </div>
        )}

        {warningBanner && (
          <div
            data-testid="race-warning-banner"
            className="badge-pill"
            style={{
              background: 'rgba(180, 83, 9, 0.92)',
              border: '1px solid #fde68a',
              color: '#fffbeb',
            }}
          >
            {warningBanner}
          </div>
        )}
      </div>

      {/* BOTTOM ACTION & TELEMETRY DECK */}
      <div
        className="race-thumb-deck"
        style={{
          pointerEvents: 'auto',
          marginTop: 'auto',
          background: 'rgba(6, 13, 24, 0.88)',
          backdropFilter: 'blur(8px)',
          border: '1px solid rgba(56, 189, 248, 0.35)',
          borderRadius: '16px',
          padding: isMobileViewport ? '7px 8px' : '10px 14px',
          display: 'flex',
          flexDirection: 'column',
          gap: isMobileViewport ? '6px' : '8px',
        }}
      >
        {/* Top Row of Deck: Lactate Progressbar, HR, Cadence/Speed, Rhythm Feedback */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: '1 1 160px' }}>
            <span style={{ fontSize: '11px', fontWeight: 800, color: '#94a3b8' }}>
              {t(lang, 'race.lactate')}
            </span>
            <div
              data-testid="lactate-gauge"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={lactateVal}
              className="progress-track"
              style={{ flex: 1, minWidth: '70px' }}
            >
              <div
                className="progress-fill"
                style={{
                  width: `${Math.min(100, Math.max(0, lactateVal))}%`,
                  background:
                    player.isBonked || lactateVal >= 85
                      ? '#ef4444'
                      : lactateVal >= 60
                        ? '#f59e0b'
                        : '#22d3ee',
                }}
              />
            </div>
            <span className="tabular-nums" style={{ fontSize: '12px', fontWeight: 800 }}>
              {lactateVal}%
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span
              data-testid="heart-rate-value"
              className="tabular-nums badge-pill"
              style={{
                background: 'rgba(15, 23, 42, 0.9)',
                border: '1px solid rgba(244, 63, 94, 0.35)',
                color: '#fda4af',
              }}
            >
              <Flame size={12} />
              {hrVal} {t(lang, 'race.bpmUnit')}
            </span>

            <span className="tabular-nums" style={{ fontSize: '12px', fontWeight: 700, color: '#7dd3fc' }}>
              <Gauge size={12} style={{ verticalAlign: 'middle', marginRight: '3px' }} />
              {(player.speedMs * 3.6).toFixed(1)} {t(lang, 'race.speedUnit')}
            </span>

            <span
              data-testid="rhythm-feedback"
              className="badge-pill"
              style={{
                minWidth: '76px',
                justifyContent: 'center',
                background: 'rgba(15, 23, 42, 0.92)',
                border: '1px solid rgba(56, 189, 248, 0.35)',
                color: '#fde047',
              }}
            >
              {rhythmBanner || t(lang, 'race.pushCue')}
            </span>
          </div>
        </div>

        {/* Rhythm Zone Bar */}
        <div
          data-testid="rhythm-bar"
          data-cursor={simState.rhythmCursor.toFixed(4)}
          data-window-center={simState.rhythmWindow.center.toFixed(4)}
          data-window-half={simState.rhythmWindow.halfWidth.toFixed(4)}
          style={{
            position: 'relative',
            height: '12px',
            borderRadius: '999px',
            background: '#0f172a',
            border: '1px solid rgba(148, 163, 184, 0.3)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: `${winStartPct}%`,
              width: `${winWidthPct}%`,
              background: 'rgba(34, 197, 94, 0.55)',
              borderLeft: '2px solid #4ade80',
              borderRight: '2px solid #4ade80',
            }}
          />
          <div
            style={{
              position: 'absolute',
              top: '-1px',
              bottom: '-1px',
              left: `calc(${cursorPct}% - 3px)`,
              width: '6px',
              borderRadius: '3px',
              background: '#f8fafc',
              boxShadow: '0 0 8px #38bdf8',
            }}
          />
        </div>

        {/* Main Controls Row: Pace Mode Pills | Push & Lean | Crossover */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: isMobileViewport ? '5px' : '8px',
            flexWrap: isMobileViewport ? 'nowrap' : 'wrap',
            minWidth: 0,
          }}
        >
          {/* Pace Buttons */}
          <div
            style={{
              display: 'flex',
              flexDirection: isMobileViewport ? 'column' : 'row',
              gap: isMobileViewport ? '4px' : '5px',
              flex: '0 0 auto',
            }}
          >
            <button
              type="button"
              data-testid="pace-btn-eco"
              aria-pressed={paceMode === 'eco'}
              data-active={String(paceMode === 'eco')}
              onClick={() => onPaceChange('eco')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: isMobileViewport ? '3px' : '4px',
                padding: isMobileViewport ? '5px 7px' : '8px 12px',
                borderRadius: '10px',
                border: `1px solid ${paceMode === 'eco' ? '#38bdf8' : 'rgba(148,163,184,0.3)'}`,
                background: paceMode === 'eco' ? '#0284c7' : '#0f172a',
                color: '#f8fafc',
                fontWeight: 800,
                fontSize: isMobileViewport ? '11px' : '12px',
                whiteSpace: 'nowrap',
                cursor: 'pointer',
              }}
            >
              <Turtle size={isMobileViewport ? 11 : 13} />
              <span>{t(lang, 'race.paceEco')}</span>
            </button>

            <button
              type="button"
              data-testid="pace-btn-cruise"
              aria-pressed={paceMode === 'cruise'}
              data-active={String(paceMode === 'cruise')}
              onClick={() => onPaceChange('cruise')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: isMobileViewport ? '3px' : '4px',
                padding: isMobileViewport ? '5px 7px' : '8px 12px',
                borderRadius: '10px',
                border: `1px solid ${paceMode === 'cruise' ? '#4ade80' : 'rgba(148,163,184,0.3)'}`,
                background: paceMode === 'cruise' ? '#16a34a' : '#0f172a',
                color: '#f8fafc',
                fontWeight: 800,
                fontSize: isMobileViewport ? '11px' : '12px',
                whiteSpace: 'nowrap',
                cursor: 'pointer',
              }}
            >
              <Rabbit size={isMobileViewport ? 11 : 13} />
              <span>{t(lang, 'race.paceCruise')}</span>
            </button>

            <button
              type="button"
              data-testid="pace-btn-spurt"
              aria-pressed={paceMode === 'spurt'}
              data-active={String(paceMode === 'spurt')}
              onClick={() => onPaceChange('spurt')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: isMobileViewport ? '3px' : '4px',
                padding: isMobileViewport ? '5px 7px' : '8px 12px',
                borderRadius: '10px',
                border: `1px solid ${paceMode === 'spurt' ? '#f87171' : 'rgba(148,163,184,0.3)'}`,
                background: paceMode === 'spurt' ? '#dc2626' : '#0f172a',
                color: '#f8fafc',
                fontWeight: 800,
                fontSize: isMobileViewport ? '11px' : '12px',
                whiteSpace: 'nowrap',
                cursor: 'pointer',
              }}
            >
              <Zap size={isMobileViewport ? 11 : 13} />
              <span>{t(lang, 'race.paceSpurt')}</span>
            </button>
          </div>

          {/* Center: Lean Left + Primary Push Button + Lean Right */}
          <div style={{ display: 'flex', alignItems: 'center', gap: isMobileViewport ? '4px' : '6px', flex: '1 1 auto', minWidth: 0, justifyContent: 'center' }}>
            <button
              type="button"
              aria-label={t(lang, 'race.steerLeft')}
              onPointerDown={() => onSteerChange(-1)}
              onPointerUp={() => onSteerChange(0)}
              onPointerCancel={() => onSteerChange(0)}
              onPointerLeave={() => onSteerChange(0)}
              style={{
                flex: '0 0 auto',
                padding: isMobileViewport ? '10px 6px' : '10px 12px',
                borderRadius: '12px',
                border: '1px solid rgba(56, 189, 248, 0.35)',
                background: '#0f172a',
                color: '#bae6fd',
                cursor: 'pointer',
              }}
            >
              <ChevronLeft size={isMobileViewport ? 16 : 18} />
            </button>

            <button
              type="button"
              data-testid="btn-rhythm-push"
              onPointerDown={(e) => {
                e.preventDefault();
                onPush();
              }}
              style={{
                flex: isMobileViewport ? '1 1 auto' : '0 1 220px',
                minWidth: 0,
                padding: isMobileViewport ? '12px 8px' : '12px 24px',
                borderRadius: '999px',
                border: '2px solid #4ade80',
                background: 'linear-gradient(135deg, #16a34a, #0284c7)',
                color: '#ffffff',
                fontSize: isMobileViewport ? '13px' : '15px',
                fontWeight: 900,
                letterSpacing: '0.03em',
                whiteSpace: 'nowrap',
                cursor: 'pointer',
                boxShadow: '0 0 18px rgba(34, 197, 94, 0.45)',
              }}
            >
              {t(lang, 'race.pushCue')}
            </button>

            <button
              type="button"
              aria-label={t(lang, 'race.steerRight')}
              onPointerDown={() => onSteerChange(1)}
              onPointerUp={() => onSteerChange(0)}
              onPointerCancel={() => onSteerChange(0)}
              onPointerLeave={() => onSteerChange(0)}
              style={{
                flex: '0 0 auto',
                padding: isMobileViewport ? '10px 6px' : '10px 12px',
                borderRadius: '12px',
                border: '1px solid rgba(56, 189, 248, 0.35)',
                background: '#0f172a',
                color: '#bae6fd',
                cursor: 'pointer',
              }}
            >
              <ChevronRight size={isMobileViewport ? 16 : 18} />
            </button>
          </div>

          {/* Right: Crossover / Rotate Button */}
          <button
            type="button"
            data-testid="btn-lane-swap"
            onPointerDown={(e) => {
              e.preventDefault();
              onSwapLane();
            }}
            style={{
              flex: '0 0 auto',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: isMobileViewport ? '3px' : '5px',
              padding: isMobileViewport ? '12px 8px' : '11px 16px',
              borderRadius: isMobileViewport ? '999px' : '12px',
              border: `2px solid ${crossoverActive ? '#fbbf24' : '#22d3ee'}`,
              background: crossoverActive ? 'rgba(217, 119, 6, 0.92)' : 'rgba(8, 47, 73, 0.9)',
              color: '#ffffff',
              fontWeight: 800,
              fontSize: isMobileViewport ? '11px' : '13px',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            <ArrowLeftRight size={isMobileViewport ? 13 : 15} />
            <span>{isMobileViewport ? swapShortLabel : swapLabel}</span>
          </button>
        </div>
      </div>

      {/* PAUSE OVERLAY */}
      {isPaused && (
        <div
          data-testid="race-pause-overlay"
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 50,
            pointerEvents: 'auto',
            background: 'rgba(2, 6, 23, 0.82)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <div
            className="glass-card"
            style={{
              width: '100%',
              maxWidth: '360px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
              textAlign: 'center',
            }}
          >
            <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 800 }}>
              {t(lang, 'common.paused')}
            </h2>
            <button type="button" className="btn-primary" onClick={onTogglePause}>
              <Play size={16} />
              {t(lang, 'common.resume')}
            </button>
            <button type="button" className="btn-ghost" onClick={onToggleMute}>
              {soundMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
              {soundMuted ? t(lang, 'common.soundOff') : t(lang, 'common.soundOn')}
            </button>
            <button type="button" className="btn-ghost" onClick={onExitRace}>
              {t(lang, 'race.exitRace')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
