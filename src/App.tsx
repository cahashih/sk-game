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
import { TopBar, type AppTab } from './ui/components/TopBar';
import { CareerHub } from './ui/screens/CareerHub';
import { Coaches } from './ui/screens/Coaches';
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
  const [activeTab, setActiveTab] = useState<AppTab>('quick');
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
      void useGameStore
        .getState()
        .hydrate()
        .then(() => {
          if (active) {
            platformService.markGameReady();
          }
        });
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
      if (ghost) {
        setInRace(false);
        setRaceEnded(false);
        setActiveTab('quick');
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
    };
  }, []);

  // Sync <html lang="..."> when active gameplay UI is shown
  useEffect(() => {
    if (gateChecking || vkGateBlocked) return;
    if (typeof document !== 'undefined') {
      document.documentElement.lang = career.lang;
    }
  }, [career.lang, gateChecking, vkGateBlocked]);

  // Global guardrails: block contextmenu + unlock WebAudio on first gesture
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const preventContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };
    const unlockOnce = () => {
      soundEngine.unlock();
    };
    document.addEventListener('contextmenu', preventContextMenu);
    document.addEventListener('pointerdown', unlockOnce, { once: true, capture: true });
    document.addEventListener('keydown', unlockOnce, { once: true, capture: true });
    return () => {
      document.removeEventListener('contextmenu', preventContextMenu);
      document.removeEventListener('pointerdown', unlockOnce, { capture: true });
      document.removeEventListener('keydown', unlockOnce, { capture: true });
    };
  }, []);

  const handleSelectTab = (tab: AppTab) => {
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
      {(!inRace || raceEnded) && (
        <TopBar
          activeTab={activeTab}
          onSelectTab={handleSelectTab}
          inRace={false}
        />
      )}

      <main
        className={inRace ? '' : 'main-stage scroll-region'}
        style={
          inRace
            ? {
                position: 'relative',
                flex: '1 1 auto',
                minHeight: 0,
                width: '100%',
                overflow: 'hidden',
              }
            : undefined
        }
      >
        {inRace ? (
          <RaceScreen
            onExitToHub={() => {
              setRaceEnded(false);
              setInRace(false);
            }}
            onRaceEndedChange={setRaceEnded}
          />
        ) : activeTab === 'quick' ? (
          <QuickStartHub
            onStartRace={() => {
              setRaceEnded(false);
              setInRace(true);
            }}
            onOpenStadiums={() => setActiveTab('stadiums')}
            onOpenWorkshop={() => setActiveTab('workshop')}
          />
        ) : activeTab === 'career' ? (
          <CareerHub
            onOpenWorkshop={() => setActiveTab('workshop')}
            onOpenCoaches={() => setActiveTab('coaches')}
          />
        ) : activeTab === 'stadiums' ? (
          <StadiumsMap onSelectForRace={() => setActiveTab('quick')} />
        ) : activeTab === 'training' ? (
          <Training />
        ) : activeTab === 'workshop' ? (
          <Workshop />
        ) : activeTab === 'coaches' ? (
          <Coaches onOpenShop={() => setActiveTab('shop')} />
        ) : activeTab === 'evsk' ? (
          <EvskBook />
        ) : activeTab === 'leaderboards' ? (
          <Leaderboards onRaceWithGhost={() => setActiveTab('quick')} />
        ) : (
          <Shop />
        )}
      </main>

      <MockOverlays lang={career.lang} />
    </div>
  );
}
