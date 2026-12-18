import type { SceneCamera } from '../sceneCamera';

/**
 * Column-major 4x4 view matrix mapping z-up world coordinates (metres) to
 * Three.js camera space (+X right, +Y up, -Z forward).
 */
export function sceneViewMatrix(cam: SceneCamera): number[] {
  const { ex, ey, hz, fx, fy, rx, ry } = cam;
  return [
    rx,
    0,
    -fx,
    0,
    ry,
    0,
    -fy,
    0,
    0,
    1,
    0,
    0,
    -(ex * rx + ey * ry),
    -hz,
    ex * fx + ey * fy,
    1,
  ];
}

/** Inverse of `sceneViewMatrix` (camera-to-world transform) in column-major order. */
export function sceneCameraWorldMatrix(cam: SceneCamera): number[] {
  const { ex, ey, hz, fx, fy, rx, ry } = cam;
  return [rx, ry, 0, 0, 0, 0, 1, 0, -fx, -fy, 0, 0, ex, ey, hz, 1];
}

/**
 * Column-major 4x4 off-axis perspective projection matrix matching
 * `SceneCamera` pinhole projection with principal point `(ox, oy)` in CSS pixels.
 */
export function sceneProjectionMatrix(
  cam: SceneCamera,
  width: number,
  height: number,
  near: number,
  far: number
): number[] {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const f = cam.focal;
  const span = Math.max(1e-6, far - near);

  return [
    (2 * f) / w,
    0,
    0,
    0,
    0,
    (2 * f) / h,
    0,
    0,
    1 - (2 * cam.ox) / w,
    (2 * cam.oy) / h - 1,
    -(far + near) / span,
    -1,
    0,
    0,
    -(2 * far * near) / span,
    0,
  ];
}
