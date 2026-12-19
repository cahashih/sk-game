export type WorldEdgeStyle = 'mats' | 'snowbank' | 'boards';

export interface WorldQualityTier {
  readonly pixelRatio: number;
  readonly antialias: boolean;
  readonly env: boolean;
  readonly masts: boolean;
}

/** Tunable 3D track, backdrop, lighting and adaptive quality parameters. */
export const WORLD3D = {
  enabled: true,
  waitMs: 1800,
  near: 0.05,
  far: 2500,
  sampleStepCurveM: 0.5,
  sampleStepStraightM: 2,
  panorama: {
    radiusM: 150,
    heightM: 48,
    baseZ: -0.25,
    segments: 128,
    /** Horizontal repeats for single-image venues (even multiples mirror seamlessly). */
    singleRepeats: 6,
    /** Fraction of combined panorama width feathered across joins. */
    seamBlendRatio: 0.03,
    /** Crops painted foreground barriers out of venue photos so 3D barriers do not double up. */
    cropBottom: 0.085,
    cropBottomByStadium: {} as Readonly<Record<string, number>>,
  },
  fog: {
    nearM: 80,
    farM: 210,
  },
  ice: {
    roughness: 0.2,
    metalness: 0,
    scratchRepeatM: 8,
    envIntensity: 0.55,
    markZ: 0.004,
    tint: '#b9d4e6',
    edgeLipColor: '#9fb8cc',
    edgeLipWidthM: 0.25,
    lineWidthM: 0.08,
  },
  ground: {
    snowOuter: '#bccad8',
    snowInfield: '#aebccb',
    indoorInfield: '#8ea3b8',
    indoorWarmup: '#a9c1d4',
    indoorWarmupLine: '#60a5fa',
    indoorApron: '#2a3749',
  },
  innerEdge: {
    outdoorRidgeHeightM: 0.06,
    outdoorRidgeWidthM: 0.6,
    indoorCurbHeightM: 0.05,
  },
  curveMarkers: {
    blockColor: '#f97316',
    blockWidthM: 0.18,
    blockLengthM: 0.18,
    blockHeightM: 0.12,
    gateConeRadiusM: 0.14,
    gateConeHeightM: 0.6,
    gateBaseColor: '#ffffff',
    gateBandColor: '#dc2626',
  },
  outdoor: {
    banks: {
      heightM: 0.45,
      widthM: 1.6,
      color: '#edf5fc',
      shadowColor: '#bfd3e4',
    },
    mats: {
      heightM: 0.9,
      depthM: 0.25,
      color: '#1f4fb8',
      capColor: '#3668d4',
      seamColor: '#163c8f',
      bayM: 2.0,
    },
    masts: {
      count: 6,
      heightM: 24,
      ringM: 18,
      poleColor: '#7b8aa0',
      lampColor: '#f8fafc',
    },
  },
  indoor: {
    boards: {
      heightM: 1.0,
      depthM: 0.14,
      baseColor: '#edf3fa',
      stripeColor: '#1d4ed8',
      railColor: '#cbd5e1',
    },
    wall: {
      offsetM: 14,
      heightM: 26,
      tileM: 54,
      roofColor: '#1b2635',
      ceilingStripsPerSide: 4,
    },
    warmupWidthM: 4.0,
    warmupGapM: 0.2,
    warmupLineWidthM: 0.08,
    warmupRoughness: 0.3,
    lights: 4,
    lightHeightM: 16,
    pointLightIntensity: 0.25,
    hemiIntensity: 0.95,
    roofLightIntensity: 0.8,
  },
  exposure: {
    outdoor: 0.92,
    indoor: 1.0,
  },
  quality: {
    mobileMaxPixelRatio: 1.5,
    tiers: [
      { pixelRatio: 1.75, antialias: true, env: true, masts: true },
      { pixelRatio: 1.25, antialias: true, env: true, masts: true },
      { pixelRatio: 1.0, antialias: true, env: false, masts: true },
    ] as readonly WorldQualityTier[],
    warmupSec: 1.8,
    downgradeFrameSec: 1 / 34,
    downgradeAfterSec: 2.5,
    fallbackFrameSec: 1 / 18,
    fallbackAfterSec: 5,
    emaRate: 4,
  },
  /** Per-stadium outer edge style; default is 'boards' indoors and 'snowbank' outdoors. */
  edgeStyle: {
    vologda_lokomotiv: 'mats',
  } as Readonly<Record<string, WorldEdgeStyle>>,
} as const;
