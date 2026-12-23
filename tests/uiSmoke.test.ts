import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('zustand', async () => {
  const actual = await vi.importActual<typeof import('zustand')>('zustand');
  return {
    ...actual,
    create: ((createState: unknown) => {
      if (!createState) return actual.create;
      const store = actual.create(createState as never);
      const patched = (selector: (s: unknown) => unknown = (s) => s) =>
        React.useSyncExternalStore(
          store.subscribe,
          () => selector(store.getState()),
          () => selector(store.getState())
        );
      Object.assign(patched, store);
      return patched;
    }) as typeof actual.create,
  };
});

import { ATHLETE_STATS_CONFIG, INFINITE_COINS, createInitialCareerState } from '../src/config/athlete';
import { COACH_LIST } from '../src/config/coaches';
import { EVSK_ORDER } from '../src/config/evsk';
import { getStadiumById, STADIUMS_CONFIG } from '../src/config/stadiums';
import { TRAINING_CAMP_LIST } from '../src/config/training';
import { createRaceSimulation, stepRaceSimulation } from '../src/engine/raceSimulation';
import { t } from '../src/i18n';
import { applyRaceResult, buildPlayerSkaterProfile } from '../src/meta/careerLogic';
import { OvalRenderer } from '../src/render/OvalRenderer';
import { createSeededRivalGhost, encodeGhostRun } from '../src/sdk/ghostShare';
import { MockOverlays } from '../src/sdk/mockOverlays';
import { platformService, sanitizeCareerState } from '../src/sdk/platform';
import { useGameStore } from '../src/store/gameStore';
import { App } from '../src/App';
import { RaceHud } from '../src/ui/RaceHud';
import { CareerHub } from '../src/ui/screens/CareerHub';
import { Coaches } from '../src/ui/screens/Coaches';
import { EventsScreen } from '../src/ui/screens/EventsScreen';
import { EvskBook } from '../src/ui/screens/EvskBook';
import { Leaderboards } from '../src/ui/screens/Leaderboards';
import { QuickStartHub } from '../src/ui/screens/QuickStartHub';
import { ResultsScreen } from '../src/ui/screens/ResultsScreen';
import { Shop } from '../src/ui/screens/Shop';
import { StadiumsMap } from '../src/ui/screens/StadiumsMap';
import { Training } from '../src/ui/screens/Training';
import { Workshop } from '../src/ui/screens/Workshop';
import { AwardCeremonyModal } from '../src/ui/components/AwardCeremonyModal';
import { EventConfirmModal } from '../src/ui/components/EventConfirmModal';
import { HowToPlayModal } from '../src/ui/components/HowToPlayModal';

const RAW_KEY_RE =
  /\b(?:errors|quickSetup|race|career|stadiums|training|workshop|coaches|evsk|leaderboard|shop|mock|nav|common|game|distances|tracks|stats|events|eventsCatalog|online|cloud|awards)\.[a-zA-Z0-9_]+/;

function createMockCanvas2dContext(): CanvasRenderingContext2D {
  const noop = () => {};
  const grad = { addColorStop: noop };
  const target: Record<string, unknown> = {
    save: noop,
    restore: noop,
    clearRect: noop,
    fillRect: noop,
    strokeRect: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    quadraticCurveTo: noop,
    arc: noop,
    ellipse: noop,
    roundRect: noop,
    fill: noop,
    stroke: noop,
    translate: noop,
    scale: noop,
    rotate: noop,
    setLineDash: noop,
    fillText: noop,
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
    globalAlpha: 1,
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'round',
    lineJoin: 'round',
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
  };
  return new Proxy(target, {
    get(obj, prop) {
      if (typeof prop === 'string' && prop in obj) return obj[prop];
      return noop;
    },
  }) as unknown as CanvasRenderingContext2D;
}

describe('M4 UI & Render Smoke Tests (SSR + Mock Canvas2D)', () => {
  beforeEach(() => {
    useGameStore.getState().resetCareer();
    useGameStore.getState().setActiveGhost(null);
  });

  it('renders App & QuickStartHub with all navigation, audio/lang, and pre-race selectors', () => {
    const html = renderToStaticMarkup(React.createElement(App));
    expect(html).toContain('data-testid="app-root"');
    for (const id of [
      'btn-quick-race',
      'nav-events',
      'nav-career',
      'nav-stadiums',
      'nav-workshop',
      'nav-coaches',
      'nav-evsk',
      'nav-leaderboards',
      'nav-shop',
      'nav-training',
      'hub-help-btn',
      'topbar-energy',
      'audio-mute-btn',
      'hub-settings-btn',
      'lang-toggle-btn',
      'hub-gear-slot-blades',
      'hub-gear-slot-boots',
      'hub-gear-slot-suit',
      'hub-gear-slot-visor',
      'hub-tab-regular',
      'hub-tab-event',
      'hub-evsk-progress',
      'select-stadium',
      'select-distance',
      'select-category',
      'select-track-length',
      'input-custom-track-length',
      'select-camera-mode',
      'btn-start-race',
      'hub-hero',
      'hub-hero-img',
    ]) {
      expect(html).toContain(`data-testid="${id}"`);
    }
    expect(html).toContain('./ui/hero/men_0.webp');
    expect(RAW_KEY_RE.test(html)).toBe(false);

    const ghost = createSeededRivalGhost('yard_sshor', '500m', 333, 'men', 'FriendGhost');
    useGameStore.getState().setActiveGhost(ghost);
    const ghostHtml = renderToStaticMarkup(
      React.createElement(QuickStartHub, {
        onStartRace: () => {},
        onOpenStadiums: () => {},
        onOpenWorkshop: () => {},
      })
    );
    expect(ghostHtml).toContain('quick-ghost-banner');
    expect(ghostHtml).toContain('FriendGhost');
    expect(ghostHtml).toContain('draggable="false"');
  });

  it('renders all 8 Meta screens cleanly in both RU and EN without raw locale keys', () => {
    for (const lang of ['ru', 'en'] as const) {
      useGameStore.getState().setLanguage(lang);
      const store = useGameStore.getState();

      // Elevate fatigue > 75% to exercise warning banner
      useGameStore.setState({
        career: {
          ...store.career,
          fatigue: 82,
          secondCoachSlotUnlocked: true,
          assistantCoachId: 'stayer_strategist',
        },
        highFatigueWarning: true,
      });

      const careerHtml = renderToStaticMarkup(
        React.createElement(CareerHub, { onOpenWorkshop: () => {}, onOpenCoaches: () => {} })
      );
      for (const stat of ATHLETE_STATS_CONFIG) {
        expect(careerHtml).toContain(`data-testid="stat-row-${stat.id}"`);
      }
      expect(RAW_KEY_RE.test(careerHtml)).toBe(false);

      const stadiumsHtml = renderToStaticMarkup(React.createElement(StadiumsMap));
      for (const s of STADIUMS_CONFIG) {
        expect(stadiumsHtml).toContain(`data-testid="stadium-card-${s.id}"`);
        expect(stadiumsHtml).toContain(s.media.localPath);
        expect(stadiumsHtml).toContain(s.media.license);
      }
      expect(stadiumsHtml).toContain('draggable="false"');
      expect(stadiumsHtml).toContain('data-testid="geo-vector-map"');
      expect(stadiumsHtml).toContain('data-testid="map-search-input"');
      expect(stadiumsHtml).not.toContain('data-testid="quick-start-arena"');
      expect(stadiumsHtml).toMatch(lang === 'ru' ? /Ветер:.*м\/с/ : /Wind:.*m\/s/);
      expect(RAW_KEY_RE.test(stadiumsHtml)).toBe(false);

      const trainingHtml = renderToStaticMarkup(React.createElement(Training));
      for (const camp of TRAINING_CAMP_LIST) {
        expect(trainingHtml).toContain(`data-testid="camp-btn-${camp.id}"`);
      }
      expect(trainingHtml).toContain('data-testid="btn-rest-recovery"');
      expect(trainingHtml).toContain('data-testid="training-fatigue-warning"');
      expect(RAW_KEY_RE.test(trainingHtml)).toBe(false);

      const workshopHtml = renderToStaticMarkup(React.createElement(Workshop));
      expect(workshopHtml).toContain('data-testid="blade-sharpness-value"');
      expect(workshopHtml).toContain('data-testid="btn-sharpen-blades"');
      expect(workshopHtml).toContain('data-testid="select-blade-bend"');
      expect(RAW_KEY_RE.test(workshopHtml)).toBe(false);

      const coachesHtml = renderToStaticMarkup(
        React.createElement(Coaches, { onOpenShop: () => {} })
      );
      for (const c of COACH_LIST) {
        expect(coachesHtml).toContain(`data-testid="coach-card-${c.id}"`);
      }
      expect(RAW_KEY_RE.test(coachesHtml)).toBe(false);

      const evskHtml = renderToStaticMarkup(React.createElement(EvskBook));
      for (const r of EVSK_ORDER) {
        expect(evskHtml).toContain(`data-testid="evsk-tier-${r}"`);
      }
      expect(RAW_KEY_RE.test(evskHtml)).toBe(false);

      const lbHtml = renderToStaticMarkup(
        React.createElement(Leaderboards, { onRaceWithGhost: () => {} })
      );
      expect(lbHtml).toContain('data-testid="leaderboard-table"');
      expect(RAW_KEY_RE.test(lbHtml)).toBe(false);

      const shopHtml = renderToStaticMarkup(React.createElement(Shop));
      expect(shopHtml).toContain('data-testid="shop-rew-emergency_sharpen"');
      expect(shopHtml).not.toContain('data-testid="shop-rew-false_start_retry"');
      expect(shopHtml).toContain('data-testid="shop-iap-no_ads"');
      expect(RAW_KEY_RE.test(shopHtml)).toBe(false);

      const howtoHtml = renderToStaticMarkup(
        React.createElement(HowToPlayModal, { open: true, lang, onClose: () => {} })
      );
      expect(howtoHtml).toContain('data-testid="howto-modal"');
      expect(RAW_KEY_RE.test(howtoHtml)).toBe(false);

      const eventsHtml = renderToStaticMarkup(
        React.createElement(EventsScreen, { onStartRace: () => {} })
      );
      expect(eventsHtml).toContain('data-testid="events-screen"');
      expect(eventsHtml).toContain('data-testid="events-tab-active"');
      expect(eventsHtml).toContain('data-testid="events-tab-upcoming"');
      expect(eventsHtml).toContain('data-testid="events-tab-results"');
      expect(RAW_KEY_RE.test(eventsHtml)).toBe(false);

      const sampleEv = {
        eventId: 'vologda_gulyaev__w1',
        templateId: 'vologda_gulyaev',
        nameKey: 'eventsCatalog.vologda_gulyaev',
        stadiumId: 'vologda_lokomotiv',
        distanceId: '500m' as const,
        lapLengthM: 400,
        rhythm: 'weekend_48h' as const,
        minRank: 'none' as const,
        startsAt: Date.now() - 1000,
        endsAt: Date.now() + 86_400_000,
        finalizedAt: null,
        participantCount: 12,
        leaderTimeSec: 39.2,
        myAttempt: null,
      };
      const confirmHtml = renderToStaticMarkup(
        React.createElement(EventConfirmModal, {
          event: sampleEv,
          onConfirmStart: () => {},
          onWarmupFirst: () => {},
          onClose: () => {},
        })
      );
      expect(confirmHtml).toContain('data-testid="event-confirm-modal"');
      expect(confirmHtml).toContain('data-testid="btn-confirm-event-start"');
      expect(RAW_KEY_RE.test(confirmHtml)).toBe(false);

      const awardHtml = renderToStaticMarkup(
        React.createElement(AwardCeremonyModal, {
          award: {
            eventId: 'vologda_gulyaev__w1',
            templateId: 'vologda_gulyaev',
            nameKey: 'eventsCatalog.vologda_gulyaev',
            stadiumId: 'vologda_lokomotiv',
            distanceId: '500m',
            rhythm: 'weekend_48h',
            rank: 1,
            percentile: 0.05,
            rewardTier: 'top_1',
            coins: 1000,
            rating: 180,
            trophyId: 'weekend_cup',
            endedAt: Date.now(),
          },
        })
      );
      expect(awardHtml).toContain('data-testid="award-ceremony-modal"');
      expect(awardHtml).toContain('data-testid="btn-claim-event-award"');
      expect(RAW_KEY_RE.test(awardHtml)).toBe(false);
    }
  });

  it('renders RaceHud (desktop & mobile) and ResultsScreen (finish & DQ) with all TEST_INFRA selectors', () => {
    const career = useGameStore.getState().career;
    const stadium = getStadiumById('yard_sshor');
    const ghost = createSeededRivalGhost('yard_sshor', '1000m', 400, 'men', 'AlexGhost');
    let sim = createRaceSimulation({
      distanceId: '1000m',
      stadium,
      trackLengthOverrideM: 400,
      playerProfile: buildPlayerSkaterProfile(career, stadium),
      opponentProfile: buildPlayerSkaterProfile(career, stadium),
      ghostRun: ghost,
      category: 'men',
      cameraPref: 'auto',
      coachId: 'stayer_strategist',
      seed: 42,
    });

    // Advance into running phase
    for (let i = 0; i < 60 && sim.phase !== 'running'; i += 1) {
      sim = stepRaceSimulation(sim, 0.05, {
        pushTriggered: false,
        paceMode: 'cruise',
        swapLaneRequested: false,
        steerLateral: 0,
      });
    }
    sim = stepRaceSimulation(sim, 0.05, {
      pushTriggered: true,
      paceMode: 'cruise',
      swapLaneRequested: false,
      steerLateral: 0,
    });

    const hudHtml = renderToStaticMarkup(
      React.createElement(RaceHud, {
        simState: { ...sim, coachSplitDeltaSec: -0.18 },
        lang: 'en',
        paceMode: 'cruise',
        activeGhost: ghost,
        rhythmBanner: 'PERFECT!',
        warningBanner: null,
        isPaused: true,
        soundMuted: false,
        effectiveMuted: false,
        cameraPref: 'auto',
        isMobileViewport: true,
        onPush: () => {},
        onSwapLane: () => {},
        onPaceChange: () => {},
        onSteerChange: () => {},
        onTogglePause: () => {},
        onToggleMute: () => {},
        onToggleCamera: () => {},
        onExitRace: () => {},
      })
    );

    for (const id of [
      'race-phase',
      'race-timer',
      'race-lap-counter',
      'race-track-length',
      'race-timescale',
      'skater-armband-player',
      'skater-armband-opponent',
      'crossover-corridor',
      'slipstream-indicator',
      'rhythm-feedback',
      'lactate-gauge',
      'heart-rate-value',
      'pace-btn-eco',
      'pace-btn-cruise',
      'pace-btn-spurt',
      'btn-boost',
      'btn-rhythm-push',
      'ghost-delta-badge',
      'coach-split-board',
      'race-pause-overlay',
    ]) {
      expect(hudHtml).toContain(`data-testid="${id}"`);
    }
    expect(hudHtml).toMatch(
      /data-testid="slipstream-indicator"[^>]*data-oval-forward-gap="\d+\.\d{2}"/
    );
    expect(RAW_KEY_RE.test(hudHtml)).toBe(false);

    const runningHudHtml = renderToStaticMarkup(
      React.createElement(RaceHud, {
        simState: { ...sim, phase: 'running' as const, coachSplitDeltaSec: -0.18 },
        lang: 'en',
        paceMode: 'cruise',
        activeGhost: ghost,
        rhythmBanner: 'PERFECT!',
        warningBanner: null,
        isPaused: true,
        soundMuted: false,
        effectiveMuted: false,
        cameraPref: 'auto',
        isMobileViewport: true,
        onPush: () => {},
        onSwapLane: () => {},
        onPaceChange: () => {},
        onSteerChange: () => {},
        onTogglePause: () => {},
        onToggleMute: () => {},
        onToggleCamera: () => {},
        onExitRace: () => {},
      })
    );
    expect(runningHudHtml).toContain('data-testid="track-progress"');
    expect(runningHudHtml).toMatch(/data-segment="(straight|curve)"/);
    expect(runningHudHtml).toMatch(/data-next="(curve|straight|finish)"/);
    expect(runningHudHtml).toContain('data-controls-mode="lever-plus-2"');
    expect(runningHudHtml).toContain('data-testid="btn-boost"');
    expect(RAW_KEY_RE.test(runningHudHtml)).toBe(false);

    // Contextual action paddle transitions: start -> mandatory crossover swap -> curve turn -> team rotate
    const renderHud = (override: Partial<typeof sim>) =>
      renderToStaticMarkup(
        React.createElement(RaceHud, {
          simState: { ...sim, ...override },
          lang: 'ru',
          paceMode: 'cruise',
          activeGhost: ghost,
          rhythmBanner: '',
          warningBanner: null,
          isPaused: false,
          soundMuted: false,
          effectiveMuted: false,
          cameraPref: 'auto',
          isMobileViewport: true,
          onPush: () => {},
          onSwapLane: () => {},
          onPaceChange: () => {},
          onSteerChange: () => {},
          onTogglePause: () => {},
          onToggleMute: () => {},
          onToggleCamera: () => {},
          onExitRace: () => {},
        })
      );

    expect(
      renderHud({
        phase: 'running',
        control: { powerPct: 70, taps: 1, starting: true, turn: 'idle', seconds: 0, fallRemaining: 0 },
      })
    ).toContain('data-context="start"');

    const crossoverS = (sim.geometry.crossoverZone.startS + sim.geometry.crossoverZone.endS) / 2;
    const swapHudHtml = renderHud({
      phase: 'running',
      mustSwapThisStraight: true,
      control: { powerPct: 70, taps: 4, starting: false, turn: 'open', seconds: 0.4, fallRemaining: 0 },
      skaters: sim.skaters.map((s) => (s.isPlayer ? { ...s, sAlongOval: crossoverS } : s)),
    });
    expect(swapHudHtml).toContain('data-context="swap"');
    expect(swapHudHtml).toContain('data-testid="btn-lane-swap"');

    const turnHudHtml = renderHud({
      phase: 'running',
      mustSwapThisStraight: false,
      control: { powerPct: 70, taps: 4, starting: false, turn: 'open', seconds: 0.4, fallRemaining: 0 },
      skaters: sim.skaters.map((s) => (s.isPlayer ? { ...s, sAlongOval: crossoverS } : s)),
    });
    expect(turnHudHtml).toContain('data-context="turn"');

    const teamRotateHtml = renderHud({
      distanceId: 'team_pursuit',
      phase: 'running',
      mustSwapThisStraight: false,
      control: { powerPct: 70, taps: 4, starting: false, turn: 'idle', seconds: 0, fallRemaining: 0 },
    });
    expect(teamRotateHtml).toContain('data-context="swap"');

    // Finished results screen (manual timing stadium -> evsk-timing-notice visible)
    const finishedSim = {
      ...sim,
      phase: 'finished' as const,
      skaters: sim.skaters.map((s) =>
        s.isPlayer ? { ...s, finishTimeSec: 78.42, splitsSec: [38.11, 78.42] } : s
      ),
    };
    const resultsHtml = renderToStaticMarkup(
      React.createElement(ResultsScreen, {
        simState: finishedSim,
        summary: {
          distanceId: '1000m',
          stadiumId: 'yard_sshor',
          finishTimeSec: 78.42,
          disqualified: false,
          wonMatchup: true,
          coinsEarned: 135,
          ratingEarned: 30,
          evsk: {
            achievedRank: '2_adult',
            uncappedRank: '1_adult',
            wasCappedByArena: true,
            isPersonalBest: true,
            nextRank: '1_adult',
            deltaToNextSec: 0.42,
          },
          doubleCoinsClaimed: false,
        },
        recordedGhost: ghost,
        onRetryRewarded: () => {},
        onRaceAgain: () => {},
        onBackToHub: () => {},
      })
    );

    for (const id of [
      'results-screen',
      'finish-time-value',
      'splits-table',
      'evsk-result-badge',
      'results-evsk-class',
      'evsk-timing-notice',
      'btn-share-rank-card',
      'btn-share-ghost',
    ]) {
      expect(resultsHtml).toContain(`data-testid="${id}"`);
    }
    if (INFINITE_COINS) {
      expect(resultsHtml).not.toContain('data-testid="btn-double-coins"');
    } else {
      expect(resultsHtml).toContain('data-testid="btn-double-coins"');
    }
    expect(resultsHtml).toContain('01:18.42');
    expect(RAW_KEY_RE.test(resultsHtml)).toBe(false);

    // DQ results screen -> btn-retry-rewarded visible
    const dqSim = {
      ...sim,
      phase: 'dq' as const,
      skaters: sim.skaters.map((s) =>
        s.isPlayer ? { ...s, disqualReason: 'race.dqFalseStart' } : s
      ),
    };
    const dqHtml = renderToStaticMarkup(
      React.createElement(ResultsScreen, {
        simState: dqSim,
        summary: null,
        recordedGhost: null,
        onRetryRewarded: () => {},
        onRaceAgain: () => {},
        onBackToHub: () => {},
      })
    );
    expect(dqHtml).toContain('data-testid="btn-race-again"');
    expect(dqHtml).toContain('data-testid="btn-retry-rewarded"');
    expect(RAW_KEY_RE.test(dqHtml)).toBe(false);

    // Non-DQ crossover obstruction penalty notice on ResultsScreen
    const penaltySim = {
      ...sim,
      phase: 'finished' as const,
      skaters: sim.skaters.map((s) =>
        s.isPlayer
          ? { ...s, finishTimeSec: 49.5, penaltyTimeSec: 1.5, warnings: 1, splitsSec: [49.5] }
          : s
      ),
    };
    const penaltyHtml = renderToStaticMarkup(
      React.createElement(ResultsScreen, {
        simState: penaltySim,
        summary: null,
        recordedGhost: null,
        onRetryRewarded: () => {},
        onRaceAgain: () => {},
        onBackToHub: () => {},
      })
    );
    expect(penaltyHtml).toContain('data-testid="obstruction-penalty-notice"');
    expect(penaltyHtml).toContain('+1.50');
    expect(RAW_KEY_RE.test(penaltyHtml)).toBe(false);
  });

  it('renders MockOverlays for rewarded, iap, and invite states', () => {
    const spy = vi.spyOn(platformService, 'getCurrentMockOverlay');

    spy.mockReturnValue({
      type: 'rewarded',
      title: 'Test Ad',
      subtitle: 'Watch video',
      placement: 'double_coins',
    });
    expect(renderToStaticMarkup(React.createElement(MockOverlays, { lang: 'en' }))).toContain(
      'data-testid="mock-ad-modal"'
    );

    spy.mockReturnValue({
      type: 'iap',
      title: 'Test IAP',
      subtitle: 'Remove Ads',
      productId: 'no_ads',
      priceLabel: '99 ₽',
    });
    expect(renderToStaticMarkup(React.createElement(MockOverlays, { lang: 'en' }))).toContain(
      'data-testid="mock-iap-modal"'
    );

    spy.mockReturnValue({
      type: 'invite',
      title: 'Challenge Friend',
      subtitle: 'Beat my ghost',
      ghostEncoded: 'abc123',
    });
    const inviteHtml = renderToStaticMarkup(React.createElement(MockOverlays, { lang: 'en' }));
    expect(inviteHtml).toContain('data-testid="mock-share-modal"');
    expect(inviteHtml).toContain('data-testid="ghost-share-link"');

    spy.mockRestore();
  });

  it('renders OvalRenderer across 333m/400m/500m tracks and tv_oval/chase_cam/photofinish modes without throwing', () => {
    const career = useGameStore.getState().career;
    const ctx = createMockCanvas2dContext();
    const renderer = new OvalRenderer();

    for (const trackLength of [333, 400, 500]) {
      const stadium = getStadiumById(trackLength === 333 ? 'yard_sshor' : 'almaty_medeo');
      for (const cameraPref of ['tv_oval', 'chase_cam'] as const) {
        let sim = createRaceSimulation({
          distanceId: '500m',
          stadium,
          trackLengthOverrideM: trackLength,
          playerProfile: buildPlayerSkaterProfile(career, stadium),
          opponentProfile: buildPlayerSkaterProfile(career, stadium),
          category: 'men',
          cameraPref,
          coachId: 'biomechanic',
          seed: 77,
        });

        const mode1 = renderer.render(ctx, 1280, 720, sim, stadium, 0.016);
        expect(mode1).toBe(cameraPref);

        // Photofinish camera check
        sim = { ...sim, phase: 'photofinish', raceClockSec: 36.12 };
        const modePhoto = renderer.render(ctx, 390, 844, sim, stadium, 0.016);
        expect(modePhoto).toBe('photofinish');
      }
    }
  });

  it('hardens Leaderboards ghost share, RaceHud opponent/sprintLaps, QuickStartHub errors, ResultsScreen team_pursuit, and OvalRenderer ribbons/facing', () => {
    const career = createInitialCareerState();
    const stadium = getStadiumById('yard_sshor');

    // Gap 1: applyRaceResult ghostKey (${stadiumId}:${distanceId}) matches Leaderboards invite button
    const ghost = createSeededRivalGhost('yard_sshor', '500m', 333, 'men', 'MyBest');
    const raceRes = applyRaceResult(career, {
      distanceId: '500m',
      stadiumId: 'yard_sshor',
      lapLengthM: 333,
      finishTimeSec: 42.5,
      disqualified: false,
      wonMatchup: true,
      ghostRun: ghost,
    });
    expect(raceRes.state.savedGhosts['yard_sshor:500m']).toEqual(ghost);
    useGameStore.setState({ career: raceRes.state });
    const lbHtml = renderToStaticMarkup(
      React.createElement(Leaderboards, { onRaceWithGhost: () => {} })
    );
    expect(lbHtml).toContain(t(raceRes.state.lang, 'leaderboard.inviteFriend'));

    // Gap 3 (UI side): corrupted CareerState sanitized safely renders CareerHub, QuickStartHub, EvskBook
    const sanitized = sanitizeCareerState(
      {
        version: 1,
        currentRank: 'bogus_rank',
        selectedDistanceId: 'bogus_dist',
        selectedStadiumId: 'bogus_stadium',
        activeCoachId: 'bogus_coach',
        assistantCoachId: 'bogus_asst',
      },
      career
    );
    useGameStore.setState({ career: sanitized });
    expect(() =>
      renderToStaticMarkup(
        React.createElement(CareerHub, { onOpenWorkshop: () => {}, onOpenCoaches: () => {} })
      )
    ).not.toThrow();
    expect(() =>
      renderToStaticMarkup(
        React.createElement(QuickStartHub, {
          onStartRace: () => {},
          onOpenStadiums: () => {},
          onOpenWorkshop: () => {},
        })
      )
    ).not.toThrow();
    expect(() => renderToStaticMarkup(React.createElement(EvskBook))).not.toThrow();

    // Gap 5a: RaceHud team_pursuit selects opponent_* (never player_2/player_3)
    const tpSim = createRaceSimulation({
      distanceId: 'team_pursuit',
      stadium,
      trackLengthOverrideM: 400,
      playerProfile: buildPlayerSkaterProfile(career, stadium),
      opponentProfile: buildPlayerSkaterProfile(career, stadium),
      category: 'men',
      cameraPref: 'auto',
      coachId: 'veteran_mentor',
      seed: 11,
    });
    const tpMod = {
      ...tpSim,
      skaters: tpSim.skaters.map((s) =>
        s.id === 'player'
          ? { ...s, sAlongOval: 10, lane: 'inner' as const, armband: 'white' as const }
          : s.id === 'player_2'
          ? { ...s, sAlongOval: 12, lane: 'inner' as const }
          : s.id === 'opponent_1'
          ? { ...s, sAlongOval: 80, lane: 'outer' as const, armband: 'red' as const }
          : s.id === 'opponent_2'
          ? { ...s, sAlongOval: 205, lane: 'outer' as const }
          : { ...s, sAlongOval: 220, lane: 'outer' as const }
      ),
    };
    const tpHudHtml = renderToStaticMarkup(
      React.createElement(RaceHud, {
        simState: tpMod,
        lang: 'en',
        paceMode: 'cruise',
        activeGhost: null,
        rhythmBanner: '',
        warningBanner: null,
        isPaused: false,
        soundMuted: false,
        effectiveMuted: false,
        cameraPref: 'auto',
        isMobileViewport: false,
        onPush: () => {},
        onSwapLane: () => {},
        onPaceChange: () => {},
        onSteerChange: () => {},
        onTogglePause: () => {},
        onToggleMute: () => {},
        onToggleCamera: () => {},
        onExitRace: () => {},
      })
    );
    expect(tpHudHtml).toMatch(/data-testid="slipstream-indicator"[^>]*data-oval-forward-gap="70\.00"/);

    // Gap 5b: RaceHud mass_start picks nearest-ahead rival and 333m displays sprint laps 5, 10, 14
    const msSim = createRaceSimulation({
      distanceId: 'mass_start',
      stadium,
      trackLengthOverrideM: 333,
      playerProfile: buildPlayerSkaterProfile(career, stadium),
      opponentProfile: buildPlayerSkaterProfile(career, stadium),
      category: 'men',
      cameraPref: 'auto',
      coachId: 'veteran_mentor',
      seed: 12,
    });
    const msMod = {
      ...msSim,
      skaters: msSim.skaters.map((s) =>
        s.isPlayer
          ? { ...s, sAlongOval: 100 }
          : s.id === 'rival_1'
          ? { ...s, sAlongOval: 140 }
          : s.id === 'rival_3'
          ? { ...s, sAlongOval: 106 }
          : { ...s, sAlongOval: 90 }
      ),
    };
    const msHudHtml = renderToStaticMarkup(
      React.createElement(RaceHud, {
        simState: msMod,
        lang: 'en',
        paceMode: 'cruise',
        activeGhost: null,
        rhythmBanner: '',
        warningBanner: null,
        isPaused: false,
        soundMuted: false,
        effectiveMuted: false,
        cameraPref: 'auto',
        isMobileViewport: false,
        onPush: () => {},
        onSwapLane: () => {},
        onPaceChange: () => {},
        onSteerChange: () => {},
        onTogglePause: () => {},
        onToggleMute: () => {},
        onToggleCamera: () => {},
        onExitRace: () => {},
      })
    );
    expect(msHudHtml).toMatch(/data-testid="slipstream-indicator"[^>]*data-oval-forward-gap="6\.00"/);
    expect(msHudHtml).toContain('5, 10, 14');
    expect(msHudHtml).not.toContain('4, 8, 12');

    // Gap 6: QuickStartHub shows track-length-error & aria-invalid="true" for 200 and 800
    for (const invalidVal of ['200', '800']) {
      const errHtml = renderToStaticMarkup(
        React.createElement(QuickStartHub, {
          onStartRace: () => {},
          onOpenStadiums: () => {},
          onOpenWorkshop: () => {},
          initialCustomTrackInput: invalidVal,
        })
      );
      expect(errHtml).toContain('data-testid="track-length-error"');
      expect(errHtml).toContain('role="alert"');
      expect(errHtml).toContain('aria-invalid="true"');
      expect(useGameStore.getState().career.selectedTrackLengthM).toBeGreaterThanOrEqual(333);
      expect(useGameStore.getState().career.selectedTrackLengthM).toBeLessThanOrEqual(500);
    }

    // Gap 7a: OvalRenderer does NOT draw slipstream ribbon to wrong-lane skater
    const sim500 = createRaceSimulation({
      distanceId: '500m',
      stadium: getStadiumById('kolomna_center'),
      trackLengthOverrideM: 400,
      playerProfile: buildPlayerSkaterProfile(career, stadium),
      opponentProfile: buildPlayerSkaterProfile(career, stadium),
      category: 'men',
      cameraPref: 'tv_oval',
      coachId: 'veteran_mentor',
      seed: 5,
    });
    const wrongLaneDraftSim = {
      ...sim500,
      phase: 'running' as const,
      skaters: sim500.skaters.map((s) =>
        s.isPlayer
          ? { ...s, lane: 'inner' as const, distanceM: 100, sAlongOval: 100, inDraft: true }
          : { ...s, lane: 'outer' as const, distanceM: 104, sAlongOval: 104, lateralOffsetM: 4.0 }
      ),
    };
    const ctxRibbon = createMockCanvas2dContext();
    const gradSpy = vi.spyOn(ctxRibbon, 'createLinearGradient');
    const renderer = new OvalRenderer();
    renderer.render(ctxRibbon, 1280, 720, wrongLaneDraftSim, getStadiumById('kolomna_center'), 0.016);
    expect(gradSpy).toHaveBeenCalledTimes(3); // Backdrop (2) + ice (1) only; zero wrong-lane ribbon gradients

    // Contrast: same-lane draft draws 3 additional ribbon gradients (6 total)
    const sameLaneDraftSim = {
      ...wrongLaneDraftSim,
      skaters: wrongLaneDraftSim.skaters.map((s) =>
        s.isPlayer ? s : { ...s, lane: 'inner' as const, lateralOffsetM: 0 }
      ),
    };
    const ctxSame = createMockCanvas2dContext();
    const gradSameSpy = vi.spyOn(ctxSame, 'createLinearGradient');
    renderer.render(ctxSame, 1280, 720, sameLaneDraftSim, getStadiumById('kolomna_center'), 0.016);
    expect(gradSameSpy).toHaveBeenCalledTimes(6);

    // Gap 7b: OvalRenderer photofinish uses active mode (not cameraPref) so backstraight skater faces left
    const backstraightSim = {
      ...sim500,
      phase: 'photofinish' as const,
      cameraPref: 'chase_cam' as const,
      skaters: sim500.skaters.map((s) =>
        s.isPlayer
          ? { ...s, sAlongOval: 392, distanceM: 492 }
          : { ...s, sAlongOval: 170, distanceM: 270 } // curve1/straight2 backstraight moving left
      ),
    };
    const ctxPhoto = createMockCanvas2dContext();
    const scaleSpy = vi.spyOn(ctxPhoto, 'scale');
    const activeMode = renderer.render(
      ctxPhoto,
      1280,
      720,
      backstraightSim,
      getStadiumById('kolomna_center'),
      0.016
    );
    expect(activeMode).toBe('photofinish');
    expect(scaleSpy.mock.calls.some(([sx, sy]) => sx === -1 && sy === 1)).toBe(true);

    // Gap 8: ResultsScreen displays 3rd-finisher team time in team_pursuit when player finishes 1st
    const tpFinished = {
      ...tpSim,
      phase: 'finished' as const,
      skaters: tpSim.skaters.map((s) =>
        s.id === 'player'
          ? { ...s, finishTimeSec: 240.1, splitsSec: [30, 60, 90, 120, 150, 180, 210, 240.1] }
          : s.id === 'player_2'
          ? { ...s, finishTimeSec: 242.5 }
          : s.id === 'player_3'
          ? { ...s, finishTimeSec: 245.67 }
          : { ...s, finishTimeSec: 248.0 }
      ),
    };
    const tpResultsHtml = renderToStaticMarkup(
      React.createElement(ResultsScreen, {
        simState: tpFinished,
        summary: null,
        recordedGhost: null,
        onRetryRewarded: () => {},
        onRaceAgain: () => {},
        onBackToHub: () => {},
      })
    );
    expect(tpResultsHtml).toContain('04:05.67');
  });

  it('renders CareerHub, StadiumsMap, and Leaderboards cleanly after sanitizing corrupted inner records', () => {
    const fallback = createInitialCareerState();
    const validGhost = createSeededRivalGhost('yard_sshor', '500m', 333, 'men', 'CleanGhost');
    const sanitized = sanitizeCareerState(
      {
        version: 1,
        personalBests: {
          '500m': {
            timeSec: 42.1,
            stadiumId: 'yard_sshor',
            lapLengthM: 333,
            achievedAt: 1,
            evskRank: 'bogus_rank',
          },
          '1000m': {
            timeSec: 'bad',
            stadiumId: 'yard_sshor',
            lapLengthM: 333,
            achievedAt: 1,
            evskRank: '3_jun',
          },
        },
        stadiumRecords: {
          yard_sshor: { '500m': 'not_a_number' },
          kolomna_center: ['corrupt'],
        },
        savedGhosts: {
          'yard_sshor:500m': validGhost,
          'kolomna_center:500m': { playerName: 'BrokenGhost' },
        },
      },
      fallback
    );

    expect(sanitized.personalBests).toEqual({});
    expect(sanitized.stadiumRecords).toEqual({});
    expect(Object.keys(sanitized.savedGhosts)).toEqual(['yard_sshor:500m']);

    // Retained ghost must encode cleanly without throwing
    const retainedGhost = sanitized.savedGhosts['yard_sshor:500m'];
    expect(encodeGhostRun(retainedGhost)).toMatch(/^[A-Za-z0-9_-]+$/);

    useGameStore.setState({ career: sanitized });
    const careerHtml = renderToStaticMarkup(
      React.createElement(CareerHub, { onOpenWorkshop: () => {}, onOpenCoaches: () => {} })
    );
    expect(RAW_KEY_RE.test(careerHtml)).toBe(false);

    const quickHubHtml = renderToStaticMarkup(
      React.createElement(QuickStartHub, {
        onStartRace: () => {},
        onOpenStadiums: () => {},
        onOpenWorkshop: () => {},
      })
    );
    expect(quickHubHtml).toContain('data-testid="hub-online-toggle"');
    expect(RAW_KEY_RE.test(quickHubHtml)).toBe(false);

    const evskHtml = renderToStaticMarkup(React.createElement(EvskBook));
    expect(evskHtml).toContain('data-testid="evsk-class-outdoor_lowland"');
    expect(RAW_KEY_RE.test(evskHtml)).toBe(false);

    const stadiumsHtml = renderToStaticMarkup(React.createElement(StadiumsMap));
    expect(stadiumsHtml).toContain('data-testid="stadium-card-yard_sshor"');
    expect(stadiumsHtml).toContain('data-testid="arena-evsk-class"');
    expect(stadiumsHtml).toContain('?v=');
    expect(stadiumsHtml).toContain('width="640"');
    expect(RAW_KEY_RE.test(stadiumsHtml)).toBe(false);

    const lbHtml = renderToStaticMarkup(
      React.createElement(Leaderboards, { onRaceWithGhost: () => {} })
    );
    expect(lbHtml).toContain(t(sanitized.lang, 'leaderboard.inviteFriend'));
    expect(RAW_KEY_RE.test(lbHtml)).toBe(false);

    // Defensive UI guards even if bogus runtime values bypass sanitizer
    useGameStore.setState({
      career: {
        ...fallback,
        personalBests: {
          '500m': {
            timeSec: 42.1,
            stadiumId: 'yard_sshor',
            lapLengthM: 333,
            achievedAt: 1,
            evskRank: 'bogus_rank' as never,
          },
        },
        stadiumRecords: {
          yard_sshor: { '500m': 'not_a_number' as never },
        },
      },
    });
    expect(() =>
      renderToStaticMarkup(
        React.createElement(CareerHub, { onOpenWorkshop: () => {}, onOpenCoaches: () => {} })
      )
    ).not.toThrow();
    expect(() => renderToStaticMarkup(React.createElement(StadiumsMap))).not.toThrow();
  });

  it('verifies Kinetic Sport persistent 5-tab bar order, Shop/Locker split, and playable map controls', () => {
    const appHtml = renderToStaticMarkup(React.createElement(App));
    expect(appHtml).toContain('data-testid="app-tabbar"');
    const tabOrder = ['nav-shop', 'nav-workshop', 'nav-quick', 'nav-stadiums', 'nav-events'];
    const indices = tabOrder.map((id) => appHtml.indexOf(`data-testid="${id}"`));
    for (let i = 0; i < indices.length; i += 1) {
      expect(indices[i]).toBeGreaterThan(-1);
      if (i > 0) {
        expect(indices[i]).toBeGreaterThan(indices[i - 1]);
      }
    }

    const shopHtml = renderToStaticMarkup(React.createElement(Shop));
    expect(shopHtml).toContain('data-testid="shop-gear-section"');
    expect(shopHtml).toContain('data-testid="buy-gear-boots_t2_arc"');
    expect(shopHtml).toContain('data-testid="shop-iap-no_ads"');
    expect(shopHtml).toContain('data-testid="shop-rew-emergency_sharpen"');
    expect(shopHtml).not.toContain('data-testid="equip-gear-');

    const workshopHtml = renderToStaticMarkup(
      React.createElement(Workshop, { onOpenShop: () => {} })
    );
    expect(workshopHtml).toContain('data-testid="workshop-goto-shop"');
    expect(workshopHtml).not.toContain('data-testid="buy-gear-');

    // QuickStartHub renders puppet canvas alongside fallback/SEO hero image
    expect(appHtml).toContain('data-testid="hub-hero-puppet"');

    const mapHtml = renderToStaticMarkup(React.createElement(StadiumsMap));
    expect(mapHtml).toContain('data-testid="geo-vector-map"');
    expect(mapHtml).toContain('data-testid="map-search-input"');
    expect(mapHtml).toContain('data-testid="map-zoom-in"');
    expect(mapHtml).toContain('data-testid="map-zoom-out"');
    expect(mapHtml).toContain('data-testid="map-zoom-reset"');
    expect(mapHtml).toContain('data-testid="map-view-list"');
    expect(mapHtml).not.toContain('data-testid="quick-start-arena"');
    for (const s of STADIUMS_CONFIG) {
      expect(mapHtml).toContain(`data-testid="stadium-card-${s.id}"`);
    }
  });
});
