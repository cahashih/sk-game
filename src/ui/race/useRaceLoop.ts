import { useCallback, useEffect, useRef, useState } from 'react';
import { soundEngine } from '../../audio/SoundEngine';
import { FINISH_HOLD_MS, MAX_FRAME_SEC, PUSH_FEEDBACK_SEC } from '../../config/animation';
import { CROSSOVER_OBSTRUCTION_PENALTY_SEC } from '../../config/balance';
import { getStadiumById } from '../../config/stadiums';
import { recordGhostStep, type GhostBuffer } from '../../engine/ghostRecorder';
import { stepRaceSimulation } from '../../engine/raceSimulation';
import { t } from '../../i18n';
import { OvalRenderer } from '../../render/OvalRenderer';
import { platformService } from '../../sdk/platform';
import { useGameStore } from '../../store/gameStore';
import type { FootSide, GhostRun, PaceMode, RaceSimulationState } from '../../types/domain';
import { commitFinish } from './commitFinish';
import { createInitialSimFromStore, preloadRaceArtPlan } from './prepareRace';

export function oppositeFoot(side: FootSide): FootSide {
  return side === 'L' ? 'R' : 'L';
}

export function useRaceLoop() {
  const career = useGameStore((s) => s.career);
  const effectiveMuted = useGameStore((s) => s.effectiveMuted);
  const activeGhost = useGameStore((s) => s.activeGhost);
  const lastRaceSummary = useGameStore((s) => s.lastRaceSummary);
  const toggleMute = useGameStore((s) => s.toggleMute);
  const setCameraPref = useGameStore((s) => s.setCameraPref);

  const [initialRace] = useState(createInitialSimFromStore);

  const [simState, setSimState] = useState<RaceSimulationState>(initialRace.sim);
  const [paceMode, setPaceMode] = useState<PaceMode>('cruise');
  const [rhythmBanner, setRhythmBanner] = useState<string>('');
  const [warningBanner, setWarningBanner] = useState<string | null>(null);
  const [isPaused, setIsPaused] = useState<boolean>(() => platformService.isPaused());
  const [recordedGhost, setRecordedGhost] = useState<GhostRun | null>(null);
  const [resultsReady, setResultsReady] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.innerWidth <= 640 || window.innerHeight > window.innerWidth
      : false
  );

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderer = useState(() => new OvalRenderer())[0];
  const simRef = useRef<RaceSimulationState>(initialRace.sim);
  const ghostBufferRef = useRef<GhostBuffer>(initialRace.ghostBuffer);
  const art = initialRace.art;
  const processedEventsRef = useRef<number>(0);
  const paceRef = useRef<PaceMode>('cruise');
  const steerRef = useRef<number>(0);
  const pushPendingRef = useRef<FootSide | null>(null);
  const nextFootRef = useRef<FootSide>('L');
  const ready = useRef(false);
  const push = useCallback((side?: FootSide) => {
    if (!ready.current || raceEndedRef.current || pausedRef.current || pushPendingRef.current) return;
    soundEngine.unlock();
    pushPendingRef.current = side ?? nextFootRef.current;
  }, []);

  const swapPendingRef = useRef<boolean>(false);
  const pausedRef = useRef<boolean>(isPaused);

  const raceEndedRef = useRef(false);
  const wonRef = useRef(false);
  const langRef = useRef(career.lang);
  const storeActiveGhostRef = useRef(activeGhost);

  langRef.current = career.lang;
  pausedRef.current = isPaused;
  storeActiveGhostRef.current = activeGhost;

  // Viewport listener + race art warm-up
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => {
      setIsMobileViewport(window.innerWidth <= 640 || window.innerHeight > window.innerWidth);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // The SDK already owns visibility, blur and ad subscriptions. Observe its combined pause state.
  useEffect(() => {
    let disposed = false;
    const unsubPause = platformService.subscribePause((paused) => {
      pausedRef.current = paused;
      setIsPaused(paused);
      if (paused) {
        pushPendingRef.current = null;
        swapPendingRef.current = false;
        steerRef.current = 0;
        platformService.gameplayStop();
      } else if (ready.current && !raceEndedRef.current) platformService.gameplayStart();
    });
    void preloadRaceArtPlan(art).then(() => {
      if (disposed) return;
      ready.current = true;
      if (!pausedRef.current) platformService.gameplayStart();
    });
    return () => {
      disposed = true;
      ready.current = false;
      unsubPause();
      platformService.gameplayStop();
      platformService.removePauseReason('menu');
    };
  }, [art]);
  const togglePause = useCallback(() => {
    if (platformService.isPaused()) platformService.removePauseReason('menu');
    else platformService.addPauseReason('menu');
  }, []);
  const swapLane = useCallback(() => {
    soundEngine.unlock();
    swapPendingRef.current = true;
  }, []);
  const changePace = useCallback((mode: PaceMode) => {
    paceRef.current = mode;
    setPaceMode(mode);
  }, []);

  // Keyboard controls
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (raceEndedRef.current || e.repeat) return;
      if (e.code === 'Escape' || e.code === 'KeyP') {
        e.preventDefault();
        togglePause();
        return;
      }

      if (pausedRef.current || raceEndedRef.current) return;

      if (e.code === 'Space') {
        e.preventDefault();
        push();
      } else if (e.code === 'Digit1' || e.code === 'Numpad1') {
        changePace('eco');
      } else if (e.code === 'Digit2' || e.code === 'Numpad2') {
        changePace('cruise');
      } else if (e.code === 'Digit3' || e.code === 'Numpad3') {
        changePace('spurt');
      } else if (
        e.code === 'KeyX' ||
        e.code === 'ShiftLeft' ||
        e.code === 'ShiftRight' ||
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown'
      ) {
        e.preventDefault();
        swapLane();
      } else if (e.code === 'KeyA' || e.code === 'ArrowLeft') {
        e.preventDefault();
        push('L');
        steerRef.current = -1;
      } else if (e.code === 'KeyD' || e.code === 'ArrowRight') {
        e.preventDefault();
        push('R');
        steerRef.current = 1;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'KeyA' || e.code === 'ArrowLeft' || e.code === 'KeyD' || e.code === 'ArrowRight') {
        steerRef.current = 0;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [push, togglePause, changePace, swapLane]);

  // Main simulation + Canvas render loop
  useEffect(() => {
    if (resultsReady) return;
    let rafId = 0;
    let lastTs = performance.now();
    let feedbackSec = 0;

    const frame = (now: number) => {
      const dtSec = Math.min(MAX_FRAME_SEC, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      if (!ready.current || pausedRef.current) {
        rafId = window.requestAnimationFrame(frame);
        return;
      }
      let curr = simRef.current;
      const isTerminal = curr.phase === 'finished' || curr.phase === 'dq';

      if (!isTerminal) {
        const side = pushPendingRef.current;
        const input = {
          pushTriggered: side !== null,
          swapLaneRequested: swapPendingRef.current,
          paceMode: paceRef.current,
          steerLateral: steerRef.current,
        };
        pushPendingRef.current = null;
        swapPendingRef.current = false;

        curr = stepRaceSimulation(curr, dtSec, input);
        simRef.current = curr;
        // A repeated thumb tap still works one-handed, but the cue stays on the opposite foot.
        if (side && (curr.phase === 'running' || curr.phase === 'photofinish')) {
          nextFootRef.current = oppositeFoot(side);
        } else if (curr.phase === 'marks') nextFootRef.current = 'L';

        if (feedbackSec > 0) {
          feedbackSec -= dtSec;
          if (feedbackSec <= 0) setRhythmBanner('');
        }
        // Incremental audio & HUD event processing
        if (curr.events.length > processedEventsRef.current) {
          const newEvents = curr.events.slice(processedEventsRef.current);
          processedEventsRef.current = curr.events.length;
          soundEngine.handleRaceEvents(newEvents);

          const curLang = langRef.current;
          for (const evt of newEvents) {
            if (evt.skaterId && evt.skaterId !== 'player') continue;
            if (evt.type.startsWith('push_')) feedbackSec = PUSH_FEEDBACK_SEC;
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

        if ((curr.phase === 'finished' || curr.phase === 'dq') && !raceEndedRef.current) {
          raceEndedRef.current = true;
          platformService.gameplayStop();

          const result = commitFinish(curr, ghostBufferRef.current);
          wonRef.current = result.wonMatchup;
          setRecordedGhost(result.recordedGhost);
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

          renderer.render(ctx, cssW, cssH, curr, stadium, dtSec, {
            nextFoot: nextFootRef.current,
            ghostRun: storeActiveGhostRef.current,
            suitColorHex: art.suitColorHex,
            playerSkin: art.playerSkin,
            rivalSkins: art.rivalSkins,
            panorama: art.panorama,
            weather: art.weather,
            won: wonRef.current,
          });
          ctx.restore();
        }
      }

      if (curr.phase !== 'dq') rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [art, renderer, resultsReady]);

  const isRaceEnded = simState.phase === 'finished' || simState.phase === 'dq';

  useEffect(() => {
    if (!isRaceEnded) return;
    const holdMs = simState.phase === 'dq' ? 0 : FINISH_HOLD_MS;
    const id = window.setTimeout(() => setResultsReady(true), holdMs);
    return () => window.clearTimeout(id);
  }, [isRaceEnded, simState.phase]);

  return {
    career,
    effectiveMuted,
    activeGhost,
    lastRaceSummary,

    canvasRef,
    simState,
    paceMode,
    rhythmBanner,
    warningBanner,
    isPaused,
    isRaceEnded,
    art,
    nextFoot: nextFootRef.current,
    isMobileViewport,
    controls: {
      onPush: push,
      onSwapLane: swapLane,
      onPaceChange: (mode: PaceMode) => {
        soundEngine.unlock();
        soundEngine.playUiClick();
        changePace(mode);
      },
      onSteerChange: (dir: number) => {
        steerRef.current = dir;
      },
      onTogglePause: () => {
        soundEngine.unlock();
        togglePause();
      },
      onToggleMute: () => {
        soundEngine.unlock();
        toggleMute();
      },
      onToggleCamera: () => {
        soundEngine.unlock();
        soundEngine.playUiClick();
        const nextPref = career.cameraPref === 'chase_cam' ? 'tv_oval' : 'chase_cam';
        setCameraPref(nextPref);
        simRef.current = { ...simRef.current, cameraPref: nextPref };
        setSimState(simRef.current);
      },
    },
    resultsReady,
    recordedGhost,
  };
}
