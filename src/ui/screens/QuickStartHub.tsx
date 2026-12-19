import { heroPath, portraitPath } from '../../config/appearance';
import { useEquippedHeroSrc } from '../components/HeroPortrait';
import { MapPin, Play, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { soundEngine } from '../../audio/SoundEngine';
import { DISTANCES_CONFIG } from '../../config/distances';
import { getStadiumById } from '../../config/stadiums';
import { clampTrackLength, isValidTrackLength } from '../../config/tracks';
import { t } from '../../i18n';
import { isHighFatigue } from '../../meta/careerLogic';
import { useGameStore } from '../../store/gameStore';
import { click } from '../click';
import { CampusHeader, AthleteRatings } from '../components/CampusHeader';
import { CampusDock, CampusScene, type DockKey } from '../components/CampusNavigation';
import { RaceSetupModal } from '../components/RaceSetupModal';
import { SetupMirrors } from '../components/SetupMirrors';
import { formatCentiseconds } from '../format';
import { warmRaceSelection } from '../race/prepareRace';

export interface QuickStartHubProps {
  onStartRace: () => void;
  onOpenStadiums: () => void;
  onOpenWorkshop: () => void;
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
  onOpenStadiums,
  onOpenWorkshop,
  onOpenTraining,
  onOpenCoaches,
  onOpenEvsk,
  onOpenCareer,
  onOpenLeaderboards,
  onOpenShop,
  initialCustomTrackInput,
}: QuickStartHubProps) {
  const career = useGameStore((s) => s.career);
  const activeGhost = useGameStore((s) => s.activeGhost);
  const selectTrackLength = useGameStore((s) => s.selectTrackLength);
  const setActiveGhost = useGameStore((s) => s.setActiveGhost);

  const [customInput, setCustomInput] = useState(
    initialCustomTrackInput ?? String(career.selectedTrackLengthM)
  );
  const [setupOpen, setSetupOpen] = useState(false);
  // Keep the dialog's focus trap mounted while the selected event changes.
  const closeSetup = useCallback(() => setSetupOpen(false), []);

  useEffect(() => {
    setCustomInput(String(career.selectedTrackLengthM));
  }, [career.selectedTrackLengthM]);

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
  const portrait = portraitPath(category, career.faces?.[category], 'race');
  const heroBase = heroPath(category, career.faces?.[category]);
  const { src: hero, tinted: heroTinted } = useEquippedHeroSrc(heroBase, career.equippedGear);

  const handleTrackPresetChange = (val: string | number | 'custom') => {
    soundEngine.unlock();
    soundEngine.playUiClick();
    if (val === 'custom') {
      const parsed = Number(customInput);
      if (isValidTrackLength(parsed)) {
        selectTrackLength(parsed);
      }
      return;
    }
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
    setSetupOpen(false);
    onStartRace();
  };

  const openSetup = click(() => setSetupOpen(true));
  const changeStadium = () => {
    setSetupOpen(false);
    onOpenStadiums();
  };

  const dockTargets: Record<DockKey, () => void> = {
    gear: onOpenWorkshop,
    coach: onOpenCoaches ?? onOpenStadiums,
    map: onOpenStadiums,
    awards: onOpenEvsk ?? onOpenStadiums,
    camps: onOpenTraining ?? onOpenWorkshop,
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
    isCustomInputInvalid,
    onSelectTrackPreset: handleTrackPresetChange,
    onCustomInputChange: handleCustomInputChange,
    onCustomInputBlur: handleCustomInputBlur,
  };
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
        <img
          className="hub-hero__img"
          data-testid="hub-hero-img"
          data-gear-suit={career.equippedGear.suit}
          data-gear-boots={career.equippedGear.boots}
          data-gear-blades={career.equippedGear.blades}
          data-gear-visor={career.equippedGear.visor}
          data-gear-tinted={String(heroTinted)}
          src={hero}
          alt=""
          draggable={false}
          decoding="async"
        />
      </div>
      <CampusHeader
        {...{ lang, portrait, onOpenCareer, onOpenEvsk }}
        onOpenLeaderboards={onOpenLeaderboards ?? onOpenStadiums}
        onOpenShop={onOpenShop ?? onOpenStadiums}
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
        {isExhibition && (
          <span className="chip chip--amber" data-testid="hub-exhibition-flag">
            {t(lang, 'quickSetup.exhibitionHint')}
          </span>
        )}
        {highFatigue && (
          <span className="chip chip--red" data-testid="hub-fatigue-flag">
            {t(lang, 'training.fatigueWarning', { pct: Math.round(career.fatigue) })}
          </span>
        )}
      </div>

      <CampusDock {...{ lang, dockTargets }} />

      <section className="hub-entry" aria-label={t(lang, 'nav.quick')}>
        <button
          type="button"
          className="plaque"
          data-testid="btn-open-setup"
          aria-label={`${t(lang, 'quickSetup.title')}: ${t(lang, stadium.cityKey)}, ${t(lang, distCfg.nameKey)}`}
          title={t(lang, 'quickSetup.title')}
          onClick={openSetup}
        >
          <MapPin aria-hidden="true" />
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
          className="start-cta"
          data-testid="btn-start-race"
          onClick={handleStart}
        >
          <Play aria-hidden="true" fill="currentColor" />
          <span data-testid="btn-quick-race">{t(lang, 'hub.start')}</span>
        </button>
      </section>

      {/* Screen-reader summary of the current quick race setup */}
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
    </div>
  );
}
