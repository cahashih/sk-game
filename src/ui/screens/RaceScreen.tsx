import { useCallback, useEffect, useRef, useState } from 'react';
import { soundEngine } from '../../audio/SoundEngine';
import { CROSSOVER_OBSTRUCTION_PENALTY_SEC } from '../../config/balance';
import { getStadiumById, STADIUMS_CONFIG } from '../../config/stadiums';
import {
  createGhostBuffer,
  finalizeGhostRun,
  recordGhostStep,
  type GhostBuffer,
} from '../../engine/ghostRecorder';
import { createRaceSimulation, stepRaceSimulation } from '../../engine/raceSimulation';
import { t } from '../../i18n';
import { buildPlayerSkaterProfile } from '../../meta/careerLogic';
import { OvalRenderer } from '../../render/OvalRenderer';
import { leaderboardService } from '../../sdk/leaderboard';
import { platformService } from '../../sdk/platform';
import { useGameStore } from '../../store/gameStore';
import type {
  GhostRun,
  PaceMode,
  RaceInitParams,
  RaceSimulationState,
  SkaterProfile,
} from '../../types/domain';
import { RaceHud } from '../RaceHud';
import { ResultsScreen } from './ResultsScreen';

export interface RaceScreenProps {
  onExitToHub: () => void;
  onRaceEndedChange?: (ended: boolean) => void;
}

function buildOpponentProfile(stadiumId: string): SkaterProfile {
  const career = useGameStore.getState().career;
  const statsVals = Object.values(career.stats);
  const avgStat = statsVals.reduce((a, b) => a + b, 0) / Math.max(1, statsVals.length);
  const stadiumTier = Math.max(1, STADIUMS_CONFIG.findIndex((s) => s.id === stadiumId) + 1);
  const rivalLevel = Math.max(1, Math.min(25, Math.round(avgStat * 0.92 + stadiumTier * 0.45)));
  const stadium = getStadiumById(stadiumId);

  const rivalGear = rivalLevel <= 2 ? 0 : 0.015;
  return {
    id: 'opponent',
    name: 'Rival',
    category: career.category,
    stats: {
      explosiveStart: rivalLevel,
      pushPower: rivalLevel,
      curveTech: rivalLevel,
      lactateThreshold: rivalLevel,
      aerodynamics: rivalLevel,
      composure: rivalLevel,
    },
    form: 2,
    fatigue: 10,
    bladeSharpnessPct: 96,
    bladeBend: stadium.iceHardness,
    gearMultipliers: {
      glideBonus: rivalGear,
      curveGripBonus: rivalGear,
      aeroBonus: rivalGear,
      pushBonus: rivalGear,
    },
  };
}

function createInitialSimFromStore(seedOffset = 0): {
  params: RaceInitParams;
  sim: RaceSimulationState;
  ghostBuffer: GhostBuffer;
} {
  const store = useGameStore.getState();
  const career = store.career;
  const stadium = getStadiumById(career.selectedStadiumId);
  const playerProfile = buildPlayerSkaterProfile(career, stadium);
  const opponentProfile = buildOpponentProfile(stadium.id);

  const params: RaceInitParams = {
    distanceId: career.selectedDistanceId,
    stadium,
    trackLengthOverrideM: career.selectedTrackLengthM,
    playerProfile,
    opponentProfile,
    ghostRun: store.activeGhost,
    category: career.category,
    cameraPref: career.cameraPref,
    coachId: career.activeCoachId,
    assistantCoachId: career.secondCoachSlotUnlocked ? career.assistantCoachId : null,
    seed: (Date.now() + seedOffset) >>> 0,
  };

  return {
    params,
    sim: createRaceSimulation(params),
    ghostBuffer: createGhostBuffer({
      playerName: career.playerName,
      stadiumId: stadium.id,
      distanceId: career.selectedDistanceId,
      lapLengthM: career.selectedTrackLengthM,
    }),
  };
}

export function RaceScreen({ onExitToHub, onRaceEndedChange }: RaceScreenProps) {
  const career = useGameStore((s) => s.career);
  const effectiveMuted = useGameStore((s) => s.effectiveMuted);
  const activeGhost = useGameStore((s) => s.activeGhost);
  const lastRaceSummary = useGameStore((s) => s.lastRaceSummary);
  const toggleMute = useGameStore((s) => s.toggleMute);
  const setCameraPref = useGameStore((s) => s.setCameraPref);

  const initialRef = useRef<{
    sim: RaceSimulationState;
    ghostBuffer: GhostBuffer;
  } | null>(null);
  if (!initialRef.current) {
    const created = createInitialSimFromStore();
    initialRef.current = { sim: created.sim, ghostBuffer: created.ghostBuffer };
  }

  const [simState, setSimState] = useState<RaceSimulationState>(initialRef.current.sim);
  const [paceMode, setPaceMode] = useState<PaceMode>('cruise');
  const [rhythmBanner, setRhythmBanner] = useState<string>('');
  const [warningBanner, setWarningBanner] = useState<string | null>(null);
  const [isPaused, setIsPaused] = useState<boolean>(() => platformService.isPaused());
  const [recordedGhost, setRecordedGhost] = useState<GhostRun | null>(null);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.innerWidth <= 640 || window.innerHeight > window.innerWidth
      : false
  );

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<OvalRenderer>(new OvalRenderer());
  const simRef = useRef<RaceSimulationState>(initialRef.current.sim);
  const ghostBufferRef = useRef<GhostBuffer>(initialRef.current.ghostBuffer);
  const processedEventsRef = useRef<number>(0);
  const paceRef = useRef<PaceMode>('cruise');
  const steerRef = useRef<number>(0);
  const pushPendingRef = useRef<boolean>(false);
  const swapPendingRef = useRef<boolean>(false);
  const pausedRef = useRef<boolean>(isPaused);
  const resultRecordedRef = useRef<boolean>(false);
  const langRef = useRef(career.lang);

  langRef.current = career.lang;
  pausedRef.current = isPaused;

  const resetRace = useCallback((seedOffset = 1) => {
    const created = createInitialSimFromStore(seedOffset);
    simRef.current = created.sim;
    ghostBufferRef.current = created.ghostBuffer;
    processedEventsRef.current = 0;
    pushPendingRef.current = false;
    swapPendingRef.current = false;
    steerRef.current = 0;
    resultRecordedRef.current = false;
    paceRef.current = 'cruise';
    rendererRef.current.reset();
    setPaceMode('cruise');
    setRhythmBanner('');
    setWarningBanner(null);
    setRecordedGhost(null);
    setSimState(created.sim);
    platformService.removePauseReason('menu');
    platformService.gameplayStart();
  }, []);

  // Viewport listener
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => {
      setIsMobileViewport(window.innerWidth <= 640 || window.innerHeight > window.innerWidth);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Platform pause & gameplay lifecycle
  useEffect(() => {
    platformService.gameplayStart();
    const unsubPause = platformService.subscribePause((paused) => {
      pausedRef.current = paused;
      setIsPaused(paused);
    });
    return () => {
      unsubPause();
      platformService.removePauseReason('menu');
      platformService.gameplayStop();
    };
  }, []);

  // Keyboard controls
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || e.code === 'KeyP') {
        e.preventDefault();
        if (platformService.isPaused()) {
          platformService.removePauseReason('menu');
        } else {
          platformService.addPauseReason('menu');
        }
        return;
      }

      if (pausedRef.current) return;

      if (e.code === 'Space') {
        e.preventDefault();
        if (e.repeat) return;
        soundEngine.unlock();
        pushPendingRef.current = true;
      } else if (e.code === 'Digit1' || e.code === 'Numpad1') {
        paceRef.current = 'eco';
        setPaceMode('eco');
      } else if (e.code === 'Digit2' || e.code === 'Numpad2') {
        paceRef.current = 'cruise';
        setPaceMode('cruise');
      } else if (e.code === 'Digit3' || e.code === 'Numpad3') {
        paceRef.current = 'spurt';
        setPaceMode('spurt');
      } else if (
        e.code === 'KeyX' ||
        e.code === 'ShiftLeft' ||
        e.code === 'ShiftRight' ||
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown'
      ) {
        e.preventDefault();
        if (!e.repeat) {
          soundEngine.unlock();
          swapPendingRef.current = true;
        }
      } else if (e.code === 'KeyA' || e.code === 'ArrowLeft') {
        e.preventDefault();
        steerRef.current = -1;
      } else if (e.code === 'KeyD' || e.code === 'ArrowRight') {
        e.preventDefault();
        steerRef.current = 1;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (
        e.code === 'KeyA' ||
        e.code === 'ArrowLeft' ||
        e.code === 'KeyD' ||
        e.code === 'ArrowRight'
      ) {
        steerRef.current = 0;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  // Main simulation + Canvas render loop
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const frame = (now: number) => {
      const dtSec = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      let curr = simRef.current;
      const isTerminal = curr.phase === 'finished' || curr.phase === 'dq';

      if (!pausedRef.current && !isTerminal) {
        const input = {
          pushTriggered: pushPendingRef.current,
          swapLaneRequested: swapPendingRef.current,
          paceMode: paceRef.current,
          steerLateral: steerRef.current,
        };
        pushPendingRef.current = false;
        swapPendingRef.current = false;

        curr = stepRaceSimulation(curr, dtSec, input);
        simRef.current = curr;

        // Incremental audio & HUD event processing
        if (curr.events.length > processedEventsRef.current) {
          const newEvents = curr.events.slice(processedEventsRef.current);
          processedEventsRef.current = curr.events.length;
          soundEngine.handleRaceEvents(newEvents);

          const curLang = langRef.current;
          for (const evt of newEvents) {
            if (evt.type === 'push_perfect') {
              setRhythmBanner(t(curLang, 'race.rhythmPerfect'));
            } else if (evt.type === 'push_good') {
              setRhythmBanner(t(curLang, 'race.rhythmGood'));
            } else if (evt.type === 'push_miss') {
              setRhythmBanner(t(curLang, 'race.rhythmMiss'));
            } else if (evt.type === 'block_hit') {
              setWarningBanner(t(curLang, 'race.blockHit'));
            } else if (evt.type === 'crossover_violation') {
              if (evt.skaterId === 'player' && evt.detail === 'obstruction') {
                setWarningBanner(
                  t(curLang, 'race.obstructionPenaltyWarning', {
                    sec: CROSSOVER_OBSTRUCTION_PENALTY_SEC.toFixed(2),
                  })
                );
              }
            } else if (evt.type === 'bonk') {
              setWarningBanner(t(curLang, 'race.bonkWarning'));
            } else if (evt.type === 'bell_lap') {
              setWarningBanner(t(curLang, 'race.bellLap'));
            }
          }
        }

        ghostBufferRef.current = recordGhostStep(ghostBufferRef.current, curr);
        setSimState(curr);

        if ((curr.phase === 'finished' || curr.phase === 'dq') && !resultRecordedRef.current) {
          resultRecordedRef.current = true;
          platformService.gameplayStop();

          const store = useGameStore.getState();
          const st = getStadiumById(curr.stadiumId);
          const p = curr.skaters.find((s) => s.isPlayer) ?? curr.skaters[0];
          const isDq = curr.phase === 'dq';

          let wonMatchup = false;
          let officialFinishTimeSec = p.finishTimeSec;
          if (!isDq) {
            if (curr.distanceId === 'mass_start') {
              const nonGhosts = curr.skaters.filter((s) => !s.isGhost);
              const bestPts = Math.max(...nonGhosts.map((s) => s.sprintPoints));
              wonMatchup = p.sprintPoints >= bestPts;
            } else if (curr.distanceId === 'team_pursuit') {
              const playerTeamTime = Math.max(
                ...curr.skaters
                  .filter((s) => s.teamId === 'player' && !s.isGhost)
                  .map((s) => s.finishTimeSec ?? Number.POSITIVE_INFINITY)
              );
              const oppTeamTime = Math.max(
                ...curr.skaters
                  .filter((s) => s.teamId === 'opponent' && !s.isGhost)
                  .map((s) => s.finishTimeSec ?? Number.POSITIVE_INFINITY)
              );
              wonMatchup = playerTeamTime <= oppTeamTime;
              if (Number.isFinite(playerTeamTime) && playerTeamTime > 0) {
                officialFinishTimeSec = playerTeamTime;
              }
            } else {
              const rival = curr.skaters.find((s) => !s.isPlayer && !s.isGhost);
              wonMatchup =
                (p.finishTimeSec ?? Number.POSITIVE_INFINITY) <=
                (rival?.finishTimeSec ?? Number.POSITIVE_INFINITY);
            }
          }

          if (!isDq && officialFinishTimeSec != null && officialFinishTimeSec > 0) {
            const ghost = finalizeGhostRun(
              ghostBufferRef.current,
              officialFinishTimeSec,
              p.splitsSec,
              p.distanceM
            );
            setRecordedGhost(ghost);
            const res = store.recordRaceResult({
              distanceId: curr.distanceId,
              stadiumId: st.id,
              lapLengthM: curr.geometry.lapLengthM,
              finishTimeSec: officialFinishTimeSec,
              disqualified: false,
              wonMatchup,
              raceDistanceM: p.distanceM,
              ghostRun: ghost,
            });
            void leaderboardService.submitScore({
              stadiumId: st.id,
              distanceId: curr.distanceId,
              lapLengthM: curr.geometry.lapLengthM,
              timeSec: officialFinishTimeSec,
              playerName: store.career.playerName,
              evskRank: res.extra?.evsk.achievedRank ?? 'none',
              category: curr.category,
            });
            if (
              res.extra?.evsk.isPersonalBest ||
              (res.extra?.newlyEarnedBadges.length ?? 0) > 0
            ) {
              soundEngine.playPersonalBest();
            }
          } else {
            store.recordRaceResult({
              distanceId: curr.distanceId,
              stadiumId: st.id,
              lapLengthM: curr.geometry.lapLengthM,
              finishTimeSec: null,
              disqualified: true,
              wonMatchup: false,
              raceDistanceM: p.distanceM,
            });
          }
        }
      }

      // Render Canvas
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const cssW = Math.max(320, canvas.clientWidth || window.innerWidth);
        const cssH = Math.max(240, canvas.clientHeight || window.innerHeight);
        const targetW = Math.round(cssW * dpr);
        const targetH = Math.round(cssH * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);
          const stadium = getStadiumById(curr.stadiumId);
          rendererRef.current.render(ctx, cssW, cssH, curr, stadium, dtSec, {
            ghostRun: storeActiveGhostRef.current,
            arenaTitle: t(langRef.current, stadium.nameKey),
          });
          ctx.restore();
        }
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  const storeActiveGhostRef = useRef(activeGhost);
  storeActiveGhostRef.current = activeGhost;

  const isRaceEnded = simState.phase === 'finished' || simState.phase === 'dq';

  useEffect(() => {
    onRaceEndedChange?.(isRaceEnded);
  }, [isRaceEnded, onRaceEndedChange]);

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        backgroundColor: '#060d18',
      }}
    >
      <canvas
        ref={canvasRef}
        data-testid="race-canvas"
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={() => {
          if (pausedRef.current || isRaceEnded) return;
          soundEngine.unlock();
          pushPendingRef.current = true;
        }}
        style={{
          width: '100%',
          height: '100%',
          display: 'block',
          touchAction: 'none',
          userSelect: 'none',
          WebkitUserSelect: 'none',
        }}
      />

      {!isRaceEnded && (
        <RaceHud
          simState={simState}
          lang={career.lang}
          paceMode={paceMode}
          activeGhost={activeGhost}
          rhythmBanner={rhythmBanner}
          warningBanner={warningBanner}
          isPaused={isPaused}
          soundMuted={career.soundMuted}
          effectiveMuted={effectiveMuted}
          cameraPref={career.cameraPref}
          isMobileViewport={isMobileViewport}
          onPush={() => {
            soundEngine.unlock();
            pushPendingRef.current = true;
          }}
          onSwapLane={() => {
            soundEngine.unlock();
            swapPendingRef.current = true;
          }}
          onPaceChange={(mode) => {
            soundEngine.unlock();
            soundEngine.playUiClick();
            paceRef.current = mode;
            setPaceMode(mode);
          }}
          onSteerChange={(dir) => {
            steerRef.current = dir;
          }}
          onTogglePause={() => {
            soundEngine.unlock();
            if (platformService.isPaused()) {
              platformService.removePauseReason('menu');
            } else {
              platformService.addPauseReason('menu');
            }
          }}
          onToggleMute={() => {
            soundEngine.unlock();
            toggleMute();
          }}
          onToggleCamera={() => {
            soundEngine.unlock();
            soundEngine.playUiClick();
            const nextPref = career.cameraPref === 'chase_cam' ? 'tv_oval' : 'chase_cam';
            setCameraPref(nextPref);
            simRef.current = { ...simRef.current, cameraPref: nextPref };
            setSimState(simRef.current);
          }}
          onExitRace={() => {
            platformService.removePauseReason('menu');
            onExitToHub();
          }}
        />
      )}

      {isRaceEnded && (
        <ResultsScreen
          simState={simState}
          summary={lastRaceSummary}
          recordedGhost={recordedGhost}
          onRetryRewarded={() => resetRace(Date.now() % 10000)}
          onRaceAgain={() => resetRace(Date.now() % 10000)}
          onBackToHub={onExitToHub}
        />
      )}
    </div>
  );
}
