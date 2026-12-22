import { ChevronLeft, ChevronRight, Lock } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { soundEngine } from '../../audio/SoundEngine';
import { EVSK_RANKS, getStadiumEffectiveMaxRank } from '../../config/evsk';
import { MAP_STADIUMS } from '../../config/stadiums';
import { t } from '../../i18n';
import { useGameStore } from '../../store/gameStore';
import type { StadiumConfig } from '../../types/domain';
import { click } from '../click';

interface Props {
  focusedId: string;
  focusArena: (stadium: StadiumConfig) => void;
  mediaSrc: (stadium: StadiumConfig) => string;
  onFailed: (id: string) => void;
  filterIds?: ReadonlySet<string> | null;
}
export function ArenaRibbon({ focusedId, focusArena, mediaSrc, onFailed, filterIds }: Props) {
  const career = useGameStore((s) => s.career);
  const unlockStadium = useGameStore((s) => s.unlockStadium);
  const ribbonRef = useRef<HTMLDivElement | null>(null);

  const lang = career.lang;
  const items = filterIds ? MAP_STADIUMS.filter((s) => filterIds.has(s.id)) : MAP_STADIUMS;

  // Keep the selected arena's mini card in view horizontally without scrolling parent containers.
  useEffect(() => {
    const ribbon = ribbonRef.current;
    if (!ribbon) return;
    const active = ribbon.querySelector<HTMLElement>('[data-selected="true"]');
    if (!active) return;
    const targetLeft = active.offsetLeft - (ribbon.clientWidth - active.offsetWidth) / 2;
    ribbon.scrollLeft = Math.max(0, targetLeft);
  }, []);

  const scrollRibbon = (dir: -1 | 1) => {
    const ribbon = ribbonRef.current;
    if (!ribbon) return;
    ribbon.scrollBy({ left: dir * Math.max(240, ribbon.clientWidth * 0.6), behavior: 'smooth' });
  };

  return (
    <div className="arena-ribbon">
      <button
        type="button"
        className="round-btn round-btn--sm arena-ribbon__arrow"
        aria-label={t(lang, 'stadiums.scrollBack')}
        onClick={() => scrollRibbon(-1)}
      >
        <ChevronLeft strokeWidth={3} />
      </button>
      <div className="arena-ribbon__track" ref={ribbonRef}>
        {items.map((stadium) => {
          const unlocked = career.unlockedStadiumIds.includes(stadium.id);
          const selected = career.selectedStadiumId === stadium.id;
          const focused = focusedId === stadium.id;
          return (
            <article
              key={stadium.id}
              className={`mini-arena${selected ? ' is-selected' : ''}${focused ? ' is-focused' : ''}${
                unlocked ? '' : ' is-locked'
              }`}
              data-testid={`stadium-card-${stadium.id}`}
              data-selected={selected ? 'true' : 'false'}
            >
              <button
                type="button"
                className="mini-arena__main"
                aria-label={`${t(lang, stadium.cityKey)} — ${t(lang, stadium.nameKey)}`}
                onClick={click(() => focusArena(stadium))}
              >
                <span className="mini-arena__thumb">
                  <img
                    src={mediaSrc(stadium)}
                    alt={t(lang, stadium.nameKey)}
                    width={640}
                    height={360}
                    decoding="async"
                    draggable={false}
                    onError={() => onFailed(stadium.id)}
                  />
                  <span className="mini-arena__length tabular-nums">
                    {stadium.lapLengthM}{' '}
                    {t(lang, 'common.metersShort')}
                  </span>
                </span>
                <span className="mini-arena__text">
                  <span className="mini-arena__name">
                    {t(lang, stadium.cityKey)} • {t(lang, stadium.nameKey)}
                  </span>
                  <span className="mini-arena__meta tabular-nums">
                    {t(lang, 'stadiums.wind')}: {stadium.baseWindMs.toFixed(1)}{' '}
                    {t(lang, 'common.metersShort')}/{t(lang, 'common.secondsShort')}
                    {' · '}
                    {stadium.altitudeM} {t(lang, 'common.metersShort')}
                  </span>
                  <span
                    className="mini-arena__meta"
                    title={t(lang, 'stadiums.licenseCredit', {
                      author: stadium.media.author,
                      license: stadium.media.license,
                    })}
                  >
                    {t(
                      lang,
                      stadium.hasElectronicTiming
                        ? 'stadiums.electronicTimingShort'
                        : 'stadiums.manualTimingShort'
                    )}
                    {' · '}
                    {t(lang, EVSK_RANKS[getStadiumEffectiveMaxRank(stadium)].shortKey)}
                  </span>
                </span>
              </button>
              {unlocked ? (
                <button
                  type="button"
                  className={`mini-arena__action${selected ? ' is-on' : ''}`}
                  data-testid={`select-arena-${stadium.id}`}
                  aria-pressed={selected}
                  aria-label={selected ? t(lang, 'stadiums.selected') : t(lang, 'stadiums.select')}
                  title={selected ? t(lang, 'stadiums.selected') : t(lang, 'stadiums.select')}
                  onClick={click(() => {
                    focusArena(stadium);
                  })}
                >
                  {selected ? (
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        d="M4.5 12.5l5 5 10-11"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="3.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M7 4.5v15l12-7.5z" fill="currentColor" />
                    </svg>
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  className="mini-arena__action"
                  data-testid={`unlock-stadium-${stadium.id}`}
                  aria-label={t(lang, 'common.locked')}
                  title={t(lang, 'stadiums.unlock', { coins: stadium.unlockCostCoins })}
                  onClick={click(() => {
                    const res = unlockStadium(stadium.id);
                    if (res.ok) soundEngine.playUiConfirm();
                  })}
                >
                  <Lock strokeWidth={3} />
                </button>
              )}
            </article>
          );
        })}
      </div>
      <button
        type="button"
        className="round-btn round-btn--sm arena-ribbon__arrow"
        aria-label={t(lang, 'stadiums.scrollForward')}
        onClick={() => scrollRibbon(1)}
      >
        <ChevronRight strokeWidth={3} />
      </button>
    </div>
  );
}
