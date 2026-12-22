import type { SupportedLang, YandexProduct, LeaderboardEntry } from '@yandex-sdk';

export type DistanceId =
  | '500m'
  | '1000m'
  | '1500m'
  | '3000m'
  | '5000m'
  | '10000m'
  | 'mass_start'
  | 'team_pursuit';

export type TrackLengthPreset = 333 | 400 | 450 | 500 | number;
export type LaneId = 'inner' | 'outer';
export type ArmbandColor = 'white' | 'red';
export type PaceMode = 'eco' | 'cruise' | 'spurt';
export type SkaterCategory = 'men' | 'women';
export type CameraPreference = 'auto' | 'tv_oval' | 'chase_cam' | 'ice_level';

export type EvskRankId =
  | 'none'
  | '3_jun'
  | '2_jun'
  | '1_jun'
  | '3_adult'
  | '2_adult'
  | '1_adult'
  | 'kms'
  | 'ms'
  | 'msmk'
  | 'wr';

export type AthleteStatKey =
  | 'explosiveStart'
  | 'pushPower'
  | 'curveTech'
  | 'lactateThreshold'
  | 'aerodynamics'
  | 'composure';

export type CoachArchetypeId =
  | 'sprinter_tech'
  | 'stayer_strategist'
  | 'biomechanic'
  | 'veteran_mentor';

export type IceHardness = 'soft' | 'medium' | 'hard';
export type BladeBendPreset = IceHardness;
export type TrainingCampId = 'ice' | 'bike' | 'gym' | 'weights';
export type GearSlot = 'blades' | 'boots' | 'suit' | 'visor';

/** The 9 animated skater skins shipped in the race sprite pack (`public/race/skater_*`). */
export type SkaterSkinId =
  | 'player'
  | 'female'
  | 'gold_pro'
  | 'rival'
  | 'rival_female'
  | 'rival_orange'
  | 'rival_iceblue'
  | 'rival_canada'
  | 'rival_japan';

/** Broadcast backdrop style picked per arena and weather. */
export type RacePanoramaId =
  | 'indoor'
  | 'outdoor'
  | 'arctic_aurora'
  | 'alpine_day'
  | 'winter_day'
  | 'world_cup'
  | 'snowstorm'
  | 'sunset';

export interface StadiumMediaManifest {
  localPath: string;
  fallbackSvgPath: string;
  sourceUrl: string;
  author: string;
  license: string;
  title: string;
}

export type StadiumRegionId = 'nw' | 'center' | 'ural_siberia' | 'fareast' | 'world';

export interface StadiumConfig {
  id: string;
  nameKey: string;
  cityKey: string;
  countryKey: string;
  descKey: string;
  region?: StadiumRegionId;
  lapLengthM: number;
  availableTrackLengthsM: number[];
  altitudeM: number;
  iceTempC: number;
  iceHardness: IceHardness;
  indoor: boolean;
  baseWindMs: number;
  crowdPressure: number;
  iceQualityStars: 1 | 2 | 3 | 4 | 5;
  hasElectronicTiming: boolean;
  maxEvskRank: EvskRankId;
  unlockCostCoins: number;
  requiredRank: EvskRankId;
  geo: { lat: number; lon: number };
  mapCoords: { x: number; y: number };
  media: StadiumMediaManifest;
}

export interface TrackGeometry {
  lapLengthM: number;
  laneWidthM: number;
  straightLengthM: number;
  innerCurveRadiusM: number;
  outerCurveRadiusM: number;
  innerLapM: number;
  outerLapM: number;
  crossoverZone: { startS: number; endS: number };
  segmentLengthS: { straightM: number; curveM: number };
}

export interface SkaterProfile {
  faceId?: number;
  id: string;
  name: string;
  category: SkaterCategory;
  stats: Record<AthleteStatKey, number>;
  form: number;
  fatigue: number;
  bladeSharpnessPct: number;
  bladeBend: BladeBendPreset;
  gearMultipliers: {
    glideBonus: number;
    curveGripBonus: number;
    aeroBonus: number;
    pushBonus: number;
  };
  suitColorHex?: string;
}

export interface GhostRun {
  v: 1;
  playerName: string;
  stadiumId: string;
  distanceId: DistanceId;
  lapLengthM: number;
  finishTimeCs: number;
  splitsCs: number[];
  samples: number[];
}

export interface RemoteHumanSlotConfig {
  playerId: string;
  name: string;
  faceId?: number;
  skin?: SkaterSkinId;
  suitColorHex?: string;
  lane: LaneId;
  packSlot?: number;
  teamId?: 'player' | 'opponent';
}

export type RaceStartDraw =
  | { kind: 'paired'; lane: LaneId; armband: ArmbandColor }
  | { kind: 'mass_start'; packSlot: number; packSize: number }
  | { kind: 'team_pursuit'; straight: 'finish' | 'back' };

export interface RaceInitParams {
  distanceId: DistanceId;
  stadium: StadiumConfig;
  trackLengthOverrideM?: number;
  playerProfile: SkaterProfile;
  opponentProfile: SkaterProfile;
  ghostRun?: GhostRun | null;
  category: SkaterCategory;
  cameraPref: CameraPreference;
  coachId: CoachArchetypeId;
  assistantCoachId?: CoachArchetypeId | null;
  playerStartLane?: LaneId;
  playerPackSlot?: number;
  playerStartStraight?: 'finish' | 'back';
  omitBotOpponent?: boolean;
  remoteHumanSlots?: Record<string, RemoteHumanSlotConfig>;
  seed?: number;
}

export type RacePhase =
  | 'countdown'
  | 'marks'
  | 'ready'
  | 'hold'
  | 'running'
  | 'photofinish'
  | 'finished'
  | 'dq';

export type RaceSimEventType =
  | 'marks'
  | 'ready'
  | 'gun'
  | 'false_start'
  | 'dq'
  | 'push_perfect'
  | 'push_good'
  | 'push_miss'
  | 'turn_enter'
  | 'turn_fall'
  | 'skater_knockdown'
  | 'crossover_enter'
  | 'crossover_complete'
  | 'crossover_violation'
  | 'block_hit'
  | 'bell_lap'
  | 'bonk'
  | 'photofinish'
  | 'finish';

export interface RaceSimEvent {
  type: RaceSimEventType;
  skaterId: string;
  timeSec: number;
  detail?: string;
}

export interface RaceSkaterState {
  windHeadMs?: number;
  turnLine?: 'cut' | 'clean' | 'wide';
  turnFeedbackSec?: number;
  id: string;
  name: string;
  isPlayer: boolean;
  isGhost: boolean;
  isHuman?: boolean;
  isRemoteHuman?: boolean;
  remotePlayerId?: string;
  packSlot?: number;
  teamId?: 'player' | 'opponent';
  lane: LaneId;
  armband: ArmbandColor;
  distanceM: number;
  targetDistanceM: number;
  lapProgress: number;
  currentLap: number;
  totalLaps: number;
  sAlongOval: number;
  lateralOffsetM: number;
  speedMs: number;
  cadenceRpm: number;
  paceMode: PaceMode;
  lactatePct: number;
  staminaPct?: number;
  deliveredPower?: number;
  steadyPower?: number;
  faceId?: number;
  heartRateBpm: number;
  inDraft: boolean;
  isBonked: boolean;
  stumbleTimerSec: number;
  fallRemaining?: number;
  fallCause?: 'trip' | 'knockdown';
  boosting?: boolean;
  boostHeat?: number;
  falseStarts: number;
  warnings: number;
  penaltyTimeSec?: number;
  disqualReason: string | null;
  splitsSec: number[];
  finishTimeSec: number | null;
  sprintPoints: number;
}

export interface RaceSimulationState {
  control?: {
    powerPct: number;
    taps: number;
    starting: boolean;
    turn: 'idle' | 'approach' | 'open' | 'locked' | 'fall';
    seconds: number;
    fallRemaining: number;
    boosting?: boolean;
    boostHeat?: number;
  };
  phase: RacePhase;
  distanceId: DistanceId;
  category: SkaterCategory;
  stadiumId: string;
  geometry: TrackGeometry;
  raceClockSec: number;
  holdElapsedSec: number;
  holdTargetSec: number;
  timeScale: number;
  tacticalReason: 'normal' | 'cruise_compression' | 'crossover_focus' | 'bell_lap' | 'finish_sprint';
  rhythmCursor: number;
  rhythmWindow: { center: number; halfWidth: number };
  mustSwapThisStraight: boolean;
  crossoverCompletedForLap: number;
  activeCoachId: CoachArchetypeId;
  assistantCoachId: CoachArchetypeId | null;
  coachSplitDeltaSec: number | null;
  cameraPref: CameraPreference;
  skaters: RaceSkaterState[];
  events: RaceSimEvent[];
  lastReactionSec: number | null;
  startDraw?: RaceStartDraw;
  hasLiveHumanPeer?: boolean;
}

export interface RaceInputState {
  /** Omitted by legacy callers which score manual strokes. */
  powerPct?: number;
  pushTriggered: boolean;
  paceMode: PaceMode;
  swapLaneRequested: boolean;
  steerLateral: number;
  boostRequested?: boolean;
}

export interface DistanceConfig {
  id: DistanceId;
  nameKey: string;
  descKey: string;
  nominalMetersMen: number;
  nominalMetersWomen: number;
  fixedLapCount?: { men: number; women: number };
  hasCrossovers: boolean;
  omitFirstStraightCrossover: boolean;
  supportsChaseCam: boolean;
  supportsTacticalCompression: boolean;
  tacticalScale: number;
  intermediateSprintLaps: number[];
  skatersPerTeam: number;
  packSize: number;
  officialEvskCategories: SkaterCategory[];
  womenExhibitionOnly?: boolean;
  baseCoinReward: number;
  baseRatingReward: number;
}

export interface TrackPresetConfig {
  id: string;
  lengthM: number;
  labelKey: string;
  descriptionKey: string;
  baseCurveRadiusM: number;
}

export interface TrainingCampConfig {
  id: TrainingCampId;
  nameKey: string;
  descKey: string;
  primaryStats: AthleteStatKey[];
  statXpGain: number;
  formDelta: number;
  fatigueDelta: number;
  costCoins: number;
}

export interface EquipmentItemConfig {
  id: string;
  slot: GearSlot;
  tier: 1 | 2 | 3 | 4;
  nameKey: string;
  descKey: string;
  costCoins: number;
  requiredRank: EvskRankId;
  glideBonus: number;
  curveGripBonus: number;
  aeroBonus: number;
  pushBonus: number;
  isPremiumCosmetic?: boolean;
}

export interface CoachConfig {
  id: CoachArchetypeId;
  nameKey: string;
  titleKey: string;
  descKey: string;
  perkKey: string;
  stars: 1 | 2 | 3;
  contractFeeCoins: number;
  contractRaces: number;
  statMultipliers: Partial<Record<AthleteStatKey, number>>;
  upgradeDiscountStats: AthleteStatKey[];
  upgradeDiscountRatio: number;
  campXpBonusRatio: number;
  fatigueRecoveryBonus: number;
  bladeTuningFree: boolean;
  startWindowBonusSec: number;
  rhythmForgivenessBonus: number;
  hasSplitBoard: boolean;
  hasIdealLineOverlay: boolean;
}

export interface EvskRankMeta {
  id: EvskRankId;
  order: number;
  shortKey: string;
  nameKey: string;
  coinBonus: number;
  ratingBonus: number;
  requiresElectronicTiming: boolean;
}

export type EvskVenueClass =
  | 'outdoor_lowland'
  | 'outdoor_highland'
  | 'indoor_lowland'
  | 'indoor_highland';

export interface EvskEvaluationResult {
  achievedRank: EvskRankId;
  uncappedRank: EvskRankId;
  wasCappedByArena: boolean;
  isPersonalBest: boolean;
  nextRank: EvskRankId | null;
  deltaToNextSec: number | null;
  venueClass?: EvskVenueClass;
}

export type RewardedPlacementId =
  | 'emergency_sharpen'
  | 'double_coins'
  | 'instant_recovery'
  | 'false_start_retry';

export type IapProductId =
  | 'no_ads'
  | 'junior_pro_pack'
  | 'second_coach_slot'
  | 'gold_clap_blades'
  | 'aero_pro_suit';

export interface ShopProductConfig {
  id: IapProductId;
  nameKey: string;
  descKey: string;
  priceLabelKey: string;
  yandexProduct: YandexProduct;
  consumable: boolean;
  grantsCoins?: number;
  grantsGearIds?: string[];
  unlocksNoAds?: boolean;
  unlocksSecondCoach?: boolean;
}

export interface RewardedPlacementConfig {
  id: RewardedPlacementId;
  nameKey: string;
  descKey: string;
}

export interface PersonalBestRecord {
  timeSec: number;
  stadiumId: string;
  lapLengthM: number;
  achievedAt: number;
  evskRank: EvskRankId;
}

export type EventRhythm = 'daily_24h' | 'weekend_48h' | 'weekend_72h' | 'major_7d';

export interface EventTrophyRecord {
  eventId: string;
  templateId: string;
  stadiumId: string;
  distanceId: DistanceId;
  rank: number;
  totalParticipants: number;
  tier: string;
  trophyId: string;
  awardedAt: number;
}

export interface CareerState {
  faces?: Partial<Record<SkaterCategory, number>>;
  version: 1;
  playerName: string;
  category: SkaterCategory;
  lang: SupportedLang;
  soundMuted: boolean;
  cameraPref: CameraPreference;
  coins: number;
  ratingPoints: number;
  day: number;
  currentRank: EvskRankId;
  stats: Record<AthleteStatKey, number>;
  statXp: Record<AthleteStatKey, number>;
  form: number;
  fatigue: number;
  selectedStadiumId: string;
  selectedDistanceId: DistanceId;
  selectedTrackLengthM: number;
  unlockedStadiumIds: string[];
  activeCoachId: CoachArchetypeId;
  assistantCoachId: CoachArchetypeId | null;
  coachContractRacesLeft: number;
  secondCoachSlotUnlocked: boolean;
  noAdsOwned: boolean;
  ownedGearIds: string[];
  equippedGear: Record<GearSlot, string>;
  starterHeelLocked?: boolean;
  followBody?: boolean;
  bladeSharpnessPct: number;
  bladeBend: BladeBendPreset;
  emergencySharpenCharges: number;
  personalBests: Partial<Record<DistanceId, PersonalBestRecord>>;
  stadiumRecords: Record<string, Partial<Record<DistanceId, number>>>;
  savedGhosts: Record<string, GhostRun>;
  earnedEvskBadges: EvskRankId[];
  eventTrophies?: EventTrophyRecord[];
  claimedEventRewardIds?: string[];
}

export interface RankSharePayload {
  rank: EvskRankId;
  distanceId: DistanceId;
  stadiumId: string;
  timeSec: number;
}

export interface MockOverlayState {
  type: 'rewarded' | 'interstitial' | 'iap' | 'wall_share' | 'invite';
  title: string;
  subtitle: string;
  productId?: string;
  placement?: RewardedPlacementId;
  shareMessage?: string;
}

export type { SupportedLang, YandexProduct, LeaderboardEntry };

export type FootSide = 'L' | 'R';
