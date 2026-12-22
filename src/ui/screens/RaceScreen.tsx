import { useEffect, useState } from 'react';
import { DISTANCES_CONFIG } from '../../config/distances';
import { getStadiumById } from '../../config/stadiums';
import { t } from '../../i18n';
import { FinishViewer } from '../race/FinishViewer';
import { useRaceLoop } from '../race/useRaceLoop';
import { RaceHud } from '../RaceHud';
import { ResultsScreen } from './ResultsScreen';

export interface RaceScreenProps {
  onExitToHub: () => void;
  onExitToEvents?: () => void;
  onRaceEndedChange?: (ended: boolean) => void;
  /** Leaves the race for the workshop (offered on the results when the blades are worn). */
  onExitToWorkshop?: () => void;
}

export function RaceScreen(props: RaceScreenProps) {
  const [attempt, setAttempt] = useState(0);
  return <RaceAttempt key={attempt} {...props} onRestart={() => setAttempt((n) => n + 1)} />;
}

function RaceAttempt({
  onExitToHub,
  onExitToEvents,
  onExitToWorkshop,
  onRaceEndedChange,
  onRestart,
}: RaceScreenProps & { onRestart: () => void }) {
  const {
    career,
    effectiveMuted,
    activeGhost,
    lastRaceSummary,

    canvasRef,
    worldCanvasRef,
    simState,
    paceMode,
    rhythmBanner,
    warningBanner,
    isPaused,
    isRaceEnded,
    art,
    nextFoot,
    isMobileViewport,
    controls,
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
    liveRoomResults,
    myRoomPlayerId,
    skipMatchmaking,
    activeRaceSession,
  } = useRaceLoop();
  const isLiveOnline = Boolean(simState.hasLiveHumanPeer || wasLiveOnlineRace);
  const officialTime =
    simState.phase === 'finished' ? (lastRaceSummary?.finishTimeSec ?? undefined) : undefined;
  useEffect(() => {
    onRaceEndedChange?.(isRaceEnded);
  }, [isRaceEnded, onRaceEndedChange]);
  return (
    <div className="race-screen">
      <canvas
        ref={worldCanvasRef}
        className="race-screen__world"
        aria-hidden="true"
      />
      <canvas
        ref={canvasRef}
        className="race-screen__canvas"
        data-testid="race-canvas"
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={() => controls.onPush()}
      />

      <RaceHud
        simState={simState}
        lang={career.lang}
        paceMode={paceMode}
        activeGhost={activeGhost}
        rhythmBanner={rhythmBanner}
        warningBanner={warningBanner}
        isPaused={isPaused}
        raceOver={isRaceEnded}
        resultsVisible={isRaceEnded && resultsReady}
        officialTime={officialTime}
        playerSkin={art.playerSkin}
        rivalSkins={art.rivalSkins}
        nextFootSide={nextFoot}
        soundMuted={career.soundMuted}
        effectiveMuted={effectiveMuted}
        cameraPref={simState.cameraPref}
        isMobileViewport={isMobileViewport}
        sessionKind={activeRaceSession?.kind}
        isLiveOnline={isLiveOnline}
        {...controls}
        onExitRace={onExitToHub}
      />

      {matchmakingState === 'searching' && (
        <div className="modal-layer" data-testid="online-matchmaking-overlay">
          <div className="panel" style={{ padding: '20px 24px', textAlign: 'center', maxWidth: 340 }}>
            <h2 className="panel__title" style={{ marginBottom: 8 }}>
              {t(career.lang, 'online.searchingTitle')}
            </h2>
            <p style={{ margin: '0 0 6px', fontSize: 12, opacity: 0.9 }}>
              {t(career.lang, 'online.searchingMeta', {
                distance: t(career.lang, DISTANCES_CONFIG[simState.distanceId].nameKey),
                lap: Math.round(simState.geometry.lapLengthM),
                count: searchingCount,
              })}
            </p>
            <p style={{ margin: '0 0 10px', fontSize: 13, opacity: 0.85 }}>
              {t(career.lang, 'online.searchingHint', { sec: matchmakingCountdownSec.toFixed(1) })}
            </p>
            {onlineTransport && (
              <div style={{ margin: '0 0 14px' }}>
                <span
                  className="chip chip--cyan"
                  data-testid="online-transport-badge"
                  style={{ fontSize: 11 }}
                >
                  {t(career.lang, onlineTransport === 'ws' ? 'online.transportWs' : 'online.transportSse')}
                </span>
              </div>
            )}
            <button
              type="button"
              className="gbtn gbtn--green"
              data-testid="btn-skip-matchmaking"
              onClick={skipMatchmaking}
            >
              {t(career.lang, 'online.startWithBots')}
            </button>
          </div>
        </div>
      )}

      {matchmakingState === 'matched' && (
        <div className="modal-layer" data-testid="online-matched-overlay">
          <div className="panel" style={{ padding: '20px 24px', textAlign: 'center', maxWidth: 340 }}>
            <h2 className="panel__title" style={{ marginBottom: 8 }}>
              {t(career.lang, 'online.matchedTitle')}
            </h2>
            <p style={{ margin: '0 0 6px', fontSize: 14, fontWeight: 700 }}>
              {t(career.lang, 'online.matchedVs', {
                name: matchedPeerName ?? 'Skater',
                lane: t(
                  career.lang,
                  matchedLane === 'outer' ? 'race.laneOuterShort' : 'race.laneInnerShort'
                ),
              })}
            </p>
            <p style={{ margin: '0 0 10px', fontSize: 12, opacity: 0.85 }}>
              {t(career.lang, getStadiumById(simState.stadiumId).nameKey)} · {t(career.lang, 'online.syncingStart')}
            </p>
            {onlineTransport && (
              <span className="chip chip--green" data-testid="online-matched-transport">
                {t(career.lang, onlineTransport === 'ws' ? 'online.transportWs' : 'online.transportSse')}
              </span>
            )}
          </div>
        </div>
      )}

      {resultsReady && simState.phase === 'finished' && (
        <FinishViewer
          officialTime={officialTime}
          art={art}
          replay={replay}
          models={models}
          world={world}
          lang={career.lang}
          paused={isPaused}
        />
      )}
      {isRaceEnded && resultsReady && (
        <ResultsScreen
          simState={simState}
          summary={lastRaceSummary}
          recordedGhost={recordedGhost}
          sessionKind={activeRaceSession?.kind}
          isLiveOnlineRace={isLiveOnline}
          liveRoomResults={liveRoomResults}
          myRoomPlayerId={myRoomPlayerId}
          eventRank={activeRaceSession?.lastEventRank ?? null}
          eventTotal={activeRaceSession?.lastEventTotal ?? null}
          onRetryRewarded={onRestart}
          onRaceAgain={onRestart}
          onOpenEvents={onExitToEvents ?? onExitToHub}
          onBackToHub={onExitToHub}
          onOpenWorkshop={onExitToWorkshop}
        />
      )}
    </div>
  );
}
