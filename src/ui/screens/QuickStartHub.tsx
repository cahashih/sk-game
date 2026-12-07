import { useEffect, useState } from 'react';
import { Flag, Gauge, Play, Sparkles, UserCheck, Volume2, X } from 'lucide-react';
import { getCoachById } from '../../config/coaches';
import { DISTANCE_ORDER, DISTANCES_CONFIG } from '../../config/distances';
import { getStadiumById, STADIUMS_CONFIG } from '../../config/stadiums';
import { clampTrackLength, isValidTrackLength, TRACK_PRESETS } from '../../config/tracks';
import { computeDistanceRaceLayout, computeTrackGeometry } from '../../engine/trackGeometry';
import { soundEngine } from '../../audio/SoundEngine';
import { t } from '../../i18n';
import { isBladeBendMatched, isHighFatigue } from '../../meta/careerLogic';
import { useGameStore } from '../../store/gameStore';
import type { CameraPreference, DistanceId, SkaterCategory } from '../../types/domain';
import { formatCentiseconds } from '../format';

export interface QuickStartHubProps {
  onStartRace: () => void;
  onOpenStadiums: () => void;
  onOpenWorkshop: () => void;
  initialCustomTrackInput?: string;
}

const PRESET_VALUES = new Set(TRACK_PRESETS.map((p) => p.lengthM));

export function QuickStartHub({
  onStartRace,
  onOpenStadiums,
  onOpenWorkshop,
  initialCustomTrackInput,
}: QuickStartHubProps) {
  const career = useGameStore((s) => s.career);
  const activeGhost = useGameStore((s) => s.activeGhost);
  const selectStadium = useGameStore((s) => s.selectStadium);
  const selectDistance = useGameStore((s) => s.selectDistance);
  const setCategory = useGameStore((s) => s.setCategory);
  const selectTrackLength = useGameStore((s) => s.selectTrackLength);
  const setCameraPref = useGameStore((s) => s.setCameraPref);
  const setActiveGhost = useGameStore((s) => s.setActiveGhost);

  const [customInput, setCustomInput] = useState(
    initialCustomTrackInput ?? String(career.selectedTrackLengthM)
  );
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setCustomInput(String(career.selectedTrackLengthM));
  }, [career.selectedTrackLengthM]);

  useEffect(() => {
    setImgFailed(false);
  }, [career.selectedStadiumId]);

  const lang = career.lang;
  const stadium = getStadiumById(career.selectedStadiumId);
  const distCfg = DISTANCES_CONFIG[career.selectedDistanceId];
  const geometry = computeTrackGeometry(career.selectedTrackLengthM);
  const layout = computeDistanceRaceLayout(geometry, career.selectedDistanceId, career.category);
  const coach = getCoachById(career.activeCoachId);
  const bendMatched = isBladeBendMatched(career.bladeBend, stadium);
  const highFatigue = isHighFatigue(career.fatigue);

  const presetSelectValue = PRESET_VALUES.has(career.selectedTrackLengthM)
    ? String(career.selectedTrackLengthM)
    : 'custom';

  const handleTrackPresetChange = (val: string) => {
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
  const isCustomInputInvalid =
    trimmedCustom !== '' && !isValidTrackLength(parsedCustom);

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

  return (
    <div className="page-container">
      {activeGhost && (
        <div
          className="glass-card"
          data-testid="quick-ghost-banner"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            flexWrap: 'wrap',
            borderColor: '#22d3ee',
            background: 'rgba(8, 47, 73, 0.78)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 800, fontSize: '13px' }}>
            <Sparkles size={16} color="#22d3ee" />
            <span>
              {t(lang, 'quickSetup.ghostActive', {
                name: activeGhost.playerName,
                time: formatCentiseconds(activeGhost.finishTimeCs),
              })}
            </span>
          </div>
          <button
            type="button"
            className="btn-ghost"
            onClick={() => setActiveGhost(null)}
          >
            <X size={14} />
            {t(lang, 'quickSetup.ghostClear')}
          </button>
        </div>
      )}

      <div className="grid-2">
        <section className="glass-card quick-setup-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div>
            <h1 className="quick-setup-title" style={{ margin: 0, fontSize: '20px', fontWeight: 800 }}>
              {t(lang, 'quickSetup.title')}
            </h1>
            <p className="quick-setup-subtitle" style={{ margin: '4px 0 0', fontSize: '12px', color: '#94a3b8' }}>
              {t(lang, 'quickSetup.subtitle')}
            </p>
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="select-stadium">
              {t(lang, 'quickSetup.stadium')}
            </label>
            <select
              id="select-stadium"
              data-testid="select-stadium"
              className="ice-select"
              value={career.selectedStadiumId}
              onChange={(e) => {
                soundEngine.unlock();
                soundEngine.playUiClick();
                selectStadium(e.target.value);
              }}
            >
              {STADIUMS_CONFIG.map((s) => {
                const unlocked = career.unlockedStadiumIds.includes(s.id);
                return (
                  <option key={s.id} value={s.id} disabled={!unlocked}>
                    {t(lang, s.nameKey)} ({s.lapLengthM}m){unlocked ? '' : ` — ${t(lang, 'common.locked')}`}
                  </option>
                );
              })}
            </select>
          </div>

          <div className="quick-pair-row" style={{ gap: '10px' }}>
            <div className="field-group">
              <label className="field-label" htmlFor="select-distance">
                {t(lang, 'quickSetup.distance')}
              </label>
              <select
                id="select-distance"
                data-testid="select-distance"
                className="ice-select"
                value={career.selectedDistanceId}
                onChange={(e) => {
                  soundEngine.unlock();
                  soundEngine.playUiClick();
                  selectDistance(e.target.value as DistanceId);
                }}
              >
                {DISTANCE_ORDER.map((id) => (
                  <option key={id} value={id}>
                    {t(lang, DISTANCES_CONFIG[id].nameKey)}
                  </option>
                ))}
              </select>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="select-category">
                {t(lang, 'quickSetup.category')}
              </label>
              <select
                id="select-category"
                data-testid="select-category"
                className="ice-select"
                value={career.category}
                onChange={(e) => {
                  soundEngine.unlock();
                  soundEngine.playUiClick();
                  setCategory(e.target.value as SkaterCategory);
                }}
              >
                <option value="men">{t(lang, 'common.men')}</option>
                <option value="women">{t(lang, 'common.women')}</option>
              </select>
            </div>
          </div>

          <div className="quick-pair-row" style={{ gap: '10px' }}>
            <div className="field-group">
              <label className="field-label" htmlFor="select-track-length">
                {t(lang, 'quickSetup.trackLength')}
              </label>
              <select
                id="select-track-length"
                data-testid="select-track-length"
                className="ice-select"
                value={presetSelectValue}
                onChange={(e) => handleTrackPresetChange(e.target.value)}
              >
                {TRACK_PRESETS.map((preset) => (
                  <option key={preset.id} value={String(preset.lengthM)}>
                    {t(lang, preset.labelKey)}
                  </option>
                ))}
                <option value="custom">{t(lang, 'quickSetup.customOption')}</option>
              </select>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="input-custom-track-length">
                {t(lang, 'quickSetup.customLengthLabel')}
              </label>
              <input
                id="input-custom-track-length"
                data-testid="input-custom-track-length"
                className="ice-input tabular-nums"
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
              {isCustomInputInvalid && (
                <div
                  id="track-length-error"
                  data-testid="track-length-error"
                  role="alert"
                  style={{
                    marginTop: '4px',
                    fontSize: '11px',
                    fontWeight: 700,
                    color: '#fca5a5',
                  }}
                >
                  {t(lang, 'errors.invalid_track_length')}
                </div>
              )}
            </div>
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="select-camera-mode">
              {t(lang, 'quickSetup.camera')}
            </label>
            <select
              id="select-camera-mode"
              data-testid="select-camera-mode"
              className="ice-select"
              value={career.cameraPref}
              onChange={(e) => {
                soundEngine.unlock();
                soundEngine.playUiClick();
                setCameraPref(e.target.value as CameraPreference);
              }}
            >
              <option value="auto">{t(lang, 'quickSetup.cameraAuto')}</option>
              <option value="tv_oval">{t(lang, 'quickSetup.cameraTv')}</option>
              <option value="chase_cam">{t(lang, 'quickSetup.cameraChase')}</option>
            </select>
          </div>

          <p style={{ margin: 0, fontSize: '12px', color: '#cbd5e1', lineHeight: 1.4 }}>
            {t(lang, distCfg.descKey)}
          </p>

          {!distCfg.officialEvskCategories.includes(career.category) && (
            <div
              className="badge-pill"
              style={{
                background: 'rgba(245, 158, 11, 0.16)',
                border: '1px solid rgba(245, 158, 11, 0.45)',
                color: '#fde68a',
                alignSelf: 'flex-start',
              }}
            >
              {t(lang, 'quickSetup.exhibitionHint')}
            </div>
          )}

          {highFatigue && (
            <div
              className="badge-pill"
              style={{
                background: 'rgba(239, 68, 68, 0.18)',
                border: '1px solid rgba(239, 68, 68, 0.55)',
                color: '#fecaca',
                alignSelf: 'flex-start',
              }}
            >
              {t(lang, 'training.fatigueWarning', { pct: Math.round(career.fatigue) })}
            </div>
          )}

          <button
            type="button"
            data-testid="btn-start-race"
            className="btn-primary quick-start-btn"
            style={{ width: '100%', padding: '13px 18px', fontSize: '16px', marginTop: '4px' }}
            onClick={() => {
              soundEngine.unlock();
              soundEngine.playUiConfirm();
              onStartRace();
            }}
          >
            <Play size={18} />
            <span>{t(lang, 'quickSetup.startRace')}</span>
          </button>
        </section>

        <aside className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div
            style={{
              position: 'relative',
              width: '100%',
              height: '170px',
              borderRadius: '10px',
              overflow: 'hidden',
              border: '1px solid rgba(56, 189, 248, 0.25)',
              backgroundColor: '#091426',
            }}
          >
            <img
              src={imgFailed ? stadium.media.fallbackSvgPath : stadium.media.localPath}
              alt={t(lang, stadium.nameKey)}
              draggable={false}
              onError={() => {
                if (!imgFailed) setImgFailed(true);
              }}
              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
            />
            <div
              style={{
                position: 'absolute',
                inset: 'auto 0 0 0',
                padding: '10px',
                background: 'linear-gradient(transparent, rgba(2, 6, 23, 0.92))',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-end',
                gap: '8px',
              }}
            >
              <div>
                <div style={{ fontWeight: 800, fontSize: '15px' }}>{t(lang, stadium.nameKey)}</div>
                <div style={{ fontSize: '12px', color: '#cbd5e1' }}>
                  {t(lang, stadium.cityKey)}, {t(lang, stadium.countryKey)} •{' '}
                  {stadium.indoor ? t(lang, 'common.indoor') : t(lang, 'common.outdoor')}
                </div>
              </div>
              <span
                className="badge-pill"
                style={{
                  background: stadium.hasElectronicTiming ? 'rgba(34, 197, 94, 0.2)' : 'rgba(245, 158, 11, 0.2)',
                  border: `1px solid ${stadium.hasElectronicTiming ? '#4ade80' : '#fbbf24'}`,
                  color: stadium.hasElectronicTiming ? '#bbf7d0' : '#fde68a',
                }}
              >
                {stadium.hasElectronicTiming
                  ? t(lang, 'stadiums.electronicTiming')
                  : t(lang, 'stadiums.manualTiming')}
              </span>
            </div>
          </div>

          <div style={{ fontSize: '11px', color: '#94a3b8' }}>
            {t(lang, 'stadiums.licenseCredit', {
              author: stadium.media.author,
              license: stadium.media.license,
            })}
          </div>

          <div className="grid-2" style={{ gap: '8px' }}>
            <div
              style={{
                padding: '9px',
                borderRadius: '10px',
                background: 'rgba(6, 13, 24, 0.65)',
                border: '1px solid rgba(148, 163, 184, 0.2)',
              }}
            >
              <div className="field-label" style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <Flag size={12} />
                {t(lang, 'quickSetup.customTrackHint', { length: Math.round(geometry.lapLengthM) })}
              </div>
              <div className="tabular-nums" style={{ fontSize: '13px', fontWeight: 700, marginTop: '4px' }}>
                {t(lang, 'quickSetup.lapsPreview', { laps: layout.exactLaps.toFixed(2) })}
              </div>
              <div className="tabular-nums" style={{ fontSize: '11px', color: '#94a3b8', marginTop: '2px' }}>
                R={geometry.innerCurveRadiusM.toFixed(1)}m • S={geometry.straightLengthM.toFixed(1)}m
              </div>
            </div>

            <div
              style={{
                padding: '9px',
                borderRadius: '10px',
                background: 'rgba(6, 13, 24, 0.65)',
                border: '1px solid rgba(148, 163, 184, 0.2)',
              }}
            >
              <div className="field-label" style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <Gauge size={12} />
                {t(lang, 'workshop.sharpness')}
              </div>
              <div className="tabular-nums" style={{ fontSize: '13px', fontWeight: 700, marginTop: '4px' }}>
                {Math.round(career.bladeSharpnessPct)}% •{' '}
                <span style={{ color: bendMatched ? '#4ade80' : '#fbbf24' }}>
                  {bendMatched
                    ? t(lang, 'workshop.matchedIce')
                    : t(lang, 'workshop.mismatchIce', {
                        bend: t(
                          lang,
                          `workshop.bend${stadium.iceHardness[0].toUpperCase()}${stadium.iceHardness.slice(1)}`
                        ),
                      })}
                </span>
              </div>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              padding: '9px',
              borderRadius: '10px',
              background: 'rgba(6, 13, 24, 0.65)',
              border: '1px solid rgba(148, 163, 184, 0.2)',
              fontSize: '12px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700 }}>
              <UserCheck size={14} color="#38bdf8" />
              <span>{t(lang, 'quickSetup.coachActive', { name: t(lang, coach.nameKey) })}</span>
            </div>
            <div style={{ display: 'flex', gap: '6px' }}>
              <button type="button" className="btn-ghost" onClick={onOpenStadiums}>
                {t(lang, 'nav.stadiums')}
              </button>
              <button type="button" className="btn-ghost" onClick={onOpenWorkshop}>
                {t(lang, 'nav.workshop')}
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: '#94a3b8' }}>
            <Volume2 size={13} color="#38bdf8" />
            <span>{t(lang, 'race.controlsHintDesktop')}</span>
          </div>
        </aside>
      </div>
    </div>
  );
}
