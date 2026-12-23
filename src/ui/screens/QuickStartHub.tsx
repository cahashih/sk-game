import { heroPath, portraitPath } from '../../config/appearance';
import { useEquippedHeroSrc } from '../components/HeroPortrait';
import { HeroPuppetStage } from '../components/HeroPuppetStage';
import { Clock, Flame, HelpCircle, Play, SlidersHorizontal, Sparkles, Trophy, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { soundEngine } from '../../audio/SoundEngine';
import { DISTANCES_CONFIG } from '../../config/distances';
import { GEAR_SLOTS, getEquipmentById } from '../../config/equipment';
import { compareEvskRanks, EVSK_ORDER, EVSK_RANKS } from '../../config/evsk';
import { getStadiumById } from '../../config/stadiums';
import { clampTrackLength, isValidTrackLength } from '../../config/tracks';
import { t } from '../../i18n';
import { isHighFatigue } from '../../meta/careerLogic';
import type { EventDto } from '../../sdk/backendClient';
import { useGameStore } from '../../store/gameStore';
import type { GearSlot } from '../../types/domain';
import { applyArenaFallback, ART, arenaMediaUrl, heroMediaUrl } from '../art';
import { click } from '../click';
import { ArtIcon } from '../components/ArtIcon';
import { AthleteRatings, CampusHeader } from '../components/CampusHeader';
import { CampusScene } from '../components/CampusNavigation';
import { EventConfirmModal } from '../components/EventConfirmModal';
import { HowToPlayModal } from '../components/HowToPlayModal';
import { RaceSetupModal } from '../components/RaceSetupModal';
import { SetupMirrors } from '../components/SetupMirrors';
import { formatCentiseconds } from '../format';
import { warmRaceSelection } from '../race/prepareRace';
import { formatEventCountdown } from './EventsScreen';

export interface QuickStartHubProps {
  onStartRace: () => void;
  onOpenEvents?: () => void;
  onOpenStadiums: () => void;
  onOpenWorkshop: (slot?: GearSlot) => void;
  onOpenTraining?: () => void;
  onOpenCoaches?: () => void;
  onOpenEvsk?: () => void;
  onOpenCareer?: () => void;
  onOpenLeaderboards?: () => void;
  onOpenShop?: () => void;
  initialCustomTrackInput?: string;
}

function formatMetres(value: number, lang: 'ru' | 'en' | 'tr'): string {
  return `${value}\u00a0${t(lang, 'common.metersShort')}`;
}

export function QuickStartHub({
  onStartRace,
  onOpenEvents,
  onOpenStadiums,
  onOpenWorkshop,
  onOpenTraining,
  onOpenCoaches,
  onOpenEvsk,
  onOpenCareer,
  onOpenLeaderboards,
  initialCustomTrackInput,
}: QuickStartHubProps) {
  const career = useGameStore((s) => s.career);
  const activeGhost = useGameStore((s) => s.activeGhost);
  const eventsCatalog = useGameStore((s) => s.eventsCatalog);
  const onlineMatchmakingEnabled = useGameStore((s) => s.onlineMatchmakingEnabled);
  const onlinePlayersCount = useGameStore((s) => s.onlinePlayersCount);
  const setOnlineMatchmakingEnabled = useGameStore((s) => s.setOnlineMatchmakingEnabled);
  const refreshOnlineStatus = useGameStore((s) => s.refreshOnlineStatus);
  const selectTrackLength = useGameStore((s) => s.selectTrackLength);
  const setActiveGhost = useGameStore((s) => s.setActiveGhost);
  const startRegularRace = useGameStore((s) => s.startRegularRace);
  const launchEventWarmup = useGameStore((s) => s.launchEventWarmup);
  const launchEventOfficial = useGameStore((s) => s.launchEventOfficial);

  const [customInput, setCustomInput] = useState(
    initialCustomTrackInput ?? String(career.selectedTrackLengthM)
  );
  const [customTrackMode, setCustomTrackMode] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [howToOpen, setHowToOpen] = useState(false);
  const [startTab, setStartTab] = useState<'regular' | 'event'>('regular');
  const [confirmEvent, setConfirmEvent] = useState<EventDto | null>(null);
  const [eventBusy, setEventBusy] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const closeSetup = useCallback(() => setSetupOpen(false), []);

  useEffect(() => {
    setCustomInput(String(career.selectedTrackLengthM));
  }, [career.selectedTrackLengthM]);

  useEffect(() => {
    const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
    void refreshOnlineStatus();
    const poll = window.setInterval(() => void refreshOnlineStatus(), 10_000);
    return () => {
      window.clearInterval(tick);
      window.clearInterval(poll);
    };
  }, [refreshOnlineStatus]);

  const lang = career.lang;
  const stadium = getStadiumById(career.selectedStadiumId);
  const {
    selectedDistanceId,
    category,
    equippedGear: { suit },
  } = career;
  useEffect(() => {
    warmRaceSelection(stadium, selectedDistanceId, category, suit);
  }, [stadium, selectedDistanceId, category, suit]);
  const distCfg = DISTANCES_CONFIG[career.selectedDistanceId];
  const trackLengthM = Math.round(career.selectedTrackLengthM);
  const highFatigue = isHighFatigue(career.fatigue);
  const isExhibition = !distCfg.officialEvskCategories.includes(career.category);
  const portrait = heroMediaUrl(portraitPath(category, career.faces?.[category], 'race'));
  const heroBase = heroPath(category, career.faces?.[category]);
  const { src: hero, tinted: heroTinted } = useEquippedHeroSrc(heroBase, career.equippedGear);

  const activeEvents = eventsCatalog?.active ?? [];
  const isRankEligible = (ev: EventDto) =>
    ev.minRank === 'none' || compareEvskRanks(career.currentRank, ev.minRank) >= 0;
  const featuredEvent =
    activeEvents.find((e) => isRankEligible(e) && !e.myAttempt) ??
    activeEvents.find((e) => isRankEligible(e)) ??
    activeEvents[0] ??
    eventsCatalog?.upcoming?.[0] ??
    null;
  const featuredIsActive = Boolean(featuredEvent && activeEvents.some((e) => e.eventId === featuredEvent.eventId));
  const featuredCanStartOfficial = Boolean(
    featuredEvent && featuredIsActive && !featuredEvent.myAttempt && isRankEligible(featuredEvent)
  );
  const featuredStadium = featuredEvent ? getStadiumById(featuredEvent.stadiumId) : stadium;
  const hasAvailableEventAttempt = Boolean(
    activeEvents.some((e) => isRankEligible(e) && !e.myAttempt) ||
      (eventsCatalog?.pendingAwards?.length ?? 0) > 0
  );

  // EVSK progress bar under hero
  const rankIdx = Math.max(0, EVSK_ORDER.indexOf(career.currentRank));
  const nextRankId = rankIdx < EVSK_ORDER.length - 1 ? EVSK_ORDER[rankIdx + 1] : null;
  const curRankMeta = EVSK_RANKS[career.currentRank] ?? EVSK_RANKS.none;
  const nextRankMeta = nextRankId ? EVSK_RANKS[nextRankId] : null;
  const evskPct = Math.round((rankIdx / Math.max(1, EVSK_ORDER.length - 1)) * 100);

  const handleTrackPresetChange = (val: string | number | 'custom') => {
    soundEngine.unlock();
    soundEngine.playUiClick();
    if (val === 'custom') {
      setCustomTrackMode(true);
      const parsed = Number(customInput);
      if (isValidTrackLength(parsed)) {
        selectTrackLength(parsed);
      }
      return;
    }
    setCustomTrackMode(false);
    const num = Number(val);
    if (isValidTrackLength(num)) {
      selectTrackLength(num);
      setCustomInput(String(num));
    }
  };

  const trimmedCustom = customInput.trim();
  const parsedCustom = Number(trimmedCustom);
  const isCustomInputInvalid = trimmedCustom !== '' && !isValidTrackLength(parsedCustom);

  const handleCustomInputChange = (raw: string) => {
    setCustomInput(raw);
    const trimmed = raw.trim();
    const num = Number(trimmed);
    if (trimmed !== '' && isValidTrackLength(num)) {
      selectTrackLength(Math.round(num));
    }
  };

  const handleCustomInputBlur = () => {
    const trimmed = customInput.trim();
    if (trimmed === '') {
      setCustomInput(String(career.selectedTrackLengthM));
      return;
    }
    const num = Number(trimmed);
    const nextLength = Number.isFinite(num)
      ? clampTrackLength(Math.round(num))
      : career.selectedTrackLengthM;
    selectTrackLength(nextLength);
    setCustomInput(String(nextLength));
  };

  const handleStart = () => {
    soundEngine.unlock();
    soundEngine.playUiConfirm();
    startRegularRace();
    setSetupOpen(false);
    onStartRace();
  };

  const handleEventWarmup = async (ev: EventDto) => {
    setEventBusy(true);
    try {
      await launchEventWarmup(ev);
      setConfirmEvent(null);
      onStartRace();
    } finally {
      setEventBusy(false);
    }
  };

  const handleEventOfficial = async (ev: EventDto) => {
    setEventBusy(true);
    try {
      const res = await launchEventOfficial(ev);
      if (res.ok) {
        setConfirmEvent(null);
        onStartRace();
      }
    } finally {
      setEventBusy(false);
    }
  };

  const openSetup = click(() => setSetupOpen(true));
  const changeStadium = () => {
    setSetupOpen(false);
    onOpenStadiums();
  };

  const summaryText = t(lang, 'hub.setupSummary', {
    city: t(lang, stadium.cityKey),
    stadium: t(lang, stadium.nameKey),
    distance: t(lang, distCfg.nameKey),
    oval: formatMetres(trackLengthM, lang),
    division: t(lang, career.category === 'men' ? 'common.men' : 'common.women'),
    ice: t(
      lang,
      `workshop.bend${stadium.iceHardness[0].toUpperCase()}${stadium.iceHardness.slice(1)}`
    ),
    bend: t(lang, `workshop.bend${career.bladeBend[0].toUpperCase()}${career.bladeBend.slice(1)}`),
    sharp: String(Math.round(career.bladeSharpnessPct)),
  });

  const form = {
    customInput,
    customTrackMode,
    isCustomInputInvalid,
    onSelectTrackPreset: handleTrackPresetChange,
    onCustomInputChange: handleCustomInputChange,
    onCustomInputBlur: handleCustomInputBlur,
  };
  const isFirstRace = Object.keys(career.personalBests).length === 0;

  return (
    <div className="hub" data-testid="quick-hub">
      <CampusScene />

      <div className="hub-hero" data-testid="hub-hero" aria-hidden="true">
        <img
          className="hub-hero__reflection"
          src={hero}
          alt=""
          draggable={false}
          decoding="async"
        />
        <HeroPuppetStage src={hero} equippedGear={career.equippedGear} tinted={heroTinted} />
      </div>

      {/* 4 equipped gear slots along left edge of hero stage */}
      <div className="hub-gear-rail" aria-label={t(lang, 'career.gearLoadout')}>
        {GEAR_SLOTS.map((slot) => {
          const itemId = career.equippedGear[slot];
          const item = getEquipmentById(itemId);
          const tier = item?.tier ?? 1;
          return (
            <button
              key={slot}
              type="button"
              className={`hub-gear-slot hub-gear-slot--t${tier}`}
              data-testid={`hub-gear-slot-${slot}`}
              aria-label={item ? t(lang, item.nameKey) : slot}
              title={item ? t(lang, item.nameKey) : slot}
              onClick={click(() => onOpenWorkshop(slot))}
            >
              <ArtIcon src={ART.gear(itemId)} alt="" className="hub-gear-slot__art" />
            </button>
          );
        })}
      </div>

      {/* Active event countdown chip on hero stage */}
      {featuredEvent && (
        <button
          type="button"
          className="hub-event-chip"
          data-testid="hub-event-chip"
          onClick={() => {
            soundEngine.unlock();
            soundEngine.playUiClick();
            setStartTab('event');
          }}
        >
          <Trophy size={13} />
          <span className="tabular-nums">
            {t(lang, 'hub.eventChipPrefix')}{' '}
            {formatEventCountdown(
              eventsCatalog?.active?.[0] ? featuredEvent.endsAt : featuredEvent.startsAt,
              nowMs,
              lang
            )}
          </span>
        </button>
      )}

      {/* EVSK progress bar beneath hero */}
      <button
        type="button"
        className="hub-evsk-bar"
        data-testid="hub-evsk-progress"
        onClick={click(onOpenEvsk ?? onOpenCareer ?? onOpenStadiums)}
      >
        <ArtIcon src={ART.evskShield(curRankMeta.id)} alt="" className="hub-evsk-bar__shield" />
        <span className="hub-evsk-bar__track">
          <i className="hub-evsk-bar__fill" style={{ width: `${Math.max(8, evskPct)}%` }} />
        </span>
        <span className="hub-evsk-bar__label">
          {nextRankMeta ? t(lang, nextRankMeta.shortKey) : t(lang, curRankMeta.shortKey)}
        </span>
      </button>

      <CampusHeader
        {...{ lang, portrait, onOpenCareer, onOpenEvsk, onOpenTraining }}
        onOpenLeaderboards={onOpenLeaderboards ?? onOpenStadiums}
        onOpenCoaches={onOpenCoaches ?? onOpenTraining ?? onOpenStadiums}
        onOpenHowToPlay={() => setHowToOpen(true)}
      />

      {activeGhost && (
        <div className="ghost-banner" data-testid="quick-ghost-banner">
          <Sparkles size={18} color="#22d3ee" />
          <span>
            {t(lang, 'quickSetup.ghostActive', {
              name: activeGhost.playerName,
              time: formatCentiseconds(activeGhost.finishTimeCs),
            })}
          </span>
          <button
            type="button"
            className="round-btn round-btn--sm"
            aria-label={t(lang, 'quickSetup.ghostClear')}
            onClick={click(() => setActiveGhost(null))}
          >
            <X strokeWidth={3} />
          </button>
        </div>
      )}

      <AthleteRatings />
      <div className="hub-flags">
        {isFirstRace && !highFatigue && (
          <button
            type="button"
            className="chip chip--cyan hub-first-tip"
            data-testid="hub-first-race-tip"
            onClick={click(() => setHowToOpen(true))}
          >
            <HelpCircle size={13} />
            {t(lang, 'hub.firstRaceTip')}
          </button>
        )}
        {isExhibition && (
          <span className="chip chip--amber" data-testid="hub-exhibition-flag">
            {t(lang, 'quickSetup.exhibitionHint')}
          </span>
        )}
        {highFatigue && (
          <button
            type="button"
            className="chip chip--red hub-fatigue-btn"
            data-testid="hub-fatigue-flag"
            onClick={click(() => (onOpenTraining ?? onOpenCoaches ?? onOpenStadiums)())}
          >
            {t(lang, 'training.fatigueActionBanner', { pct: Math.round(career.fatigue) })}
          </button>
        )}
      </div>

      <section className="hub-entry" aria-label={t(lang, 'nav.quick')}>
        <div className="hub-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={startTab === 'regular'}
            data-testid="hub-tab-regular"
            className={`hub-tab${startTab === 'regular' ? ' is-active' : ''}`}
            onClick={() => {
              soundEngine.unlock();
              soundEngine.playUiClick();
              setStartTab('regular');
            }}
          >
            {t(lang, 'hub.tabRegular')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={startTab === 'event'}
            data-testid="hub-tab-event"
            className={`hub-tab${startTab === 'event' ? ' is-active' : ''}`}
            onClick={() => {
              soundEngine.unlock();
              soundEngine.playUiClick();
              setStartTab('event');
            }}
          >
            {t(lang, 'hub.tabEvent')}
            {hasAvailableEventAttempt && <span className="hub-tab__dot" aria-hidden="true" />}
          </button>
        </div>

        {startTab === 'regular' ? (
          <>
            <button
              type="button"
              className="plaque"
              data-testid="btn-open-setup"
              aria-label={`${t(lang, 'quickSetup.title')}: ${t(lang, stadium.cityKey)}, ${t(lang, distCfg.nameKey)}`}
              title={t(lang, 'quickSetup.title')}
              onClick={openSetup}
            >
              <img
                key={stadium.id}
                src={arenaMediaUrl(stadium.media.localPath)}
                alt=""
                className="plaque__thumb"
                width={640}
                height={360}
                decoding="async"
                draggable={false}
                onError={(e) => applyArenaFallback(e.currentTarget, stadium.media.fallbackSvgPath)}
              />
              <span className="plaque__course">
                <span>{t(lang, stadium.cityKey)}</span>
                <strong>{t(lang, distCfg.nameKey)}</strong>
              </span>
              <span className="plaque__lap">
                {t(lang, 'hub.lapLength', { length: formatMetres(trackLengthM, lang) })}
              </span>
              <SlidersHorizontal aria-hidden="true" />
            </button>
            <button
              type="button"
              className={`hub-online-pill${onlineMatchmakingEnabled ? ' is-on' : ''}`}
              data-testid="hub-online-toggle"
              aria-pressed={onlineMatchmakingEnabled}
              onClick={() => {
                soundEngine.unlock();
                soundEngine.playUiClick();
                setOnlineMatchmakingEnabled(!onlineMatchmakingEnabled);
              }}
            >
              <i className="hub-online-pill__dot" aria-hidden="true" />
              <span>
                {t(lang, onlineMatchmakingEnabled ? 'online.modeOn' : 'online.modeOff')}
                {onlineMatchmakingEnabled && onlinePlayersCount > 0
                  ? ` · ${t(lang, 'online.playersOnline', { n: onlinePlayersCount })}`
                  : ''}
              </span>
            </button>
            <button
              type="button"
              className="start-cta"
              data-testid="btn-start-race"
              onClick={handleStart}
            >
              <Play aria-hidden="true" fill="currentColor" />
              <span data-testid="btn-quick-race">{t(lang, 'hub.start')}</span>
            </button>
          </>
        ) : (
          <div className="hub-event-panel" data-testid="hub-event-panel">
            {featuredEvent ? (
              <>
                <div className="plaque hub-event-preview">
                  <img
                    key={featuredStadium.id}
                    src={arenaMediaUrl(featuredStadium.media.localPath)}
                    alt=""
                    className="plaque__thumb"
                    width={640}
                    height={360}
                    decoding="async"
                    draggable={false}
                    onError={(e) =>
                      applyArenaFallback(e.currentTarget, featuredStadium.media.fallbackSvgPath)
                    }
                  />
                  <span className="plaque__course">
                    <span>{t(lang, featuredEvent.nameKey)}</span>
                    <strong>
                      {t(lang, DISTANCES_CONFIG[featuredEvent.distanceId].nameKey)} •{' '}
                      {featuredEvent.lapLengthM}
                      {t(lang, 'common.metersShort')}
                    </strong>
                  </span>
                  <span className="plaque__lap tabular-nums">
                    <Clock size={12} style={{ verticalAlign: 'middle', marginRight: 3 }} />
                    {formatEventCountdown(
                      eventsCatalog?.active?.[0] ? featuredEvent.endsAt : featuredEvent.startsAt,
                      nowMs,
                      lang
                    )}
                  </span>
                </div>
                <div className="hub-event-ctas">
                  <button
                    type="button"
                    className="gbtn gbtn--glass"
                    data-testid="btn-event-warmup"
                    disabled={eventBusy}
                    onClick={() => void handleEventWarmup(featuredEvent)}
                  >
                    <Flame size={16} />
                    {t(lang, 'events.warmupBtn')}
                  </button>
                  <button
                    type="button"
                    className="start-cta start-cta--gold"
                    data-testid="btn-event-start"
                    disabled={eventBusy}
                    onClick={() => {
                      soundEngine.unlock();
                      soundEngine.playUiClick();
                      if (featuredCanStartOfficial) {
                        setConfirmEvent(featuredEvent);
                      } else {
                        onOpenEvents?.();
                      }
                    }}
                  >
                    <Trophy size={18} />
                    <span>
                      {featuredCanStartOfficial
                        ? t(lang, 'events.officialStartBtn')
                        : t(lang, 'events.openCalendar')}
                    </span>
                  </button>
                </div>
              </>
            ) : (
              <div className="hub-event-ctas">
                <button
                  type="button"
                  className="start-cta start-cta--gold"
                  data-testid="btn-event-start"
                  onClick={click(onOpenEvents ?? onOpenLeaderboards ?? onOpenStadiums)}
                >
                  <Trophy size={18} />
                  <span>{t(lang, 'events.openCalendar')}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      <span className="sr-only" data-testid="quick-setup-summary">
        {summaryText}
      </span>

      <SetupMirrors {...form} />
      <RaceSetupModal
        open={setupOpen}
        onClose={closeSetup}
        onStart={handleStart}
        onChangeStadium={changeStadium}
        {...form}
      />
      <EventConfirmModal
        event={confirmEvent}
        busy={eventBusy}
        onConfirmStart={(ev) => void handleEventOfficial(ev)}
        onWarmupFirst={(ev) => void handleEventWarmup(ev)}
        onClose={() => setConfirmEvent(null)}
      />
      <HowToPlayModal open={howToOpen} lang={lang} onClose={() => setHowToOpen(false)} />
    </div>
  );
}
