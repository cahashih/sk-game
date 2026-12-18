import {
  BufferGeometry,
  Float32BufferAttribute,
  Mesh,
  MeshStandardMaterial,
  DoubleSide,
} from 'three';
import { FACES } from '../config/appearance';

const tau = 2 * Math.PI;
const { sin, cos, pow } = Math;

// Generate one indexed surface per haircut. Coordinates are local to the head joint.
function haircut(women: boolean, id: number) {
  const pos: number[] = [],
    indices: number[] = [],
    colors: number[] = [];
  function patch(
    cols: number,
    rows: number,
    sample: (u: number, v: number) => [number, number, number, number]
  ) {
    const start = pos.length / 3;
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= cols; i++) {
        const [x, y, z, c] = sample(i / cols, j / rows);
        pos.push(x, y, z);
        colors.push(c, c, c);
        const n = start + j * (cols + 1) + i;
        if (i && j) indices.push(n - cols - 2, n, n - cols - 1, n - cols - 2, n - 1, n);
      }
  }
  const curly = id === 3 || id === 6;
  const crop = !women && (id === 1 || id === 5);
  const height = women ? 0.139 : crop ? 0.146 : curly ? 0.164 : 0.16;
  const skew = id % 2 ? -1 : 1;
  patch(80, 22, (u, v) => {
    const t = tau * u,
      front = Math.max(0, cos(t));
    const a = v * (1.69 - 0.46 * cos(t) - 0.24 * front + 0.04 * cos(3 * t));
    const groove = sin(29 * t + skew * 6 * a + (women ? sin(t) * a * 7 : 1.4 * sin(6 * t + 4 * a)));
    const curl = curly ? sin(22 * a) * cos(14 * t) : 0;
    const r = sin(a) * (1 + 0.018 * groove + 0.053 * curl);
    const lift =
      women || crop ? 0 : (0.014 + 0.009 * cos(16 * t + 3 * a)) * pow(front, 3) * sin(Math.PI * v);
    return [
      (women ? 0.075 : 0.081) * r * sin(t) + skew * lift,
      0.028 + (height - 0.028) * cos(a) + lift + 0.003 * curl + 0.002 * groove * r,
      0.006 + (women ? 0.099 : 0.104) * r * cos(t),
      0.61 + 0.19 * groove + 0.18 * curl + 0.16 * cos(a),
    ];
  });
  if (women && id !== 3) {
    if (id % 3 === 0 || id === 4) {
      // Twisted bun, tapered into the back of the crown.
      patch(48, 22, (u, v) => {
        const t = tau * u,
          lock = cos(11 * t + 9 * v),
          r = sin(v * Math.PI) * (1 + 0.055 * lock);
        return [
          0.054 * r * sin(t),
          0.096 + 0.053 * r * cos(t),
          -0.091 + 0.056 * cos(v * Math.PI),
          0.68 + 0.21 * lock,
        ];
      });
    } else {
      const braid = id % 2 === 0;
      patch(24, 30, (u, v) => {
        const t = tau * u,
          wave = sin(v * 24 + t * 3),
          r = (0.026 - 0.018 * v) * (1 + 0.13 * wave);
        return [
          r * sin(t) + (braid ? 0.005 * sin(24 * v) : 0.018 * v * v),
          0.064 - 0.105 * v * v + r * cos(t),
          -0.065 - 0.128 * v - 0.012 * wave * v,
          0.64 + 0.23 * wave + 0.15 * cos(t * 9),
        ];
      });
    }
  }
  if (!women && !crop && !curly) {
    // Swept forelocks with tapered tips break the silhouette in profile.
    for (let i = 0; i < 9; i++) {
      const side = (i - 4) / 4;
      patch(10, 9, (u, v) => {
        const t = tau * u,
          r = 0.014 * sin(Math.PI * v);
        return [
          side * 0.052 + skew * 0.038 * (v - 0.5) + r * sin(t),
          0.094 +
            0.054 * v +
            0.027 * sin(Math.PI * v) -
            0.031 * side * side +
            0.009 * sin(i) * v +
            r * cos(t),
          0.086 - 0.066 * v + 0.015 * cos(i) * v + r * cos(t),
          0.72 + 0.24 * sin(t * 3 + v),
        ];
      });
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function hairModel() {
  const cache = new Map<number, BufferGeometry>();
  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.74,
    side: DoubleSide,
  });
  function style(women: boolean, id: number) {
    const key = women ? FACES.length + id : id;
    if (!cache.has(key)) cache.set(key, haircut(women, id));
    return cache.get(key)!;
  }
  const mesh = new Mesh(style(false, 0), material);
  mesh.name = 'hair';
  return {
    mesh,
    set(women: boolean, id: number) {
      mesh.geometry = style(women, id);
      material.color.set(FACES[id].hair);
    },
    dispose() {
      for (const entry of cache.values()) if (entry !== mesh.geometry) entry.dispose();
      cache.clear();
    },
  };
}
