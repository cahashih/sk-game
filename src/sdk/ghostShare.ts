import { DISTANCES_CONFIG } from '../config/distances';
import { EVSK_NORMS_SEC, type EvskNormDistance } from '../config/evsk';
import { getStadiumById } from '../config/stadiums';
import { TRACK_MAX_LENGTH_M, TRACK_MIN_LENGTH_M, clampTrackLength } from '../config/tracks';
import type { DistanceId, GhostRun, SkaterCategory } from '../types/domain';

export const MAX_GHOST_BYTES = 4096;

const BASE64URL_RE = /^[A-Za-z0-9_=-]+$/;

function utf8ByteLength(str: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).length;
  }
  return Buffer.byteLength(str, 'utf8');
}

function utf8ToBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let base64: string;
  if (typeof btoa === 'function') {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    base64 = btoa(binary);
  } else {
    base64 = Buffer.from(bytes).toString('base64');
  }
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToUtf8(token: string): string | null {
  if (!token || !BASE64URL_RE.test(token)) return null;
  const normalized = token.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/g, '');
  const remainder = normalized.length % 4;
  if (remainder === 1) return null;
  const padded = remainder === 0 ? normalized : normalized + '='.repeat(4 - remainder);

  try {
    let bytes: Uint8Array;
    if (typeof atob === 'function') {
      const binary = atob(padded);
      bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
    } else {
      bytes = new Uint8Array(Buffer.from(padded, 'base64'));
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

function pairMergeSamples(samples: number[]): number[] {
  const merged: number[] = [];
  for (let i = 0; i < samples.length; i += 2) {
    if (i + 1 < samples.length) {
      merged.push(samples[i] + samples[i + 1]);
    } else {
      merged.push(samples[i]);
    }
  }
  return merged;
}

export function encodeGhostRun(run: GhostRun): string {
  const cleanName = (run.playerName || 'Skater').trim().slice(0, 24) || 'Skater';
  const cleanLap = clampTrackLength(run.lapLengthM);
  const cleanFinish = Math.max(1, Math.round(run.finishTimeCs));
  const cleanSplits = run.splitsCs.map((s) => Math.max(0, Math.round(s)));
  let samples = run.samples.map((s) => Math.max(0, Math.round(s)));
  if (samples.length === 0) {
    samples = [0];
  }

  const serialize = (currSamples: number[], currSplits: number[]): string => {
    const payload: GhostRun = {
      v: 1,
      playerName: cleanName,
      stadiumId: run.stadiumId,
      distanceId: run.distanceId,
      lapLengthM: cleanLap,
      finishTimeCs: cleanFinish,
      splitsCs: currSplits,
      samples: currSamples,
    };
    return utf8ToBase64Url(JSON.stringify(payload));
  };

  let splits = cleanSplits;
  let encoded = serialize(samples, splits);

  while (utf8ByteLength(encoded) > MAX_GHOST_BYTES && samples.length > 4) {
    samples = pairMergeSamples(samples);
    encoded = serialize(samples, splits);
  }

  while (utf8ByteLength(encoded) > MAX_GHOST_BYTES && splits.length > 1) {
    splits = splits.filter((_, idx) => idx % 2 === 0 || idx === splits.length - 1);
    encoded = serialize(samples, splits);
  }

  return encoded;
}

export function sanitizeGhostRun(raw: unknown): GhostRun | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const parsed = raw as Partial<GhostRun>;
  if (parsed.v !== 1) return null;
  if (typeof parsed.playerName !== 'string' || parsed.playerName.trim().length === 0) return null;
  if (typeof parsed.stadiumId !== 'string' || parsed.stadiumId.trim().length === 0) return null;
  if (
    typeof parsed.distanceId !== 'string' ||
    !Object.prototype.hasOwnProperty.call(DISTANCES_CONFIG, parsed.distanceId)
  ) {
    return null;
  }
  if (
    typeof parsed.lapLengthM !== 'number' ||
    !Number.isFinite(parsed.lapLengthM) ||
    parsed.lapLengthM < TRACK_MIN_LENGTH_M ||
    parsed.lapLengthM > TRACK_MAX_LENGTH_M
  ) {
    return null;
  }
  if (
    typeof parsed.finishTimeCs !== 'number' ||
    !Number.isFinite(parsed.finishTimeCs) ||
    parsed.finishTimeCs <= 0
  ) {
    return null;
  }
  if (
    !Array.isArray(parsed.splitsCs) ||
    !parsed.splitsCs.every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0)
  ) {
    return null;
  }
  if (
    !Array.isArray(parsed.samples) ||
    parsed.samples.length === 0 ||
    !parsed.samples.every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0)
  ) {
    return null;
  }

  return {
    v: 1,
    playerName: parsed.playerName.trim().slice(0, 24),
    stadiumId: parsed.stadiumId,
    distanceId: parsed.distanceId as DistanceId,
    lapLengthM: parsed.lapLengthM,
    finishTimeCs: Math.max(1, Math.round(parsed.finishTimeCs)),
    splitsCs: parsed.splitsCs.map((v) => Math.round(v)),
    samples: parsed.samples.map((v) => Math.round(v)),
  };
}

export function decodeGhostRun(raw: string): GhostRun | null {
  if (typeof raw !== 'string') return null;
  let token = raw.trim();
  if (!token) return null;

  const hashMatch = token.match(/(?:^|[#?&])ghost=([A-Za-z0-9_=-]+)/);
  if (hashMatch) {
    token = hashMatch[1];
  } else if (token.startsWith('#')) {
    token = token.slice(1);
  }

  const jsonStr = base64UrlToUtf8(token);
  if (!jsonStr) return null;

  try {
    const parsed: unknown = JSON.parse(jsonStr);
    return sanitizeGhostRun(parsed);
  } catch {
    return null;
  }
}

export function extractGhostFromLocation(
  search?: string,
  hash?: string,
  options?: { hashOnly?: boolean }
): GhostRun | null {
  const s = search ?? (typeof window !== 'undefined' ? window.location?.search ?? '' : '');
  const h = hash ?? (typeof window !== 'undefined' ? window.location?.hash ?? '' : '');

  const hashMatch = h.match(/(?:^|[#?&])ghost=([A-Za-z0-9_=-]+)/);
  if (hashMatch) {
    const decoded = decodeGhostRun(hashMatch[1]);
    if (decoded) return decoded;
  }

  if (options?.hashOnly) {
    return null;
  }

  const cleanSearch = s.startsWith('?') ? s.slice(1) : s;
  if (cleanSearch) {
    const params = new URLSearchParams(cleanSearch);
    const direct = params.get('ghost');
    if (direct) {
      const decoded = decodeGhostRun(direct);
      if (decoded) return decoded;
    }
    const vkHash = params.get('vk_hash');
    if (vkHash) {
      const vkMatch = vkHash.match(/(?:^|[#?&])ghost=([A-Za-z0-9_=-]+)/);
      if (vkMatch) {
        const decoded = decodeGhostRun(vkMatch[1]);
        if (decoded) return decoded;
      }
    }
  }

  return null;
}

export function buildGhostShareUrl(
  run: GhostRun,
  baseHref?: string
): { encoded: string; hash: string; url: string } {
  const encoded = encodeGhostRun(run);
  const hash = `#ghost=${encoded}`;
  const rawBase = baseHref ?? (typeof window !== 'undefined' ? window.location?.href ?? '' : '');
  const cleanBase = rawBase.split('#')[0];
  return {
    encoded,
    hash,
    url: cleanBase ? `${cleanBase}${hash}` : hash,
  };
}

export function createSeededRivalGhost(
  stadiumId: string,
  distanceId: DistanceId,
  lapLengthM?: number,
  category: SkaterCategory = 'men',
  rivalName = 'S. Kulizhnikov'
): GhostRun {
  const stadium = getStadiumById(stadiumId);
  const distCfg = DISTANCES_CONFIG[distanceId];
  const effectiveLapM = clampTrackLength(lapLengthM ?? stadium.lapLengthM);
  const nominalM = category === 'men' ? distCfg.nominalMetersMen : distCfg.nominalMetersWomen;

  const norms =
    EVSK_NORMS_SEC[distanceId as EvskNormDistance]?.[category] ??
    EVSK_NORMS_SEC[distanceId as EvskNormDistance]?.men;

  let targetSec: number;
  if (norms && norms.length >= 6) {
    // Tier index 4 ('2_adult') adjusted subtly by stadium ice quality & altitude
    const baseSec = norms[4];
    const altBonus = 1 - Math.min(0.035, stadium.altitudeM / 55000);
    const iceFactor = 1 + (5 - stadium.iceQualityStars) * 0.012;
    targetSec = baseSec * altBonus * iceFactor;
  } else {
    const avgSpeedMs = distanceId === 'team_pursuit' ? 13.4 : 12.6;
    targetSec = nominalM / avgSpeedMs;
  }

  const finishTimeCs = Math.max(100, Math.round(targetSec * 100));
  const totalDecimeters = Math.round(nominalM * 10);
  const sampleCount = Math.max(8, Math.round(targetSec * 2));
  const samples: number[] = [];
  let accumulatedDm = 0;

  for (let i = 0; i < sampleCount; i += 1) {
    const progress = (i + 1) / sampleCount;
    // Slight acceleration curve out of start blocks
    const eased = Math.pow(progress, 1.04);
    const nextAcc = i === sampleCount - 1 ? totalDecimeters : Math.round(totalDecimeters * eased);
    const delta = Math.max(0, nextAcc - accumulatedDm);
    samples.push(delta);
    accumulatedDm = nextAcc;
  }

  const lapCount = Math.max(1, Math.round(nominalM / effectiveLapM));
  const splitsCs: number[] = [];
  for (let lap = 1; lap <= lapCount; lap += 1) {
    splitsCs.push(Math.round((finishTimeCs * lap) / lapCount));
  }

  return {
    v: 1,
    playerName: rivalName,
    stadiumId: stadium.id,
    distanceId,
    lapLengthM: effectiveLapM,
    finishTimeCs,
    splitsCs,
    samples,
  };
}
