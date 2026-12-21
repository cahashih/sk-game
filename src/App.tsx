import {t} from './i18n';
import { Suspense, lazy, useEffect, useState } from 'react';
import { soundEngine } from './audio/SoundEngine';
import { MockOverlays } from './sdk/mockOverlays';
import { platformService } from './sdk/platform';
import {
  detectInIframe,
  fetchVkRuntimeConfig,
  shouldBlockVkAccess,
  shouldCheckRuntimeGate,
} from './sdk/vkGate';
import { useGameStore } from './store/gameStore';
import { ErrorToast } from './ui/components/HudBits';
import { AwardCeremonyModal } from './ui/components/AwardCeremonyModal';
import { CareerHub } from './ui/screens/CareerHub';
import { Coaches } from './ui/screens/Coaches';
import { EventsScreen } from './ui/screens/EventsScreen';
import { EvskBook } from './ui/screens/EvskBook';
import { Leaderboards } from './ui/screens/Leaderboards';
import { QuickStartHub } from './ui/screens/QuickStartHub';
import { RaceScreen } from './ui/screens/RaceScreen';
import { Shop } from './ui/screens/Shop';
import { StadiumsMap } from './ui/screens/StadiumsMap';
import { Training } from './ui/screens/Training';
import { Workshop } from './ui/screens/Workshop';

const LazyVkOnlyGate =
  import.meta.env.VITE_PLATFORM === 'vk'
    ? lazy(() => import('./ui/components/VkOnlyGate'))
    : null;

export type AppTab =
  | 'quick'
  | 'events'
  | 'career'
  | 'stadiums'
  | 'training'
  | 'workshop'
  | 'coaches'
  | 'evsk'
  | 'leaderboards'
  | 'shop';

const APP_TABS: readonly AppTab[] = [
  'quick',
  'events',
  'career',
  'stadiums',
  'training',
  'workshop',
  'coaches',
  'evsk',
  'leaderboards',
  'shop',
];

/** Deep link `#screen=workshop` opens the game straight on that screen (QA convenience). */
function readScreenHash(): AppTab | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  if (!params.has('screen')) return null;
  const value = params.get('screen');
  return (APP_TABS as readonly string[]).includes(value ?? '') ? (value as AppTab) : 'quick';
}

function needsRuntimeGateCheck(): boolean {
  if (import.meta.env.VITE_PLATFORM !== 'vk' || typeof window === 'undefined') {
    return false;
  }
  return shouldCheckRuntimeGate({
    buildPlatform: import.meta.env.VITE_PLATFORM,
    hostname: window.location.hostname,
    search: window.location.search || '',
    hash: window.location.hash || '',
    inIframe: detectInIframe(),
  });
}

export function App() {
  const career = useGameStore((s) => s.career);
  const hydrated = useGameStore(s=>s.hydrated);
  const pendingAward = useGameStore((s) => s.eventsCatalog?.pendingAwards?.[0] ?? null);
  const [activeTab, setActiveTab] = useState<AppTab>(() => readScreenHash() ?? 'quick');
  const [inRace, setInRace] = useState(false);
  const [raceEnded, setRaceEnded] = useState(false);
  const [gateChecking, setGateChecking] = useState<boolean>(() =>
    import.meta.env.VITE_PLATFORM === 'vk' ? needsRuntimeGateCheck() : false
  );
  const [vkGateBlocked, setVkGateBlocked] = useState<boolean>(false);

  // Verify VK-only gate (when applicable), then hydrate Career & SDK and mark Game Ready
  useEffect(() => {
    let active = true;
    const bootGame = () => {
      void useGameStore.getState().hydrate();
    };

    if (import.meta.env.VITE_PLATFORM !== 'vk' || !needsRuntimeGateCheck()) {
      bootGame();
      return () => {
        active = false;
      };
    }

    void fetchVkRuntimeConfig().then((cfg) => {
      if (!active) return;
      const blocked = shouldBlockVkAccess({
        buildPlatform: import.meta.env.VITE_PLATFORM,
        hostname: window.location.hostname,
        search: window.location.search || '',
        hash: window.location.hash || '',
        inIframe: detectInIframe(),
        allowDirectAccess: Boolean(cfg?.allowDirectAccess),
      });
      if (blocked) {
        setVkGateBlocked(true);
        setGateChecking(false);
        return;
      }
      setGateChecking(false);
      bootGame();
    });

    return () => {
      active = false;
    };
  }, []);

  // Sync #ghost= hash updates without requiring a full document reload
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onHashChange = () => {
      const ghost = useGameStore.getState().syncGhostFromLocation();
      const linkedTab = readScreenHash();
      if (ghost || linkedTab !== null) {
        setInRace(false);
        setRaceEnded(false);
        setActiveTab(linkedTab ?? 'quick');
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
    };
  }, []);

  // Wait for React to commit the hydrated controls. The bridge deduplicates ready().
  useEffect(() => {
    if (hydrated && !gateChecking && !vkGateBlocked) platformService.markGameReady();
  }, [hydrated,gateChecking,vkGateBlocked]);

  // Sync <html lang="..."> when active gameplay UI is shown
  useEffect(() => {
    if (gateChecking || vkGateBlocked) return;
    if (typeof document !== 'undefined') {
      document.documentElement.lang = career.lang;
      document.title = t(career.lang, 'game.title');
    }
  }, [career.lang, gateChecking, vkGateBlocked]);

  // Global guardrails: block contextmenu + keep WebAudio unlocked across user gestures (incl. iOS recovery)
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const preventContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };
    const unlockIfNeeded = () => {
      if (soundEngine.needsUnlock()) {
        soundEngine.unlock();
      }
    };
    document.addEventListener('contextmenu', preventContextMenu);
    document.addEventListener('pointerdown', unlockIfNeeded, { capture: true, passive: true });
    document.addEventListener('touchend', unlockIfNeeded, { capture: true, passive: true });
    document.addEventListener('click', unlockIfNeeded, { capture: true, passive: true });
    document.addEventListener('keydown', unlockIfNeeded, { capture: true, passive: true });
    return () => {
      document.removeEventListener('contextmenu', preventContextMenu);
      document.removeEventListener('pointerdown', unlockIfNeeded, { capture: true });
      document.removeEventListener('touchend', unlockIfNeeded, { capture: true });
      document.removeEventListener('click', unlockIfNeeded, { capture: true });
      document.removeEventListener('keydown', unlockIfNeeded, { capture: true });
    };
  }, []);

  const goHub = () => {
    setInRace(false);
    setRaceEnded(false);
    setActiveTab('quick');
  };

  const goTab = (tab: AppTab) => {
    setInRace(false);
    setRaceEnded(false);
    setActiveTab(tab);
  };

  if (gateChecking) {
    return (
      <div
        data-testid="app-root"
        className="app-shell"
        aria-busy="true"
        onContextMenu={(e) => e.preventDefault()}
      />
    );
  }

  if (LazyVkOnlyGate && vkGateBlocked) {
    return (
      <div
        data-testid="app-root"
        className="app-shell"
        onContextMenu={(e) => e.preventDefault()}
      >
        <Suspense fallback={null}>
          <LazyVkOnlyGate />
        </Suspense>
      </div>
    );
  }

  return (
    <div
      data-testid="app-root"
      className="app-shell"
      onContextMenu={(e) => e.preventDefault()}
    >
      {inRace ? (
        <RaceScreen
          onExitToHub={goHub}
          onExitToEvents={() => goTab('events')}
          onExitToWorkshop={() => goTab('workshop')}
          onRaceEndedChange={setRaceEnded}
        />
      ) : (
        <div className="screen-stage">
          {activeTab === 'quick' ? (
            <QuickStartHub
              onStartRace={() => {
                setRaceEnded(false);
                setInRace(true);
              }}
              onOpenEvents={() => goTab('events')}
              onOpenStadiums={() => goTab('stadiums')}
              onOpenWorkshop={() => goTab('workshop')}
              onOpenTraining={() => goTab('training')}
              onOpenCoaches={() => goTab('coaches')}
              onOpenEvsk={() => goTab('evsk')}
              onOpenCareer={() => goTab('career')}
              onOpenLeaderboards={() => goTab('leaderboards')}
              onOpenShop={() => goTab('shop')}
            />
          ) : activeTab === 'events' ? (
            <EventsScreen
              onStartRace={() => {
                setRaceEnded(false);
                setInRace(true);
              }}
              onBack={goHub}
              onOpenCareer={() => goTab('career')}
              onOpenEvsk={() => goTab('evsk')}
            />
          ) : activeTab === 'career' ? (
            <CareerHub
              onOpenWorkshop={() => goTab('workshop')}
              onOpenCoaches={() => goTab('coaches')}
              onBack={goHub}
              onOpenEvsk={() => goTab('evsk')}
            />
          ) : activeTab === 'stadiums' ? (
            <StadiumsMap
              onSelectForRace={goHub}
              onOpenEvents={() => goTab('events')}
              onBack={goHub}
              onOpenCareer={() => goTab('career')}
              onOpenEvsk={() => goTab('evsk')}
            />
          ) : activeTab === 'training' ? (
            <Training
              onBack={goHub}
              onOpenCareer={() => goTab('career')}
              onOpenEvsk={() => goTab('evsk')}
              onSwitchTab={goTab}
            />
          ) : activeTab === 'workshop' ? (
            <Workshop
              onBack={goHub}
              onOpenCareer={() => goTab('career')}
              onOpenEvsk={() => goTab('evsk')}
            />
          ) : activeTab === 'coaches' ? (
            <Coaches
              onOpenShop={() => goTab('shop')}
              onBack={goHub}
              onOpenCareer={() => goTab('career')}
              onOpenEvsk={() => goTab('evsk')}
              onSwitchTab={goTab}
            />
          ) : activeTab === 'evsk' ? (
            <EvskBook
              onBack={goHub}
              onOpenCareer={() => goTab('career')}
              onOpenEvsk={() => goTab('evsk')}
            />
          ) : activeTab === 'leaderboards' ? (
            <Leaderboards
              onRaceWithGhost={goHub}
              onBack={goHub}
              onOpenCareer={() => goTab('career')}
              onOpenEvsk={() => goTab('evsk')}
            />
          ) : (
            <Shop
              onBack={goHub}
              onOpenCareer={() => goTab('career')}
              onOpenEvsk={() => goTab('evsk')}
            />
          )}
        </div>
      )}

      {(!inRace || raceEnded) && <ErrorToast />}
      {!inRace && <AwardCeremonyModal award={pendingAward} />}
      <MockOverlays lang={career.lang} />
    </div>
  );
}
