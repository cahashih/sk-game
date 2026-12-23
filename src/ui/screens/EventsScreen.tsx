import { Clock, Flame, Lock, Play, RefreshCw, Trophy, Users, WifiOff, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { soundEngine } from '../../audio/SoundEngine';
import { DISTANCES_CONFIG } from '../../config/distances';
import { compareEvskRanks, EVSK_RANKS } from '../../config/evsk';
import { getStadiumById } from '../../config/stadiums';
import { t, type SupportedLang } from '../../i18n';
import {
  backendClient,
  type EventDto,
  type EventLeaderboardResponse,
} from '../../sdk/backendClient';
import { useGameStore } from '../../store/gameStore';
import { applyArenaFallback, ART, arenaMediaUrl } from '../art';
import { EventConfirmModal } from '../components/EventConfirmModal';
import { ModalPortal } from '../components/ModalPortal';
import { ScreenFrame } from '../components/ScreenFrame';
import { formatRaceTime } from '../format';

export interface EventsScreenProps {
  onStartRace: () => void;
  onBack?: () => void;
  showBack?: boolean;
  onOpenCareer?: () => void;
  onOpenEvsk?: () => void;
}

type EventsTab = 'active' | 'upcoming' | 'results';

export function formatEventCountdown(
  targetMs: number,
  nowMs: number,
  lang: SupportedLang = 'ru'
): string {
  const diffSec = Math.max(0, Math.floor((targetMs - nowMs) / 1000));
  const d = Math.floor(diffSec / 86400);
  const h = Math.floor((diffSec % 86400) / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  const s = diffSec % 60;
  const units =
    lang === 'ru'
      ? { d: 'д', h: 'ч', m: 'м' }
      : lang === 'tr'
        ? { d: 'g', h: 'sa', m: 'dk' }
        : { d: 'd', h: 'h', m: 'm' };
  if (d > 0) return `${d}${units.d} ${h}${units.h}`;
  if (h > 0) return `${h}${units.h} ${String(m).padStart(2, '0')}${units.m}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function rhythmLabelKey(rhythm: EventDto['rhythm']): string {
  switch (rhythm) {
    case 'daily_24h':
      return 'events.rhythmDaily';
    case 'weekend_48h':
    case 'weekend_72h':
      return 'events.rhythmWeekend';
    case 'major_7d':
      return 'events.rhythmMajor';
  }
}

export function EventsScreen({
  onStartRace,
  onBack,
  showBack = true,
  onOpenCareer,
  onOpenEvsk,
}: EventsScreenProps) {
  const career = useGameStore((s) => s.career);
  const eventsCatalog = useGameStore((s) => s.eventsCatalog);
  const refreshEvents = useGameStore((s) => s.refreshEvents);
  const launchEventWarmup = useGameStore((s) => s.launchEventWarmup);
  const launchEventOfficial = useGameStore((s) => s.launchEventOfficial);

  const [tab, setTab] = useState<EventsTab>('active');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [confirmEvent, setConfirmEvent] = useState<EventDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [leaderboardData, setLeaderboardData] = useState<EventLeaderboardResponse | null>(null);
  const [lbLoading, setLbLoading] = useState(false);

  const lang = career.lang;

  useEffect(() => {
    void refreshEvents();
    const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [refreshEvents]);

  const activeTemplateIds = new Set((eventsCatalog?.active ?? []).map((e) => e.templateId));
  const rawUpcoming = eventsCatalog?.upcoming ?? [];
  const filteredUpcoming = rawUpcoming.filter((e) => !activeTemplateIds.has(e.templateId));
  const upcomingList = filteredUpcoming.length > 0 ? filteredUpcoming : rawUpcoming;

  const list: EventDto[] =
    tab === 'active'
      ? (eventsCatalog?.active ?? [])
      : tab === 'upcoming'
        ? upcomingList
        : (eventsCatalog?.finished ?? []);

  const handleWarmup = async (ev: EventDto) => {
    setBusy(true);
    try {
      await launchEventWarmup(ev);
      setConfirmEvent(null);
      onStartRace();
    } finally {
      setBusy(false);
    }
  };

  const handleOfficialStart = async (ev: EventDto) => {
    setBusy(true);
    try {
      const res = await launchEventOfficial(ev);
      if (res.ok) {
        setConfirmEvent(null);
        onStartRace();
      }
    } finally {
      setBusy(false);
    }
  };

  const openLeaderboard = async (ev: EventDto) => {
    setLbLoading(true);
    try {
      const data = await backendClient.fetchEventLeaderboard(ev.eventId);
      if (data) setLeaderboardData(data);
    } finally {
      setLbLoading(false);
    }
  };

  const handleRaceLeaderGhost = async () => {
    if (!leaderboardData || !leaderboardData.leaderGhost) return;
    await launchEventWarmup(leaderboardData.event);
    useGameStore.setState((s) => ({
      activeRaceSession: s.activeRaceSession
        ? { ...s.activeRaceSession, opponentGhost: leaderboardData.leaderGhost }
        : null,
    }));
    setLeaderboardData(null);
    onStartRace();
  };

  return (
    <ScreenFrame
      testId="events-screen"
      background={ART.backgrounds.hubDesktop}
      showBack={showBack}
      backgroundPosition="center"
      title={t(lang, 'events.title')}
      onBack={onBack ?? (() => {})}
      onOpenCareer={onOpenCareer ?? (() => {})}
      onOpenEvsk={onOpenEvsk ?? (() => {})}
      compactHud
      scroll
      bodyClassName="events-body"
      header={
        <div className="events-header-tabs" role="tablist" aria-label={t(lang, 'events.title')}>
          {(['active', 'upcoming', 'results'] as const).map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              data-testid={`events-tab-${id}`}
              className={`filter-pill${tab === id ? ' is-active' : ''}`}
              onClick={() => {
                soundEngine.unlock();
                soundEngine.playUiClick();
                setTab(id);
              }}
            >
              {t(lang, id === 'active' ? 'events.tabActive' : id === 'upcoming' ? 'events.tabUpcoming' : 'events.tabResults')}
            </button>
          ))}
          <button
            type="button"
            className="round-btn round-btn--sm"
            aria-label={t(lang, 'events.refresh')}
            title={t(lang, 'events.refresh')}
            onClick={() => {
              soundEngine.unlock();
              soundEngine.playUiClick();
              void refreshEvents();
            }}
          >
            <RefreshCw size={16} />
          </button>
        </div>
      }
    >
      {!eventsCatalog ? (
        <div className="panel events-empty" data-testid="events-offline-card">
          <WifiOff size={28} />
          <p>{t(lang, 'events.offlineMessage')}</p>
          <button
            type="button"
            className="gbtn gbtn--glass"
            onClick={() => void refreshEvents()}
          >
            <RefreshCw size={15} />
            {t(lang, 'events.refresh')}
          </button>
        </div>
      ) : list.length === 0 ? (
        <div className="panel events-empty">
          <Trophy size={28} />
          <p>{t(lang, 'events.emptyList')}</p>
        </div>
      ) : (
        <div className="events-grid">
          {list.map((ev) => {
            const stadium = getStadiumById(ev.stadiumId);
            const distCfg = DISTANCES_CONFIG[ev.distanceId];
            const rankOk =
              ev.minRank === 'none' || compareEvskRanks(career.currentRank, ev.minRank) >= 0;
            const attempted = Boolean(ev.myAttempt);
            const targetTs = tab === 'upcoming' ? ev.startsAt : ev.endsAt;

            return (
              <article
                key={ev.eventId}
                className={`panel event-card event-card--${ev.rhythm}`}
                data-testid={`event-card-${ev.templateId}`}
              >
                <div className="event-card__media">
                  <img
                    src={arenaMediaUrl(stadium.media.localPath)}
                    alt={t(lang, stadium.nameKey)}
                    width={640}
                    height={360}
                    decoding="async"
                    draggable={false}
                    onError={(e) => applyArenaFallback(e.currentTarget, stadium.media.fallbackSvgPath)}
                  />
                  <span className={`chip event-card__rhythm event-card__rhythm--${ev.rhythm}`}>
                    {t(lang, rhythmLabelKey(ev.rhythm))}
                  </span>
                  {tab !== 'results' && (
                    <span className="chip event-card__timer tabular-nums">
                      <Clock size={12} />
                      {formatEventCountdown(targetTs, nowMs, lang)}
                    </span>
                  )}
                </div>

                <div className="event-card__content">
                  <h3 className="event-card__title">{t(lang, ev.nameKey)}</h3>
                  <div className="event-card__meta">
                    <span>{t(lang, stadium.cityKey)}</span>
                    <span>•</span>
                    <span>{t(lang, distCfg.nameKey)}</span>
                    <span>•</span>
                    <span className="tabular-nums">
                      {ev.lapLengthM}{' '}
                      {t(lang, 'common.metersShort')}
                    </span>
                  </div>

                  <div className="event-card__chips">
                    <span className="chip tabular-nums">
                      <Users size={12} />
                      {ev.participantCount}
                    </span>
                    {ev.leaderTimeSec != null && (
                      <span className="chip chip--cyan tabular-nums">
                        <Trophy size={12} />
                        {formatRaceTime(ev.leaderTimeSec)}
                      </span>
                    )}
                    {ev.minRank !== 'none' && (
                      <span className={`chip ${rankOk ? '' : 'chip--red'}`}>
                        {!rankOk && <Lock size={12} />}
                        {t(lang, EVSK_RANKS[ev.minRank].shortKey)}+
                      </span>
                    )}
                    {attempted && (
                      <span className="chip chip--green">
                        {ev.myAttempt?.status === 'dq'
                          ? t(lang, 'race.dqShort')
                          : ev.myAttempt?.finishTimeSec != null
                            ? formatRaceTime(ev.myAttempt.finishTimeSec)
                            : t(lang, 'events.attemptUsed')}
                      </span>
                    )}
                  </div>

                  <div className="event-card__actions">
                    {tab === 'active' && !attempted && rankOk && (
                      <button
                        type="button"
                        className="gbtn gbtn--gold gbtn--sm"
                        data-testid={`btn-event-official-${ev.templateId}`}
                        onClick={() => {
                          soundEngine.unlock();
                          soundEngine.playUiClick();
                          setConfirmEvent(ev);
                        }}
                      >
                        <Play size={14} fill="currentColor" />
                        {t(lang, 'events.officialStartBtn')}
                      </button>
                    )}
                    {tab !== 'results' && (
                      <button
                        type="button"
                        className="gbtn gbtn--glass gbtn--sm"
                        data-testid={`btn-event-warmup-${ev.templateId}`}
                        disabled={busy}
                        onClick={() => void handleWarmup(ev)}
                      >
                        <Flame size={14} />
                        {t(lang, 'events.warmupBtn')}
                      </button>
                    )}
                    <button
                      type="button"
                      className="gbtn gbtn--glass gbtn--sm"
                      data-testid={`btn-event-lb-${ev.templateId}`}
                      disabled={lbLoading}
                      onClick={() => void openLeaderboard(ev)}
                    >
                      <Trophy size={14} />
                      {t(lang, 'events.leaderboardBtn')}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <EventConfirmModal
        event={confirmEvent}
        busy={busy}
        onConfirmStart={(ev) => void handleOfficialStart(ev)}
        onWarmupFirst={(ev) => void handleWarmup(ev)}
        onClose={() => setConfirmEvent(null)}
      />

      {leaderboardData && (
        <ModalPortal open onClose={() => setLeaderboardData(null)}>
          <div
            className="modal-layer"
            data-testid="event-leaderboard-modal"
            role="dialog"
            aria-modal="true"
            onClick={(e) => {
              if (e.target === e.currentTarget) setLeaderboardData(null);
            }}
          >
            <div className="panel event-lb-modal">
              <button
                type="button"
                className="round-btn round-btn--sm modal__close"
                aria-label={t(lang, 'common.close')}
                onClick={() => setLeaderboardData(null)}
              >
                <X strokeWidth={3} />
              </button>
              <h2 className="panel__title">{t(lang, leaderboardData.event.nameKey)}</h2>
              {leaderboardData.entries.length === 0 ? (
                <p className="events-empty__hint">{t(lang, 'events.noEntriesYet')}</p>
              ) : (
                <div className="event-lb-list">
                  {leaderboardData.entries.map((entry) => (
                    <div
                      key={entry.userId}
                      className={`event-lb-row${entry.isMe ? ' is-me' : ''}`}
                    >
                      <b className="tabular-nums">#{entry.rank}</b>
                      <span>{entry.playerName}</span>
                      <span className="tabular-nums">{formatRaceTime(entry.finishTimeSec)}</span>
                    </div>
                  ))}
                </div>
              )}
              {leaderboardData.leaderGhost && (
                <button
                  type="button"
                  className="gbtn gbtn--teal"
                  data-testid="btn-race-leader-ghost"
                  onClick={() => void handleRaceLeaderGhost()}
                >
                  <Flame size={16} />
                  {t(lang, 'events.raceLeaderGhost')}
                </button>
              )}
            </div>
          </div>
        </ModalPortal>
      )}
    </ScreenFrame>
  );
}
