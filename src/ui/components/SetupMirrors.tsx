import { DISTANCE_ORDER, DISTANCES_CONFIG } from '../../config/distances';
import { STADIUMS_CONFIG } from '../../config/stadiums';
import { TRACK_PRESETS } from '../../config/tracks';
import { t } from '../../i18n';
import { useGameStore } from '../../store/gameStore';
import type { CameraPreference, DistanceId, SkaterCategory } from '../../types/domain';
import { cameraForDistance } from '../race/cameraOptions';

import type { RaceSetupModalProps } from './RaceSetupModal';
type Props = Pick<
  RaceSetupModalProps,
  | 'customInput'
  | 'isCustomInputInvalid'
  | 'onSelectTrackPreset'
  | 'onCustomInputChange'
  | 'onCustomInputBlur'
>;
const PRESET_VALUES = new Set(TRACK_PRESETS.map((p) => p.lengthM));

/** Native form mirrors share state and validation with the setup tiles. */
export function SetupMirrors({
  customInput,
  isCustomInputInvalid,
  onSelectTrackPreset: handleTrackPresetChange,
  onCustomInputChange: handleCustomInputChange,
  onCustomInputBlur: handleCustomInputBlur,
}: Props) {
  const career = useGameStore((s) => s.career);
  const selectStadium = useGameStore((s) => s.selectStadium);
  const selectDistance = useGameStore((s) => s.selectDistance);
  const setCategory = useGameStore((s) => s.setCategory);
  const setCameraPref = useGameStore((s) => s.setCameraPref);

  const lang = career.lang;
  const presetSelectValue = PRESET_VALUES.has(career.selectedTrackLengthM)
    ? String(career.selectedTrackLengthM)
    : 'custom';

  return (
    <div className="setup-mirrors" aria-hidden="true">
      <label className="sr-only" htmlFor="select-stadium">
        {t(lang, 'quickSetup.stadium')}
      </label>
      <select
        id="select-stadium"
        data-testid="select-stadium"
        className="sr-only"
        tabIndex={-1}
        value={career.selectedStadiumId}
        onChange={(e) => selectStadium(e.target.value)}
      >
        {STADIUMS_CONFIG.map((s) => {
          const unlocked = career.unlockedStadiumIds.includes(s.id);
          return (
            <option key={s.id} value={s.id} disabled={!unlocked}>
              {t(lang, s.cityKey)} — {t(lang, s.nameKey)} ({s.lapLengthM}
              {t(lang, 'common.metersShort')}){unlocked ? '' : ` — ${t(lang, 'common.locked')}`}
            </option>
          );
        })}
      </select>

      <label className="sr-only" htmlFor="select-distance">
        {t(lang, 'quickSetup.distance')}
      </label>
      <select
        id="select-distance"
        data-testid="select-distance"
        className="sr-only"
        tabIndex={-1}
        value={career.selectedDistanceId}
        onChange={(e) => selectDistance(e.target.value as DistanceId)}
      >
        {DISTANCE_ORDER.map((id) => (
          <option key={id} value={id}>
            {t(lang, DISTANCES_CONFIG[id].nameKey)}
          </option>
        ))}
      </select>

      <label className="sr-only" htmlFor="select-category">
        {t(lang, 'quickSetup.category')}
      </label>
      <select
        id="select-category"
        data-testid="select-category"
        className="sr-only"
        tabIndex={-1}
        value={career.category}
        onChange={(e) => setCategory(e.target.value as SkaterCategory)}
      >
        <option value="men">{t(lang, 'common.men')}</option>
        <option value="women">{t(lang, 'common.women')}</option>
      </select>

      <label className="sr-only" htmlFor="select-track-length">
        {t(lang, 'quickSetup.trackLength')}
      </label>
      <select
        id="select-track-length"
        data-testid="select-track-length"
        className="sr-only"
        tabIndex={-1}
        value={presetSelectValue}
        onChange={(e) =>
          handleTrackPresetChange(e.target.value === 'custom' ? 'custom' : Number(e.target.value))
        }
      >
        {TRACK_PRESETS.map((preset) => (
          <option key={preset.id} value={String(preset.lengthM)}>
            {t(lang, preset.labelKey)}
          </option>
        ))}
        <option value="custom">{t(lang, 'quickSetup.customOption')}</option>
      </select>

      <label className="sr-only" htmlFor="input-custom-track-length">
        {t(lang, 'quickSetup.customLengthLabel')}
      </label>
      <input
        id="input-custom-track-length"
        data-testid="input-custom-track-length"
        className="sr-only"
        tabIndex={-1}
        type="number"
        min={333}
        max={500}
        step={1}
        aria-invalid={isCustomInputInvalid ? 'true' : undefined}
        aria-describedby={isCustomInputInvalid ? 'track-length-error' : undefined}
        value={customInput}
        onChange={(e) => handleCustomInputChange(e.target.value)}
        onBlur={handleCustomInputBlur}
      />

      <label className="sr-only" htmlFor="select-camera-mode">
        {t(lang, 'quickSetup.camera')}
      </label>
      <select
        id="select-camera-mode"
        data-testid="select-camera-mode"
        className="sr-only"
        tabIndex={-1}
        value={cameraForDistance(career.selectedDistanceId, career.cameraPref)}
        onChange={(e) => setCameraPref(e.target.value as CameraPreference)}
      >
        <option value="auto">{t(lang, 'quickSetup.cameraAuto')}</option>
        <option value="ice_level">{t(lang, 'quickSetup.cameraIce')}</option>
        <option value="tv_oval">{t(lang, 'quickSetup.cameraTv')}</option>
        <option
          value="chase_cam"
          disabled={!DISTANCES_CONFIG[career.selectedDistanceId].supportsChaseCam}
        >
          {t(lang, 'quickSetup.cameraChase')}
        </option>
      </select>
    </div>
  );
}
