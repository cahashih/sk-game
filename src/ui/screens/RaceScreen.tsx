import { useEffect, useState } from 'react';
import { FinishViewer } from '../race/FinishViewer';
import { useRaceLoop } from '../race/useRaceLoop';
import { RaceHud } from '../RaceHud';
import { ResultsScreen } from './ResultsScreen';

export interface RaceScreenProps {
  onExitToHub: () => void;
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
  } = useRaceLoop();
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
        officialTime={officialTime}
        playerSkin={art.playerSkin}
        rivalSkins={art.rivalSkins}
        nextFootSide={nextFoot}
        soundMuted={career.soundMuted}
        effectiveMuted={effectiveMuted}
        cameraPref={simState.cameraPref}
        isMobileViewport={isMobileViewport}
        {...controls}
        onExitRace={onExitToHub}
      />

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
          onRetryRewarded={onRestart}
          onRaceAgain={onRestart}
          onBackToHub={onExitToHub}
          onOpenWorkshop={onExitToWorkshop}
        />
      )}
    </div>
  );
}
