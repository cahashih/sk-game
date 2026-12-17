/** All dimensions in metres. The physics axes run through the two lane centres. */
export const TRACK_SCENE = {
  apron: 0.65,
  redWidth: 0.05,
  dividerWidth: 0.045,
  blockWidth: 0.18,
  blockPitch: 4.6,
  gateHeight: 3.27,
  gateDepth: 0.24,
  gateInset: 0.37,
  gateHeader: 0.38,
  gateFoot: 0.32,
  gatePost: 0.16,
  gatePad: 1.05,
  gateShadow: 1.65,
  frostPitch: 3,
  frostCount: 14,
} as const;

export function laneEdges(width: number) {
  const inner = -width / 2;
  const divider = width / 2;
  const outer = width + divider;
  return {
    inner,
    divider,
    outer,
    innerBoard: inner - TRACK_SCENE.apron,
    outerBoard: outer + TRACK_SCENE.apron,
  };
}
