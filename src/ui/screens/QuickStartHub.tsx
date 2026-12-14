import { Play, Settings, Sparkles, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { soundEngine } from '../../audio/SoundEngine';
import { getCoachById } from '../../config/coaches';
import { DISTANCES_CONFIG } from '../../config/distances';
import { getStadiumById } from '../../config/stadiums';
import { clampTrackLength, isValidTrackLength } from '../../config/tracks';
import { t } from '../../i18n';
import { getEffectiveAthleteStats, isHighFatigue } from '../../meta/careerLogic';
import { useGameStore } from '../../store/gameStore';
import { ART } from '../art';
import { click } from '../click';
import { ArtIcon } from '../components/ArtIcon';
import { CampusDock, CampusScene, type DockKey } from '../components/CampusNavigation';
import {
  AvatarButton,
  CoinsPill,
  EnergyPill,
  LangButton,
  MuteButton,
  RankShieldButton,
} from '../components/HudBits';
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

function computePctRing(val: number): number {
  return Math.max(20, Math.min(99, Math.round(45 + val * 2.2)));
}

function bignum(value: number, lang: 'ru' | 'en' | 'tr'): string {
  return `${value}${t(lang, 'common.metersShort')}`;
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
  const coach = getCoachById(career.activeCoachId);
  const highFatigue = isHighFatigue(career.fatigue);
  const isExhibition = !distCfg.officialEvskCategories.includes(career.category);
  const effStats = getEffectiveAthleteStats(career);

  const speedPct = computePctRing((effStats.pushPower + effStats.explosiveStart) * 0.5);
  const staminaPct = computePctRing(effStats.lactateThreshold);
  const controlPct = computePctRing((effStats.curveTech + effStats.composure) * 0.5);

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
    oval: bignum(trackLengthM, lang),
    division: t(lang, career.category === 'men' ? 'common.men' : 'common.women'),
    ice: t(lang, `workshop.bend${stadium.iceHardness[0].toUpperCase()}${stadium.iceHardness.slice(1)}`),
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
      <CampusScene {...{ lang, dockTargets, handleStart }} />

      <div className="hub-panel-bg" aria-hidden="true" />

      {/* Floating HUD: avatar + resources on the left, round system buttons on the right */}
      <header className="hub-top">
        <AvatarButton caption={t(lang, 'nav.career')} onOpen={onOpenCareer} />
        <div className="res-strip">
          <CoinsPill />
          <RankShieldButton testId="hub-rank-shield" onOpen={onOpenEvsk} />
          <EnergyPill />
        </div>
        <div className="hub-rounds">
          <button
            type="button"
            className="round-btn round-btn--lb"
            data-testid="nav-leaderboards"
            aria-label={t(lang, 'nav.leaderboards')}
            title={t(lang, 'nav.leaderboards')}
            onClick={click(onOpenLeaderboards ?? onOpenStadiums)}
          >
            <ArtIcon src={ART.icon('trophy')} alt="" className="round-btn__art" />
            <span className="round-btn__text">{t(lang, 'nav.leaderboards')}</span>
          </button>
          <button
            type="button"
            className="round-btn round-btn--shop"
            data-testid="nav-shop"
            aria-label={t(lang, 'nav.shop')}
            title={t(lang, 'nav.shop')}
            onClick={click(onOpenShop ?? onOpenStadiums)}
          >
            <ArtIcon src={ART.icon('shop')} alt="" className="round-btn__art" />
            <span className="round-btn__text">{t(lang, 'nav.shop')}</span>
          </button>
          <LangButton />
          <MuteButton />
        </div>
      </header>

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

      {/* Stat rings over the mobile hero */}
      <div className="hub-rings" aria-hidden="true">
        {[
          { label: t(lang, 'quickSetup.statSpeed'), pct: speedPct },
          { label: t(lang, 'quickSetup.statStamina'), pct: staminaPct },
          { label: t(lang, 'quickSetup.statControl'), pct: controlPct },
        ].map((ring) => (
          <div key={ring.label} className="stat-ring">
            <svg viewBox="0 0 100 100" className="stat-ring__svg">
              <circle cx="50" cy="50" r="42" className="stat-ring__track" />
              <circle
                cx="50"
                cy="50"
                r="42"
                className="stat-ring__value"
                strokeDasharray={`${(ring.pct / 100) * 264} 264`}
              />
            </svg>
            <b className="stat-ring__num tabular-nums">{ring.pct}%</b>
            <span className="stat-ring__label">{ring.label}</span>
          </div>
        ))}
      </div>

      <CampusDock {...{ lang, dockTargets }} coachId={coach.id} />

      {/* Selected arena plaque: opens the race setup window */}
      <button
        type="button"
        className="pill plaque"
        data-testid="btn-open-setup"
        aria-label={`${t(lang, 'quickSetup.title')}: ${t(lang, stadium.cityKey)}, ${t(lang, distCfg.nameKey)}`}
        onClick={openSetup}
      >
        <ArtIcon src={ART.icon('map')} alt="" className="pill__art" />
        <span className="plaque__text plaque__text--d">
          {t(lang, stadium.cityKey)} • {t(lang, distCfg.nameKey)} • {bignum(trackLengthM, lang)}
        </span>
        <span className="plaque__text plaque__text--m">
          {t(lang, 'hub.eventLine', {
            city: t(lang, stadium.cityKey),
            distance:
              distCfg.id === 'mass_start' || distCfg.id === 'team_pursuit'
                ? t(lang, distCfg.nameKey)
                : bignum(Number(distCfg.id.replace('m', '')), lang),
          })}
        </span>
        <Settings className="plaque__gear" strokeWidth={2.8} aria-hidden="true" />
      </button>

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

      <button
        type="button"
        className="gbtn gbtn--green gbtn--xl start-cta"
        data-testid="btn-start-race"
        onClick={handleStart}
      >
        <Play fill="#fff" />
        <ArtIcon src={ART.icon('workshop')} alt="" className="gbtn__art" />
        <span data-testid="btn-quick-race">{t(lang, 'hub.start')}</span>
      </button>

      {/* Screen-reader summary of the current quick race setup */}
      <span className="sr-only" data-testid="quick-setup-summary">
        {summaryText}
      </span>

      <SetupMirrors {...form} />
      <RaceSetupModal
        open={setupOpen}
        onClose={() => setSetupOpen(false)}
        onStart={handleStart}
        onChangeStadium={changeStadium}
        {...form}
      />
    </div>
  );
}
