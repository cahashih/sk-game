export function formatRaceTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00.00';
  const totalCs = Math.max(0, Math.round(sec * 100));
  const mins = Math.floor(totalCs / 6000);
  const secs = Math.floor((totalCs % 6000) / 100);
  const cs = totalCs % 100;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function formatCentiseconds(cs: number): string {
  return formatRaceTime(Math.max(0, cs) / 100);
}

export function formatSignedDelta(deltaSec: number): string {
  const rounded = Math.round(deltaSec * 100) / 100;
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${rounded.toFixed(2)}s`;
}
