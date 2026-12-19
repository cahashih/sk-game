import { BufferGeometry, Float32BufferAttribute } from 'three';
import { WORLD3D } from '../../config/world3d';
import { projectOvalPosition } from '../../engine/trackGeometry';
import type { TrackGeometry } from '../../types/domain';

/**
 * Samples arc distances `s` around `[0, lapLengthM)` using finer steps on the two turns.
 * Segment boundaries are preserved so straight-to-curve transitions remain exact.
 */
export function sampleOvalRingS(
  geom: TrackGeometry,
  curveStepM: number = WORLD3D.sampleStepCurveM,
  straightStepM: number = WORLD3D.sampleStepStraightM
): number[] {
  const { curveM, straightM } = geom.segmentLengthS;
  const spans: Array<[number, number, number]> = [
    [0, curveM, curveStepM],
    [curveM, curveM + straightM, straightStepM],
    [curveM + straightM, 2 * curveM + straightM, curveStepM],
    [2 * curveM + straightM, geom.lapLengthM, straightStepM],
  ];

  const out: number[] = [];
  for (const [start, end, step] of spans) {
    const len = end - start;
    if (len <= 1e-6) continue;
    const count = Math.max(2, Math.ceil(len / Math.max(0.1, step)));
    for (let i = 0; i < count; i += 1) {
      out.push(start + (len * i) / count);
    }
  }
  return out;
}

/**
 * Builds a closed horizontal track-aligned ring from `latFrom` to `latTo` at elevation `z`.
 * Emits `(samples.length + 1) * 2` vertices so first and last cross-sections coincide at `s = 0`
 * and every UV `v` lies in `[latFrom, latTo]`.
 */
export function buildTrackRing(
  geom: TrackGeometry,
  latFrom: number,
  latTo: number,
  z: number,
  samplesS: readonly number[] = sampleOvalRingS(geom),
  repeatM: number = WORLD3D.ice.scratchRepeatM
): BufferGeometry {
  const n = samplesS.length;
  const positions = new Float32Array((n + 1) * 2 * 3);
  const normals = new Float32Array((n + 1) * 2 * 3);
  const uvs = new Float32Array((n + 1) * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i <= n; i += 1) {
    const s = i === n ? geom.lapLengthM : samplesS[i];
    const pInner = projectOvalPosition(geom, i === n ? 0 : s, latFrom);
    const pOuter = projectOvalPosition(geom, i === n ? 0 : s, latTo);

    const vBase = i * 2;
    positions[vBase * 3 + 0] = pInner.x;
    positions[vBase * 3 + 1] = pInner.y;
    positions[vBase * 3 + 2] = z;

    positions[(vBase + 1) * 3 + 0] = pOuter.x;
    positions[(vBase + 1) * 3 + 1] = pOuter.y;
    positions[(vBase + 1) * 3 + 2] = z;

    normals[vBase * 3 + 2] = 1;
    normals[(vBase + 1) * 3 + 2] = 1;

    const u = s / repeatM;
    uvs[vBase * 2 + 0] = u;
    uvs[vBase * 2 + 1] = latFrom;
    uvs[(vBase + 1) * 2 + 0] = u;
    uvs[(vBase + 1) * 2 + 1] = latTo;

    if (i < n) {
      const a = vBase;
      const b = vBase + 1;
      const c = vBase + 2;
      const d = vBase + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Builds an open flat ribbon along `[sFrom, sTo]` between `[latFrom, latTo]` at elevation `z`.
 * Used for start/finish lines and dashed crossover divider markings.
 */
export function buildTrackArcRibbon(
  geom: TrackGeometry,
  sFrom: number,
  sTo: number,
  latFrom: number,
  latTo: number,
  z: number,
  stepM = 1.0
): BufferGeometry {
  const len = Math.max(0.01, sTo - sFrom);
  const count = Math.max(1, Math.ceil(len / Math.max(0.2, stepM)));
  const positions = new Float32Array((count + 1) * 2 * 3);
  const normals = new Float32Array((count + 1) * 2 * 3);
  const uvs = new Float32Array((count + 1) * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i <= count; i += 1) {
    const s = sFrom + (len * i) / count;
    const pInner = projectOvalPosition(geom, s, latFrom);
    const pOuter = projectOvalPosition(geom, s, latTo);

    const vBase = i * 2;
    positions[vBase * 3 + 0] = pInner.x;
    positions[vBase * 3 + 1] = pInner.y;
    positions[vBase * 3 + 2] = z;

    positions[(vBase + 1) * 3 + 0] = pOuter.x;
    positions[(vBase + 1) * 3 + 1] = pOuter.y;
    positions[(vBase + 1) * 3 + 2] = z;

    normals[vBase * 3 + 2] = 1;
    normals[(vBase + 1) * 3 + 2] = 1;

    uvs[vBase * 2 + 0] = s;
    uvs[vBase * 2 + 1] = latFrom;
    uvs[(vBase + 1) * 2 + 0] = s;
    uvs[(vBase + 1) * 2 + 1] = latTo;

    if (i < count) {
      const a = vBase;
      const b = vBase + 1;
      const c = vBase + 2;
      const d = vBase + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Triangulates the interior oval enclosed by `latEdge` as a flat convex fan at elevation `z`.
 */
export function buildOvalInfieldDisk(
  geom: TrackGeometry,
  latEdge: number,
  z: number,
  samplesS: readonly number[] = sampleOvalRingS(geom)
): BufferGeometry {
  const n = samplesS.length;
  const positions = new Float32Array((n + 2) * 3);
  const normals = new Float32Array((n + 2) * 3);
  const uvs = new Float32Array((n + 2) * 2);
  const indices: number[] = [];

  // Centre vertex
  positions[0] = 0;
  positions[1] = 0;
  positions[2] = z;
  normals[2] = 1;
  uvs[0] = 0;
  uvs[1] = 0;

  for (let i = 0; i <= n; i += 1) {
    const s = i === n ? 0 : samplesS[i];
    const p = projectOvalPosition(geom, s, latEdge);
    const idx = i + 1;
    positions[idx * 3 + 0] = p.x;
    positions[idx * 3 + 1] = p.y;
    positions[idx * 3 + 2] = z;
    normals[idx * 3 + 2] = 1;
    uvs[idx * 2 + 0] = p.x * 0.08;
    uvs[idx * 2 + 1] = p.y * 0.08;

    if (i < n) {
      // CCW winding as seen from +Z
      indices.push(0, idx, idx + 1);
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

export interface ExtrudedProfilePoint {
  latOffset: number;
  z: number;
  v: number;
}

/**
 * Sweeps a closed lateral cross-section `[latOffset, z, v]` along `[sStart, sEnd]`.
 * Normals are computed smoothly via `computeVertexNormals()`.
 */
export function buildProfileSegment(
  geom: TrackGeometry,
  sStart: number,
  sEnd: number,
  profile: readonly ExtrudedProfilePoint[],
  uvRepeatLenM = 2.0,
  stepM = 1.5
): { geometry: BufferGeometry; midX: number; midY: number } {
  const span = Math.max(0.05, sEnd - sStart);
  const segs = Math.max(1, Math.ceil(span / stepM));
  const pCount = profile.length;
  const positions = new Float32Array((segs + 1) * pCount * 3);
  const uvs = new Float32Array((segs + 1) * pCount * 2);
  const indices: number[] = [];

  for (let i = 0; i <= segs; i += 1) {
    const s = sStart + (span * i) / segs;
    const u = s / uvRepeatLenM;
    for (let j = 0; j < pCount; j += 1) {
      const pt = profile[j];
      const pos = projectOvalPosition(geom, s, pt.latOffset);
      const vIdx = i * pCount + j;
      positions[vIdx * 3 + 0] = pos.x;
      positions[vIdx * 3 + 1] = pos.y;
      positions[vIdx * 3 + 2] = pt.z;
      uvs[vIdx * 2 + 0] = u;
      uvs[vIdx * 2 + 1] = pt.v;

      if (i < segs && j < pCount - 1) {
        const a = vIdx;
        const b = vIdx + 1;
        const c = (i + 1) * pCount + j;
        const d = c + 1;
        // Winding yields outward (+O / +Z) or track-facing (-O) normals along increasing profile
        indices.push(a, b, c, b, d, c);
      }
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mid = projectOvalPosition(geom, (sStart + sEnd) * 0.5, profile[0].latOffset);
  return { geometry: geo, midX: mid.x, midY: mid.y };
}

/**
 * Merges static indexed BufferGeometries (with position, normal, uv) into a single
 * draw call and disposes the intermediate pieces.
 */
export function mergeStaticGeometries(geos: readonly BufferGeometry[]): BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;
  let hasNormal = true;
  let hasUv = true;

  for (const g of geos) {
    const pos = g.getAttribute('position');
    if (!pos) continue;
    totalVerts += pos.count;
    if (!g.getAttribute('normal')) hasNormal = false;
    if (!g.getAttribute('uv')) hasUv = false;
    const idx = g.getIndex();
    totalIndices += idx ? idx.count : pos.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = hasNormal ? new Float32Array(totalVerts * 3) : null;
  const uvs = hasUv ? new Float32Array(totalVerts * 2) : null;
  const indices = new Uint32Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;
  for (const g of geos) {
    const pos = g.getAttribute('position');
    if (!pos) continue;
    positions.set(pos.array as Float32Array, vOffset * 3);
    if (normals) {
      const n = g.getAttribute('normal');
      if (n) normals.set(n.array as Float32Array, vOffset * 3);
    }
    if (uvs) {
      const uv = g.getAttribute('uv');
      if (uv) uvs.set(uv.array as Float32Array, vOffset * 2);
    }
    const idx = g.getIndex();
    if (idx) {
      for (let i = 0; i < idx.count; i += 1) {
        indices[iOffset++] = idx.getX(i) + vOffset;
      }
    } else {
      for (let i = 0; i < pos.count; i += 1) {
        indices[iOffset++] = vOffset + i;
      }
    }
    vOffset += pos.count;
    g.dispose();
  }

  const merged = new BufferGeometry();
  merged.setAttribute('position', new Float32BufferAttribute(positions, 3));
  if (normals) merged.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  if (uvs) merged.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  merged.setIndex(Array.from(indices));
  return merged;
}
