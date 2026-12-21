import { STEADY } from '../../config/endurance';
import { useCallback, useEffect, useRef, useState } from 'react';
import { soundEngine } from '../../audio/SoundEngine';
import {
  FINISH_HOLD_MS,
  HUD_HINT,
  MAX_RACE_FRAME_SEC,
  PUSH_FEEDBACK_SEC,
} from '../../config/animation';
import { CROSSOVER_OBSTRUCTION_PENALTY_SEC } from '../../config/balance';
import { getStadiumById } from '../../config/stadiums';
import { POWER } from '../../config/raceControl';
import { cruisePreset, normalizePower, powerMode } from '../../engine/powerControl';
import { recordGhostStep, type GhostBuffer } from '../../engine/ghostRecorder';
import { stepRaceSimulation } from '../../engine/raceSimulation';
import { t } from '../../i18n';
import { FinishReplay } from '../../render/finishReplay';
import { RaceModels } from '../../render/raceModels';
import { RaceWorld } from '../../render/raceWorld';
import { OvalRenderer } from '../../render/OvalRenderer';
import { platformService } from '../../sdk/platform';
import {
  OnlineRaceClient,
  type RemoteKnockdownMessage,
  type RoomStartMessage,
} from '../../sdk/onlineRaceClient';
import {
  applyRemotePeerUpdates,
  buildRemoteHumanSlots,
  type RemotePeerFinish,
  type RemotePeerSnapshot,
} from '../../engine/remoteSync';
import { useGameStore } from '../../store/gameStore';
import type { FootSide, GhostRun, LaneId, PaceMode, RaceSimulationState } from '../../types/domain';
import { nextCamera } from './cameraOptions';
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
  const activeRaceSession = useGameStore((s) => s.activeRaceSession);
  const cloudSyncStatus = useGameStore((s) => s.cloudSyncStatus);
  const cloudUserId = useGameStore((s) => s.cloudUserId);
  const onlineMatchmakingEnabled = useGameStore((s) => s.onlineMatchmakingEnabled);
  const toggleMute = useGameStore((s) => s.toggleMute);
  const setCameraPref = useGameStore((s) => s.setCameraPref);

  const [initialRace] = useState(createInitialSimFromStore);
  const shouldMatchmake =
    onlineMatchmakingEnabled &&
    activeRaceSession?.kind !== 'event_official' &&
    activeRaceSession?.kind !== 'event_warmup' &&
    !activeGhost &&
    cloudSyncStatus !== 'offline' &&
    typeof window !== 'undefined' &&
    (typeof WebSocket !== 'undefined' || typeof EventSource !== 'undefined') &&
    import.meta.env.MODE !== 'test';

  const [matchmakingState, setMatchmakingState] = useState<'searching' | 'matched' | 'ready'>(() =>
    shouldMatchmake ? 'searching' : 'ready'
  );
  const [matchmakingCountdownSec, setMatchmakingCountdownSec] = useState<number>(12.0);
  const [onlineTransport, setOnlineTransport] = useState<'ws' | 'sse' | null>(null);
  const [matchedPeerName, setMatchedPeerName] = useState<string | null>(null);
  const [matchedLane, setMatchedLane] = useState<LaneId | null>(null);
  const [searchingCount, setSearchingCount] = useState<number>(1);
  const [wasLiveOnlineRace, setWasLiveOnlineRace] = useState<boolean>(false);
  const wasLiveOnlineRaceRef = useRef<boolean>(false);
  const myRoomPlayerIdRef = useRef<string | null>(null);
  const onlineClientRef = useRef<OnlineRaceClient | null>(null);
  const remoteStatesRef = useRef<Map<string, RemotePeerSnapshot>>(new Map());
  const remoteFinishesRef = useRef<Map<string, RemotePeerFinish>>(new Map());
  const pendingKnockdownRef = useRef<RemoteKnockdownMessage | null>(null);
  const disconnectedPeersRef = useRef<Set<string>>(new Set());
  const matchedTimerRef = useRef<number | null>(null);
  const closeOnlineTimerRef = useRef<number | null>(null);
  const modelsReadyRef = useRef<Promise<void> | null>(null);
  const preparedWorldKeyRef = useRef<string | null>(null);
  const matchmakingRef = useRef<'searching' | 'matched' | 'ready'>(
    shouldMatchmake ? 'searching' : 'ready'
  );
  matchmakingRef.current = matchmakingState;

  const [simState, setSimState] = useState<RaceSimulationState>(initialRace.sim);
  const [powerPct, setPowerPct] = useState<number>(STEADY[initialRace.sim.distanceId] ?? POWER.cruise);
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
  const worldCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [replay] = useState(() => new FinishReplay());
  const [models] = useState(() => new RaceModels());
  const [world] = useState(() => new RaceWorld());
  const renderer = useState(() => new OvalRenderer(models, world))[0];
  const simRef = useRef<RaceSimulationState>(initialRace.sim);
  const ghostBufferRef = useRef<GhostBuffer>(initialRace.ghostBuffer);
  const [art, setArt] = useState(initialRace.art);
  const processedEventsRef = useRef<number>(0);
  const powerRef = useRef<number>(powerPct);
  const steerRef = useRef<number>(0);
  const pushPendingRef = useRef<FootSide | null>(null);
  const nextFootRef = useRef<FootSide>('L');
  const ready = useRef(false);
  const push = useCallback((side?: FootSide) => {
    if (!ready.current || raceEndedRef.current || pausedRef.current || pushPendingRef.current)
      return;
    soundEngine.unlock();
    pushPendingRef.current = side ?? nextFootRef.current;
  }, []);

  const swapPendingRef = useRef<boolean>(false);
  const boostHeldRef = useRef<boolean>(false);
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

  // Countdown timer while searching for a live opponent (12.0s -> 0s)
  useEffect(() => {
    if (matchmakingState !== 'searching') return;
    const startedMs = performance.now();
    setMatchmakingCountdownSec(12.0);
    const id = window.setInterval(() => {
      const remaining = Math.max(0, 12.0 - (performance.now() - startedMs) / 1000);
      setMatchmakingCountdownSec(remaining);
    }, 100);
    return () => window.clearInterval(id);
  }, [matchmakingState]);

  // Optional live online matchmaking for regular races (12s server fallback to bots)
  useEffect(() => {
    if (!shouldMatchmake) return;
    let disposed = false;
    const client = new OnlineRaceClient({
      onSearching: (queuedCount) => {
        if (disposed) return;
        if (typeof queuedCount === 'number' && queuedCount > 0) {
          setSearchingCount(queuedCount);
        }
      },
      onTransportReady: (mode) => {
        if (disposed) return;
        setOnlineTransport(mode);
      },
      onRoomStart: (msg: RoomStartMessage) => {
        if (disposed) return;
        myRoomPlayerIdRef.current = msg.you.playerId;
        setMatchedPeerName(msg.peers[0]?.name ?? null);
        setMatchedLane(msg.you.lane);
        setWasLiveOnlineRace(true);
        wasLiveOnlineRaceRef.current = true;
        remoteStatesRef.current.clear();
        remoteFinishesRef.current.clear();
        disconnectedPeersRef.current.clear();
        pendingKnockdownRef.current = null;
        const remoteSlots = buildRemoteHumanSlots(msg, msg.you.packSlot);
        const rebuilt = createInitialSimFromStore(0, {
          stadium: getStadiumById(msg.stadiumId),
          distanceId: msg.distanceId,
          trackLengthOverrideM: msg.lapLengthM,
          seed: msg.seed,
          playerStartLane: msg.you.lane,
          playerPackSlot: msg.you.packSlot,
          playerStartStraight: msg.you.startStraight,
          remoteHumanSlots: remoteSlots,
          omitBotOpponent: msg.distanceId !== 'mass_start' && msg.distanceId !== 'team_pursuit',
        });
        simRef.current = rebuilt.sim;
        ghostBufferRef.current = rebuilt.ghostBuffer;
        setArt(rebuilt.art);
        setSimState(rebuilt.sim);
        setMatchmakingState('matched');
        if (matchedTimerRef.current !== null) {
          window.clearTimeout(matchedTimerRef.current);
        }
        const leadMs = Math.max(300, Math.min(2000, msg.startInMs ?? 1000));
        matchedTimerRef.current = window.setTimeout(() => {
          matchedTimerRef.current = null;
          if (!disposed) {
            setMatchmakingState('ready');
            if (ready.current && !pausedRef.current && !raceEndedRef.current) {
              platformService.gameplayStart();
            }
          }
        }, leadMs);
      },
      onFallbackBots: () => {
        if (disposed) return;
        setMatchmakingState('ready');
      },
      onRaceState: (msg) => {
        remoteStatesRef.current.set(msg.fromPlayerId, {
          state: msg,
          receivedAtMs: performance.now(),
        });
      },
      onKnockdown: (msg) => {
        pendingKnockdownRef.current = msg;
      },
      onPeerFinish: (msg) => {
        remoteFinishesRef.current.set(msg.fromPlayerId, {
          finishTimeSec: msg.finishTimeSec,
          disqualified: msg.disqualified,
          sprintPoints: msg.sprintPoints,
        });
      },
      onPeerDisconnected: (playerId) => {
        disconnectedPeersRef.current.add(playerId);
      },
    });
    onlineClientRef.current = client;
    client.connectAndJoin({
      playerId: cloudUserId,
      name: career.playerName,
      faceId: career.faces?.[career.category],
      suitColorHex: art.suitColorHex,
      rank: career.currentRank,
      stadiumId: initialRace.sim.stadiumId,
      distanceId: initialRace.sim.distanceId,
      lapLengthM: Math.round(initialRace.sim.geometry.lapLengthM),
      category: initialRace.sim.category,
    });
    return () => {
      disposed = true;
      if (matchedTimerRef.current !== null) {
        window.clearTimeout(matchedTimerRef.current);
        matchedTimerRef.current = null;
      }
      if (closeOnlineTimerRef.current !== null) {
        window.clearTimeout(closeOnlineTimerRef.current);
        closeOnlineTimerRef.current = null;
      }
      client.cancel();
      onlineClientRef.current = null;
    };
  }, [shouldMatchmake]); // eslint-disable-line react-hooks/exhaustive-deps

  const skipMatchmaking = useCallback(() => {
    if (matchedTimerRef.current !== null) {
      window.clearTimeout(matchedTimerRef.current);
      matchedTimerRef.current = null;
    }
    onlineClientRef.current?.cancel();
    onlineClientRef.current = null;
    setMatchmakingState('ready');
  }, []);

  // The SDK already owns visibility, blur and ad subscriptions. Observe its combined pause state.
  useEffect(() => {
    const unsubPause = platformService.subscribePause((paused) => {
      pausedRef.current = paused;
      setIsPaused(paused);
      if (paused) {
        soundEngine.stopSkating();
        pushPendingRef.current = null;
        swapPendingRef.current = false;
        boostHeldRef.current = false;
        steerRef.current = 0;
        platformService.gameplayStop();
      } else if (ready.current && !raceEndedRef.current && matchmakingRef.current === 'ready') {
        platformService.gameplayStart();
      }
    });
    modelsReadyRef.current = models.prepare(true);
    void preloadRaceArtPlan(initialRace.art);
    return () => {
      if (closeOnlineTimerRef.current !== null) {
        window.clearTimeout(closeOnlineTimerRef.current);
        closeOnlineTimerRef.current = null;
      }
      models.dispose();
      world.dispose();
      preparedWorldKeyRef.current = null;
      soundEngine.stopSkating();
      ready.current = false;
      unsubPause();
      platformService.gameplayStop();
      platformService.removePauseReason('menu');
    };
  }, [initialRace.art, models, world]);

  // Build WebGL world once matchmaking settles so matched cross-stadium rooms load the exact venue.
  useEffect(() => {
    if (matchmakingState === 'searching') return;
    const key = `${art.stadiumId}|${Math.round(simRef.current.geometry.lapLengthM)}`;
    if (preparedWorldKeyRef.current === key && ready.current) {
      if (!pausedRef.current && !raceEndedRef.current && matchmakingState === 'ready') {
        platformService.gameplayStart();
      }
      return;
    }
    let disposed = false;
    ready.current = false;
    if (preparedWorldKeyRef.current !== null) {
      world.dispose();
    }
    void Promise.all([
      preloadRaceArtPlan(art),
      modelsReadyRef.current ?? Promise.resolve(),
    ]).then(async () => {
      if (disposed) return;
      await world.prepare(
        simRef.current,
        getStadiumById(art.stadiumId),
        art.panorama,
        worldCanvasRef.current
      );
      if (disposed) return;
      world.setSkaterMesh(models.getMeshData());
      preparedWorldKeyRef.current = key;
      ready.current = true;
      if (!pausedRef.current && !raceEndedRef.current && matchmakingRef.current === 'ready') {
        platformService.gameplayStart();
      }
    });
    return () => {
      disposed = true;
    };
  }, [art, matchmakingState, models, world]);
  const togglePause = useCallback(() => {
    if (platformService.isPaused()) platformService.removePauseReason('menu');
    else platformService.addPauseReason('menu');
  }, []);
  const swapLane = useCallback(() => {
    if (!ready.current || raceEndedRef.current || pausedRef.current) return;
    soundEngine.unlock();
    swapPendingRef.current = true;
  }, []);
  const setBoostHeld = useCallback((active: boolean) => {
    if (!active) {
      boostHeldRef.current = false;
      return;
    }
    if (!ready.current || raceEndedRef.current || pausedRef.current) return;
    soundEngine.unlock();
    boostHeldRef.current = true;
  }, []);
  const changePower = useCallback((pct: number) => {
    if (pausedRef.current || raceEndedRef.current) return;
    soundEngine.unlock();
    powerRef.current = normalizePower(pct);
    setPowerPct(powerRef.current);
  }, []);
  const changePace = useCallback((mode: PaceMode) => {
    const current = simRef.current;
    const steady = current.skaters.find(sk => sk.isPlayer)?.steadyPower ?? STEADY[current.distanceId];
    changePower(mode === 'cruise' ? cruisePreset(steady) : POWER[mode]);
  }, [changePower]);

  // Keyboard controls
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (raceEndedRef.current) return;
      if (
        !pausedRef.current &&
        (e.code === 'ArrowUp' || e.code === 'ArrowDown' || e.code === 'KeyW' || e.code === 'KeyS')
      ) {
        e.preventDefault();
        const up = e.code === 'ArrowUp' || e.code === 'KeyW';
        changePower(powerRef.current + (up ? POWER.step : -POWER.step));
        return;
      }
      if (e.repeat) return;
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
      } else if (e.code === 'KeyX') {
        e.preventDefault();
        swapLane();
      } else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyB') {
        e.preventDefault();
        setBoostHeld(true);
      } else if (
        e.target instanceof HTMLInputElement &&
        e.target.type === 'range' &&
        (e.code === 'ArrowLeft' || e.code === 'ArrowRight')
      ) {
        return;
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
      if (
        e.code === 'KeyA' ||
        e.code === 'ArrowLeft' ||
        e.code === 'KeyD' ||
        e.code === 'ArrowRight'
      ) {
        steerRef.current = 0;
      } else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyB') {
        setBoostHeld(false);
      }
    };
    const onBlur = () => {
      steerRef.current = 0;
      boostHeldRef.current = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [push, togglePause, changePace, changePower, swapLane, setBoostHeld]);

  // Main simulation + Canvas render loop
  useEffect(() => {
    if (resultsReady) return;
    let rafId = 0;
    let lastTs = performance.now();
    let feedbackSec = 0;
    let warningSec = 0;
    const warn = (message: string) => {
      warningSec = HUD_HINT.warningSec;
      setWarningBanner(message);
    };

    let lastHudSyncMs = 0;
    let lastHudSim = simRef.current;

    const needsImmediateHudSync = (prev: RaceSimulationState, next: RaceSimulationState): boolean => {
      if (
        prev.phase !== next.phase ||
        prev.events.length !== next.events.length ||
        prev.mustSwapThisStraight !== next.mustSwapThisStraight ||
        prev.crossoverCompletedForLap !== next.crossoverCompletedForLap ||
        prev.control?.turn !== next.control?.turn ||
        prev.control?.starting !== next.control?.starting ||
        prev.control?.taps !== next.control?.taps ||
        prev.control?.boosting !== next.control?.boosting
      ) {
        return true;
      }
      const p0 = prev.skaters.find((s) => s.isPlayer) ?? prev.skaters[0];
      const p1 = next.skaters.find((s) => s.isPlayer) ?? next.skaters[0];
      return (
        p0.lane !== p1.lane ||
        p0.currentLap !== p1.currentLap ||
        p0.isBonked !== p1.isBonked ||
        p0.turnLine !== p1.turnLine ||
        p0.inDraft !== p1.inDraft
      );
    };

    const frame = (now: number) => {
      const dtSec = Math.min(MAX_RACE_FRAME_SEC, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      if (!ready.current || pausedRef.current || matchmakingRef.current !== 'ready') {
        rafId = window.requestAnimationFrame(frame);
        return;
      }
      let curr = simRef.current;
      const isTerminal = curr.phase === 'finished' || curr.phase === 'dq';

      if (!isTerminal) {
        const side = pushPendingRef.current;
        const swapped = swapPendingRef.current;
        const input = {
          pushTriggered: side !== null,
          swapLaneRequested: swapped,
          powerPct: powerRef.current,
          paceMode: powerMode(powerRef.current),
          steerLateral: steerRef.current,
          boostRequested: boostHeldRef.current,
        };
        pushPendingRef.current = null;
        swapPendingRef.current = false;

        curr = stepRaceSimulation(curr, dtSec, input);
        // Apply live online peer state updates, finishes, knockdowns, and seamless bot takeover on disconnect
        if (curr.hasLiveHumanPeer || wasLiveOnlineRaceRef.current) {
          const incKd = pendingKnockdownRef.current;
          pendingKnockdownRef.current = null;
          curr = applyRemotePeerUpdates(curr, {
            dtSec,
            nowMs: now,
            myRoomPlayerId: myRoomPlayerIdRef.current,
            remoteStates: remoteStatesRef.current,
            remoteFinishes: remoteFinishesRef.current,
            disconnectedPeers: disconnectedPeersRef.current,
            pendingKnockdown: incKd,
          });
          if (
            curr.hasLiveHumanPeer &&
            (curr.phase === 'running' || curr.phase === 'photofinish' || curr.phase === 'finished')
          ) {
            const me = curr.skaters.find((s) => s.isPlayer);
            if (me) {
              onlineClientRef.current?.sendRaceState({
                t: curr.raceClockSec,
                distanceM: me.distanceM,
                sAlongOval: me.sAlongOval,
                lateralOffsetM: me.lateralOffsetM,
                lane: me.lane,
                speedMs: me.speedMs,
                fallRemaining: me.fallRemaining ?? 0,
                finished: curr.phase === 'finished',
              });
            }
          }
        }
        simRef.current = curr;
        // A repeated thumb tap still works one-handed, but the cue stays on the opposite foot.
        if (side && (curr.phase === 'running' || curr.phase === 'photofinish')) {
          nextFootRef.current = oppositeFoot(side);
        } else if (curr.phase === 'marks') nextFootRef.current = 'L';

        if (feedbackSec > 0) {
          feedbackSec -= dtSec;
          if (feedbackSec <= 0) setRhythmBanner('');
        }
        if (warningSec > 0) {
          warningSec -= dtSec;
          if (warningSec <= 0) setWarningBanner(null);
        }
        // Incremental audio & HUD event processing
        if (curr.events.length > processedEventsRef.current) {
          const newEvents = curr.events.slice(processedEventsRef.current);
          processedEventsRef.current = curr.events.length;
          soundEngine.handleRaceEvents(newEvents);

          const curLang = langRef.current;
          for (const evt of newEvents) {
            if (evt.type === 'skater_knockdown') {
              if (curr.hasLiveHumanPeer && evt.skaterId !== 'player') {
                const victim = curr.skaters.find((s) => s.id === evt.skaterId);
                onlineClientRef.current?.sendKnockdown({
                  victimPlayerId: victim?.remotePlayerId,
                  victimSkaterId: evt.skaterId,
                  cause: 'knockdown',
                  atSec: curr.raceClockSec,
                });
              }
              warn(
                t(
                  curLang,
                  evt.skaterId === 'player' ? 'race.knockdownPlayer' : 'race.knockdownRival'
                )
              );
              continue;
            }
            if (evt.type === 'turn_fall') {
              warn(t(curLang, evt.skaterId === 'player' ? 'race.tripFall' : 'race.rivalFell'));
              continue;
            }
            if (evt.skaterId && evt.skaterId !== 'player') continue;
            if (evt.type.startsWith('push_') && evt.detail !== 'wide_turn') {
              feedbackSec = PUSH_FEEDBACK_SEC;
            }
            if (evt.type === 'push_perfect') {
              setRhythmBanner(t(curLang, 'race.rhythmPerfect'));
            } else if (evt.type === 'push_good') {
              setRhythmBanner(t(curLang, 'race.rhythmGood'));
            } else if (evt.type === 'push_miss' && evt.detail !== 'wide_turn') {
              setRhythmBanner(t(curLang, 'race.rhythmMiss'));
            } else if (evt.type === 'block_hit') {
              warn(t(curLang, 'race.blockHit'));
            } else if (evt.type === 'crossover_violation') {
              if (evt.skaterId === 'player' && evt.detail === 'obstruction') {
                warn(
                  t(curLang, 'race.obstructionPenaltyWarning', {
                    sec: CROSSOVER_OBSTRUCTION_PENALTY_SEC.toFixed(2),
                  })
                );
              }
            } else if (evt.type === 'bonk') {
              warn(t(curLang, 'race.bonkWarning'));
            } else if (evt.type === 'bell_lap') {
              warn(t(curLang, 'race.bellLap'));
            }
          }
        }

        ghostBufferRef.current = recordGhostStep(ghostBufferRef.current, curr);

        const mobileNow = window.innerWidth <= 640 || window.innerHeight > window.innerWidth;
        const hudIntervalMs = mobileNow ? 80 : 66;
        if (
          side !== null ||
          swapped ||
          now - lastHudSyncMs >= hudIntervalMs ||
          needsImmediateHudSync(lastHudSim, curr)
        ) {
          lastHudSyncMs = now;
          lastHudSim = curr;
          setSimState(curr);
        }

        if ((curr.phase === 'finished' || curr.phase === 'dq') && !raceEndedRef.current) {
          raceEndedRef.current = true;
          boostHeldRef.current = false;
          platformService.gameplayStop();

          const result = commitFinish(curr, ghostBufferRef.current);
          if (curr.hasLiveHumanPeer || wasLiveOnlineRaceRef.current) {
            const me = curr.skaters.find((s) => s.isPlayer);
            onlineClientRef.current?.sendFinish({
              finishTimeSec: me?.finishTimeSec ?? null,
              disqualified: curr.phase === 'dq',
              sprintPoints: me?.sprintPoints ?? 0,
            });
            if (closeOnlineTimerRef.current !== null) {
              window.clearTimeout(closeOnlineTimerRef.current);
            }
            closeOnlineTimerRef.current = window.setTimeout(() => {
              closeOnlineTimerRef.current = null;
              onlineClientRef.current?.close();
              onlineClientRef.current = null;
            }, 1500);
          }
          wonRef.current = result.wonMatchup;
          setRecordedGhost(result.recordedGhost);
          lastHudSyncMs = now;
          lastHudSim = curr;
          setSimState(curr);
        }
      }

      // Render Canvas
      const canvas = canvasRef.current;
      if (canvas) {
        const cssW = Math.max(320, canvas.clientWidth || window.innerWidth);
        const cssH = Math.max(240, canvas.clientHeight || window.innerHeight);
        const rawDpr = window.devicePixelRatio || 1;
        const isMobile = cssW <= 640 || cssH > cssW;
        // When WebGL3D renders stadium + skaters directly on worldCanvasRef, the 2D overlay
        // only draws thin UI-adjacent markings/particles and stays crisp at 1x on phones.
        const dpr = world.isDirectCanvas()
          ? isMobile
            ? 1
            : Math.min(1.5, rawDpr)
          : Math.min(isMobile ? 1.5 : 2, rawDpr);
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
            ...art,
            nextFoot: nextFootRef.current,
            ghostRun: storeActiveGhostRef.current,
            won: wonRef.current,
          });
          world.noteFrame(dtSec);
          soundEngine.skate(curr, renderer.poses, art.fixedBlade);
          replay.capture(curr, renderer.poses);
          ctx.restore();
        }
      }

      if (curr.phase !== 'dq') rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [art, renderer, replay, resultsReady, world]);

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
    worldCanvasRef,
    simState,
    paceMode: powerMode(powerPct),
    rhythmBanner,
    warningBanner,
    isPaused,
    isRaceEnded,
    art,
    nextFoot: nextFootRef.current,
    isMobileViewport,
    controls: {
      powerPct,
      onPowerChange: changePower,
      onBoostChange: setBoostHeld,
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
        const current = simRef.current;
        const nextPref = nextCamera(current.distanceId, current.cameraPref);
        setCameraPref(nextPref);
        simRef.current = { ...simRef.current, cameraPref: nextPref };
        setSimState(simRef.current);
      },
    },
    replay,
    models,
    world,
    resultsReady,
    recordedGhost,
    matchmakingState,
    matchmakingCountdownSec,
    onlineTransport,
    matchedPeerName,
    matchedLane,
    searchingCount,
    wasLiveOnlineRace,
    skipMatchmaking,
    activeRaceSession,
  };
}
