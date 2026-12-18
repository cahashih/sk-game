// Values are in the shared bind space. Shape controls are independent of suit and team.
export const FACES = [
  { skin: '#ffb88d', hair: '#943b23', jaw: -0.08, cheek: 0.06, nose: -0.004, chin: -0.003 },
  { skin: '#f1b58d', hair: '#231923', jaw: -0.03, cheek: 0.09, nose: -0.006, chin: -0.006 },
  { skin: '#f6bc96', hair: '#ae713f', jaw: 0.09, cheek: -0.03, nose: 0.005, chin: 0.004 },
  { skin: '#a86240', hair: '#291c1a', jaw: 0.04, cheek: 0.05, nose: -0.003, chin: 0.002 },
  { skin: '#f7c4a0', hair: '#dcac65', jaw: -0.11, cheek: -0.015, nose: 0.001, chin: 0.005 },
  { skin: '#cd8761', hair: '#49221a', jaw: 0.11, cheek: 0.01, nose: 0.006, chin: 0.001 },
  { skin: '#814935', hair: '#1e141a', jaw: -0.045, cheek: 0.08, nose: -0.005, chin: 0.003 },
  { skin: '#e49d76', hair: '#51372e', jaw: 0.07, cheek: -0.05, nose: 0.003, chin: -0.003 },
] as const;

export function faceIndex(value = 0) {
  return Number.isInteger(value) && value >= 0 && value < FACES.length ? value : 0;
}
export function portraitPath(
  category: 'men' | 'women',
  id = 0,
  pose: '' | 'win' | 'rest' | 'race' = ''
) {
  if (pose === 'race' && !faceIndex(id)) return './ui/skater_' + category + '.webp';
  return './ui/faces/' + category + '_' + faceIndex(id) + (pose ? '_' + pose : '') + '.webp';
}

/** Temporary closest-match mapping for face IDs pending image-generator capacity recovery. */
const HERO_FACE_FALLBACK: Readonly<Record<'men' | 'women', Readonly<Record<number, number>>>> = {
  men: { 3: 5, 4: 2, 7: 5 },
  women: { 4: 2, 7: 5 },
};

/** Full-body illustrated Style C hero portrait for the main hub (desktop & mobile). */
export function heroPath(category: 'men' | 'women', id = 0): string {
  const idx = faceIndex(id);
  const resolved = HERO_FACE_FALLBACK[category][idx] ?? idx;
  return `./ui/hero/${category}_${resolved}.webp`;
}
