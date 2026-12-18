import { FACES, faceIndex } from '../config/appearance';
import type { SkaterView } from './SkaterPainter';
import type { paintSurface } from './skatingGear';

/** Coordinates in metres relative to the head joint, matching the rig's uncovered head. */
export function paintFace(
  surface: ReturnType<typeof paintSurface>,
  view: SkaterView,
  trim: string, id = 0, women = false
) {
  const { oval, stroke, fill, shade } = surface;
  const face = FACES[faceIndex(id)];
  const skin = shade(-0.044, -0.026, 0.167, face.skin, face.skin, '#713a2a');
  const hair = shade(-0.032, -0.096, 0.117, face.hair, face.hair, '#17151d');
  if (women && view === 'side') oval({ x: -.116, y: -.07 }, .047, .043, hair);
  if (view === 'chase') {
    oval({ x: 0, y: 0.048 }, 0.067, 0.057, skin);
    for (const dir of [-1, 1]) oval({ x: 0.076 * dir, y: 0.016 }, 0.015, 0.031, skin);
    oval({ x: 0, y: -0.04 }, 0.087, 0.108, hair);
    if (women) oval({x:0, y:-.044}, .046, .042, hair);
    return;
  }
  const lens = shade(0.023, -0.01, 0.087, '#8beeff', '#0578b4', '#051536');
  const ink = '#0b1b2c';
  if (view === 'front') {
    oval({ x: 0, y: -0.045 }, 0.087, 0.106, hair);
    for (const dir of [-1, 1]) oval({ x: 0.077 * dir, y: 0.016 }, 0.014, 0.028, skin);
    oval({ x: 0, y: 0.017 }, 0.077, 0.096, skin);
    fill(
      [
        { x: -0.081, y: -0.03 },
        { x: -0.062, y: -0.096 },
        { x: 0.049, y: -0.111 },
        { x: 0.08, y: -0.039 },
        { x: 0.048, y: -0.065 },
        { x: 0.005, y: -0.057 },
        { x: -0.044, y: -0.063 },
      ],
      hair
    );
    stroke({ x: -0.081, y: -0.008 }, { x: 0.081, y: -0.008 }, 0.014, ink);
    for (const d of [-1, 1]) {
      const p = { x: d * 0.043, y: 0.011 };
      oval(p, 0.044, 0.031, ink, -0.17 * d);
      oval(p, 0.04, 0.027, lens, -0.17 * d);
      stroke({ x: p.x - 0.013, y: 0.028 }, { x: p.x + 0.004, y: -0.007 }, 0.005, '#e7ffffad');
    }
    stroke({ x: -0.018, y: 0.069 }, { x: 0.018, y: 0.069 }, 0.007, '#994b3c');
    return;
  }
  oval({ x: 0.018, y: 0.006 }, 0.088, 0.105, skin, -0.29);
  fill(
    [
      { x: 0.091, y: 0.001 },
      { x: 0.121, y: 0.042 },
      { x: 0.079, y: 0.044 },
    ],
    skin
  );
  oval({ x: -0.02, y: -0.064 }, 0.106, 0.084, hair, 0.15);
  oval({ x: -0.065, y: -0.012 }, 0.05, 0.061, hair);
  oval({ x: -0.02, y: 0.017 }, 0.017, 0.026, skin);
  stroke({ x: -0.033, y: -0.008 }, { x: 0.074, y: 0.001 }, 0.012, trim);
  fill(
    [
      { x: 0.039, y: -0.007 },
      { x: 0.126, y: -0.002 },
      { x: 0.107, y: 0.035 },
      { x: 0.056, y: 0.023 },
    ],
    lens,
    true
  );
  stroke({ x: 0.04, y: -0.006 }, { x: 0.124, y: -0.002 }, 0.008, ink);
  stroke({ x: 0.094, y: 0.003 }, { x: 0.08, y: 0.025 }, 0.005, '#cff7ff');
  stroke({ x: 0.082, y: 0.064 }, { x: 0.097, y: 0.062 }, 0.006, '#994b3c');
}
