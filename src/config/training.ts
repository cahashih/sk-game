import type { TrainingCampConfig, TrainingCampId } from '../types/domain';

export const FATIGUE_MIN = 0;
export const FATIGUE_MAX = 100;
export const FATIGUE_WARNING_THRESHOLD = 75;
export const FORM_MIN = -20;
export const FORM_MAX = 15;
export const RACE_FATIGUE_DELTA_BASE = 12;

export const TRAINING_CAMPS: Record<TrainingCampId, TrainingCampConfig> = {
  ice: {
    id: 'ice',
    nameKey: 'training.ice',
    descKey: 'training.ice_desc',
    primaryStats: ['curveTech', 'aerodynamics'],
    statXpGain: 75,
    formDelta: 4,
    fatigueDelta: 22,
    costCoins: 40,
  },
  bike: {
    id: 'bike',
    nameKey: 'training.bike',
    descKey: 'training.bike_desc',
    primaryStats: ['lactateThreshold', 'pushPower'],
    statXpGain: 80,
    formDelta: 2,
    fatigueDelta: 26,
    costCoins: 35,
  },
  gym: {
    id: 'gym',
    nameKey: 'training.gym',
    descKey: 'training.gym_desc',
    primaryStats: ['explosiveStart', 'composure'],
    statXpGain: 75,
    formDelta: 3,
    fatigueDelta: 20,
    costCoins: 35,
  },
  weights: {
    id: 'weights',
    nameKey: 'training.weights',
    descKey: 'training.weights_desc',
    primaryStats: ['pushPower', 'explosiveStart'],
    statXpGain: 85,
    formDelta: -2,
    fatigueDelta: 30,
    costCoins: 50,
  },
};

export const TRAINING_CAMP_LIST: readonly TrainingCampConfig[] = [
  TRAINING_CAMPS.ice,
  TRAINING_CAMPS.bike,
  TRAINING_CAMPS.gym,
  TRAINING_CAMPS.weights,
];

export const REST_RECOVERY_CONFIG = {
  fatigueDrop: 35,
  formDelta: 3,
  costCoins: 0,
  dayAdvance: 1,
} as const;
