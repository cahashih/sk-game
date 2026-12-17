import { DISTANCES_CONFIG } from '../../config/distances';
import type { CameraPreference, DistanceId } from '../../types/domain';

const cameraOrder: readonly CameraPreference[] = ['auto', 'chase_cam', 'ice_level', 'tv_oval'];
export const cameraLabels = {
  auto: 'quickSetup.cameraAutoShort',
  tv_oval: 'quickSetup.cameraTvShort',
  chase_cam: 'quickSetup.cameraChaseShort',
  ice_level: 'quickSetup.cameraIce',
} as const;

/** Keep the saved sprint preference when a longer event uses the TV view. */
export function cameraForDistance(id: DistanceId, pref: CameraPreference): CameraPreference {
  return pref === 'chase_cam' && !DISTANCES_CONFIG[id].supportsChaseCam ? 'tv_oval' : pref;
}
export function nextCamera(id: DistanceId, pref: CameraPreference): CameraPreference {
  const pos = cameraOrder.indexOf(cameraForDistance(id, pref));
  const next = cameraOrder[(pos + 1) % cameraOrder.length];
  return next === 'chase_cam' && !DISTANCES_CONFIG[id].supportsChaseCam ? 'ice_level' : next;
}
