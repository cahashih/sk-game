import { Infinity as InfinityIcon, Play, Star, Timer, Users, Video, X, Zap } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { getCoachById } from '../../config/coaches';
import { DISTANCE_ORDER, DISTANCES_CONFIG } from '../../config/distances';
import { getStadiumById } from '../../config/stadiums';
import { TRACK_PRESETS } from '../../config/tracks';
import { computeDistanceRaceLayout, computeTrackGeometry } from '../../engine/trackGeometry';
import { t } from '../../i18n';
import { isBladeBendMatched, isHighFatigue } from '../../meta/careerLogic';
import { useGameStore } from '../../store/gameStore';
import type { CameraPreference, DistanceId, SkaterCategory } from '../../types/domain';
import { ART, GEAR_SLOT_ICON_PATH } from '../art';
import { click } from '../click';
import { ArtIcon } from '../components/ArtIcon';
import { distanceTileLabel } from '../labels';

export interface RaceSetupModalProps {
  open: boolean;
  onClose: () => void;
  /** start the race with the current setup. */
  onStart: () => void;
  /** leave for the arenas map. */
  onChangeStadium: () => void;
  customInput: string;
  isCustomInputInvalid: boolean;
  onSelectTrackPreset: (value: number | 'custom') => void;
  onCustomInputChange: (raw: string) => void;
  onCustomInputBlur: () => void;
}

const CAMERA_MODES: ReadonlyArray<{ id: CameraPreference; labelKey: string }> = [
  { id: 'auto', labelKey: 'quickSetup.cameraAutoShort' },
  { id: 'tv_oval', labelKey: 'quickSetup.cameraTvShort' },
  { id: 'chase_cam', labelKey: 'quickSetup.cameraChaseShort' },
];

function distanceTileIcon(id: DistanceId) {
  switch (id) {
    case '500m':
      return <Zap strokeWidth={2.6} />;
    case '1000m':
      return <Timer strokeWidth={2.6} />;
    case '1500m':
      return <Star strokeWidth={2.6} />;
    case '3000m':
      return <Timer strokeWidth={2.2} />;
    case '5000m':
      return <InfinityIcon strokeWidth={2.4} />;
    case '10000m':
      return <InfinityIcon strokeWidth={2.8} />;
    default:
      return <Users strokeWidth={2.6} />;
  }
}

/** Glossy race setup window (VISUAL_SPEC §4, screen 2). No native <select> is ever shown. */
export function RaceSetupModal({
  open,
  onClose,
  onStart,
  onChangeStadium,
  customInput,
  isCustomInputInvalid,
  onSelectTrackPreset,
  onCustomInputChange,
  onCustomInputBlur,
}: RaceSetupModalProps) {
  const career = useGameStore((s) => s.career);
  const selectDistance = useGameStore((s) => s.selectDistance);
  const setCategory = useGameStore((s) => s.setCategory);
  const setCameraPref = useGameStore((s) => s.setCameraPref);

  const lang = career.lang;
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const customInputRef = useRef<HTMLInputElement | null>(null);
  const [photoFailed, setPhotoFailed] = useState(false);

  const stadium = getStadiumById(career.selectedStadiumId);
  const distCfg = DISTANCES_CONFIG[career.selectedDistanceId];
  const geometry = computeTrackGeometry(career.selectedTrackLengthM);
  const layout = computeDistanceRaceLayout(geometry, career.selectedDistanceId, career.category);
  const coach = getCoachById(career.activeCoachId);
  const bendMatched = isBladeBendMatched(career.bladeBend, stadium);
  const highFatigue = isHighFatigue(career.fatigue);
  const isExhibition = !distCfg.officialEvskCategories.includes(career.category);
  const trackLengthM = Math.round(career.selectedTrackLengthM);
  const isCustomLength = !TRACK_PRESETS.some((preset) => preset.lengthM === trackLengthM);
  const showCustomField = isCustomLength || isCustomInputInvalid;
  const stadiumUnlocked = career.unlockedStadiumIds.includes(stadium.id);
  const photoSrc = photoFailed
    ? stadium.media.fallbackSvgPath
    : stadium.id === 'vologda_lokomotiv'
      ? './arenas/vologda_lokomotiv_art.webp'
      : stadium.media.localPath;

  // Focus the dialog on open, hand focus back on close, close on Escape / backdrop click.
  useEffect(() => {
    if (!open) return;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
      if (e.key !== 'Tab' || !dialogRef.current) return;
      const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      previouslyFocused?.focus();
    };
  }, [open, onClose]);

  useEffect(() => {
    if (open) setPhotoFailed(false);
  }, [open, stadium.id]);

  return (
    <div
      className="modal-layer"
      hidden={!open}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="modal setup-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="race-setup-title"
      >
        <h2 id="race-setup-title" className="sr-only">
          {t(lang, 'quickSetup.title')}
        </h2>
        <button
          ref={closeButtonRef}
          type="button"
          className="modal__close"
          data-testid="btn-close-setup"
          aria-label={t(lang, 'common.close')}
          onClick={click(onClose)}
        >
          <X strokeWidth={3.4} />
        </button>

        <div className="modal__body setup-modal__body">
          {/* Stadium banner */}
          <section className="setup-banner">
            <div className="setup-banner__photo">
              <img
                src={photoSrc}
                alt={t(lang, stadium.nameKey)}
                draggable={false}
                onError={() => setPhotoFailed(true)}
              />
            </div>
            <div className="setup-banner__text">
              <div className="setup-banner__name">
                {t(lang, stadium.cityKey)} • {t(lang, stadium.nameKey)}
              </div>
              <div className="setup-banner__stars" aria-label={`${stadium.iceQualityStars}/5`}>
                {Array.from({ length: stadium.iceQualityStars }, (_, idx) => (
                  <Star key={idx} size="1em" fill="#ffd43b" color="#fff3bf" strokeWidth={1.5} />
                ))}
              </div>
            </div>
            <div className="setup-banner__stats">
              <span className="stat-tile">
                <ArtIcon src={ART.icon('snowflake')} alt="" className="stat-tile__art" />
                <b>{stadium.iceTempC}°C</b>
              </span>
              <span className="stat-tile">
                <ArtIcon src={ART.icon('wind')} alt="" className="stat-tile__art" />
                <b className="tabular-nums">
                  {stadium.baseWindMs.toFixed(1)} {t(lang, 'common.metersShort')}/
                  {t(lang, 'common.secondsShort')}
                </b>
              </span>
              <span className="stat-tile stat-tile--oval">
                <span className="oval-glyph" aria-hidden="true" />
                <b className="tabular-nums">
                  {trackLengthM}
                  {t(lang, 'common.metersShort')}
                </b>
              </span>
              <button
                type="button"
                className="gbtn gbtn--glass gbtn--sm stat-tile stat-tile--btn"
                data-testid="btn-change-stadium"
                onClick={click(onChangeStadium)}
              >
                {t(lang, 'setup.changeStadium')}
              </button>
            </div>
          </section>

          {/* Distances */}
          <div
            className="tile-row tile-row--dist"
            role="group"
            aria-label={t(lang, 'quickSetup.distance')}
          >
            {DISTANCE_ORDER.map((id) => {
              const active = career.selectedDistanceId === id;
              return (
                <button
                  key={id}
                  type="button"
                  className="tile tile--dist"
                  data-testid={`distance-btn-${id}`}
                  aria-pressed={active}
                  onClick={click(() => selectDistance(id))}
                >
                  <span className="tile__icon" aria-hidden="true">
                    {distanceTileIcon(id)}
                  </span>
                  <span className="tile__label">{distanceTileLabel(lang, id)}</span>
                </button>
              );
            })}
          </div>

          {/* Oval / division / camera */}
          <div className="setup-grid">
            <div className="setup-group setup-group--oval">
              <div className="setup-group__label">{t(lang, 'quickSetup.trackLength')}</div>
              <div className="tile-row" role="group" aria-label={t(lang, 'quickSetup.trackLength')}>
                {TRACK_PRESETS.map((preset) => {
                  const active = trackLengthM === preset.lengthM;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      className="tile tile--oval"
                      data-testid={`track-preset-${preset.lengthM}`}
                      aria-pressed={active}
                      title={t(lang, preset.descriptionKey)}
                      onClick={click(() => onSelectTrackPreset(preset.lengthM))}
                    >
                      <span className="oval-glyph" aria-hidden="true" />
                      <span className="tile__label tabular-nums">
                        {preset.lengthM}
                        {t(lang, 'common.metersShort')}
                      </span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  className={`tile tile--oval${isCustomLength ? ' is-active' : ''}`}
                  data-testid="track-preset-custom"
                  aria-pressed={isCustomLength}
                  onClick={click(() => {
                    onSelectTrackPreset('custom');
                    window.setTimeout(() => customInputRef.current?.focus(), 30);
                  })}
                >
                  <span className="oval-glyph oval-glyph--dashed" aria-hidden="true" />
                  <span className="tile__label">{t(lang, 'quickSetup.customOption')}</span>
                </button>
              </div>
              {showCustomField && (
                <div className="setup-custom">
                  <label className="setup-custom__label" htmlFor="custom-track-input">
                    {t(lang, 'quickSetup.customLengthLabel')}
                  </label>
                  <input
                    ref={customInputRef}
                    id="custom-track-input"
                    data-testid="custom-track-input"
                    className="num-input"
                    type="number"
                    inputMode="numeric"
                    min={333}
                    max={500}
                    step={1}
                    value={customInput}
                    aria-invalid={isCustomInputInvalid ? 'true' : undefined}
                    aria-describedby={isCustomInputInvalid ? 'track-length-error' : undefined}
                    onChange={(e) => onCustomInputChange(e.target.value)}
                    onBlur={onCustomInputBlur}
                  />
                  {isCustomInputInvalid && (
                    <div
                      className="field-error"
                      id="track-length-error"
                      data-testid="track-length-error"
                      role="alert"
                    >
                      {t(lang, 'errors.invalid_track_length')}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="setup-group">
              <div className="setup-group__label">{t(lang, 'setup.division')}</div>
              <div className="tile-row" role="group" aria-label={t(lang, 'setup.division')}>
                {(['men', 'women'] as const).map((cat: SkaterCategory) => {
                  const active = career.category === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      className="tile tile--cat"
                      data-testid={`category-btn-${cat}`}
                      aria-pressed={active}
                      onClick={click(() => setCategory(cat))}
                    >
                      <span className="tile__icon" aria-hidden="true">
                        <Users strokeWidth={2.6} />
                      </span>
                      <span className="tile__sub">
                        {cat === 'men'
                          ? t(lang, 'quickSetup.menShort')
                          : t(lang, 'quickSetup.womenShort')}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="setup-group">
              <div className="setup-group__label">{t(lang, 'quickSetup.camera')}</div>
              <div className="tile-row" role="group" aria-label={t(lang, 'quickSetup.camera')}>
                {CAMERA_MODES.map((mode) => {
                  const active = career.cameraPref === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      className="tile tile--cam"
                      data-testid={`camera-btn-${mode.id}`}
                      aria-pressed={active}
                      onClick={click(() => setCameraPref(mode.id))}
                    >
                      <span className="tile__icon" aria-hidden="true">
                        <Video strokeWidth={2.6} />
                      </span>
                      <span className="tile__sub">{t(lang, mode.labelKey)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Coach + readiness + start */}
          <div className="setup-footer">
            <div className="setup-coach">
              <div className="setup-coach__photo">
                <img src={ART.coach(coach.id)} alt={t(lang, coach.nameKey)} draggable={false} />
              </div>
              <div className="setup-blade">
                <ArtIcon src={GEAR_SLOT_ICON_PATH.blades} alt="" className="setup-blade__art" />
                <span className="tabular-nums">{Math.round(career.bladeSharpnessPct)}%</span>
                <small>{t(lang, 'setup.blade')}</small>
              </div>
            </div>

            <div className="setup-notes">
              <span className="chip">
                {t(lang, 'quickSetup.lapsPreview', { laps: layout.exactLaps.toFixed(2) })}
              </span>
              <span className="chip">
                {t(lang, 'quickSetup.coachActive', { name: t(lang, coach.nameKey) })}
              </span>
              <span className={`chip${bendMatched ? ' chip--green' : ' chip--amber'}`}>
                {t(
                  lang,
                  `workshop.bend${career.bladeBend[0].toUpperCase()}${career.bladeBend.slice(1)}`
                )}
                {bendMatched ? ` · ${t(lang, 'workshop.matchedIce')}` : ''}
              </span>
              {!stadiumUnlocked && <span className="chip chip--amber">{t(lang, 'common.locked')}</span>}
              {isExhibition && (
                <span className="chip chip--amber">{t(lang, 'quickSetup.exhibitionHint')}</span>
              )}
              {highFatigue && (
                <span className="chip chip--red">
                  {t(lang, 'training.fatigueWarning', { pct: Math.round(career.fatigue) })}
                </span>
              )}
            </div>

            <button
              type="button"
              className="gbtn gbtn--green gbtn--xl setup-start"
              data-testid="btn-go-to-ice"
              onClick={click(onStart)}
            >
              <Play fill="#fff" />
              <ArtIcon src={ART.icon('workshop')} alt="" className="gbtn__art" />
              {t(lang, 'setup.goToIce')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
