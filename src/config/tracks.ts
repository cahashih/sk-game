import type { TrackPresetConfig } from '../types/domain';

export const TRACK_MIN_LENGTH_M = 333;
export const TRACK_MAX_LENGTH_M = 500;
export const STANDARD_TRACK_LENGTH_M = 400;
export const DEFAULT_LANE_WIDTH_M = 4.0;

export const TRACK_PRESETS: readonly TrackPresetConfig[] = [
  {
    id: 'preset_333',
    lengthM: 333,
    labelKey: 'tracks.p333',
    descriptionKey: 'tracks.p333_desc',
    baseCurveRadiusM: 21.0,
  },
  {
    id: 'preset_400',
    lengthM: 400,
    labelKey: 'tracks.p400',
    descriptionKey: 'tracks.p400_desc',
    baseCurveRadiusM: 25.0,
  },
  {
    id: 'preset_450',
    lengthM: 450,
    labelKey: 'tracks.p450',
    descriptionKey: 'tracks.p450_desc',
    baseCurveRadiusM: 27.5,
  },
  {
    id: 'preset_500',
    lengthM: 500,
    labelKey: 'tracks.p500',
    descriptionKey: 'tracks.p500_desc',
    baseCurveRadiusM: 30.0,
  },
];

export function isValidTrackLength(lapLengthM: number): boolean {
  return (
    Number.isFinite(lapLengthM) &&
    lapLengthM >= TRACK_MIN_LENGTH_M &&
    lapLengthM <= TRACK_MAX_LENGTH_M
  );
}

export function clampTrackLength(lapLengthM: number): number {
  if (!Number.isFinite(lapLengthM)) return STANDARD_TRACK_LENGTH_M;
  return Math.min(TRACK_MAX_LENGTH_M, Math.max(TRACK_MIN_LENGTH_M, Math.round(lapLengthM)));
}

export function getDefaultCurveRadiusForLap(lapLengthM: number): number {
  const clamped = clampTrackLength(lapLengthM);
  const preset = TRACK_PRESETS.find((p) => p.lengthM === clamped);
  if (preset) return preset.baseCurveRadiusM;
  return Math.max(18, Number((25 * (clamped / STANDARD_TRACK_LENGTH_M)).toFixed(2)));
}
