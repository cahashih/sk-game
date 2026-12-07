import type {
  IapProductId,
  RewardedPlacementConfig,
  RewardedPlacementId,
  ShopProductConfig,
} from '../types/domain';

export const IAP_PRODUCTS: Record<IapProductId, ShopProductConfig> = {
  no_ads: {
    id: 'no_ads',
    nameKey: 'shop.iap_no_ads_name',
    descKey: 'shop.iap_no_ads_desc',
    priceLabelKey: 'shop.iap_no_ads_price',
    consumable: false,
    unlocksNoAds: true,
    yandexProduct: {
      id: 'no_ads',
      title: 'No Ads',
      description: 'Disable interstitial ads between races permanently.',
      price: '99 ₽',
      priceValue: '99',
      priceCurrencyCode: 'RUB',
    },
  },
  junior_pro_pack: {
    id: 'junior_pro_pack',
    nameKey: 'shop.iap_junior_pro_pack_name',
    descKey: 'shop.iap_junior_pro_pack_desc',
    priceLabelKey: 'shop.iap_junior_pro_pack_price',
    consumable: false,
    grantsCoins: 1500,
    grantsGearIds: ['boots_t3_carbon_custom', 'suit_t3_national_aero'],
    yandexProduct: {
      id: 'junior_pro_pack',
      title: 'Junior Pro Pack',
      description: '1500 coins + Carbon Custom Boots & National Aero Skinsuit.',
      price: '149 ₽',
      priceValue: '149',
      priceCurrencyCode: 'RUB',
    },
  },
  second_coach_slot: {
    id: 'second_coach_slot',
    nameKey: 'shop.iap_second_coach_slot_name',
    descKey: 'shop.iap_second_coach_slot_desc',
    priceLabelKey: 'shop.iap_second_coach_slot_price',
    consumable: false,
    unlocksSecondCoach: true,
    yandexProduct: {
      id: 'second_coach_slot',
      title: 'Assistant Coach Slot',
      description: 'Unlock a permanent second coach slot for dual race perks.',
      price: '199 ₽',
      priceValue: '199',
      priceCurrencyCode: 'RUB',
    },
  },
  gold_clap_blades: {
    id: 'gold_clap_blades',
    nameKey: 'shop.iap_gold_clap_blades_name',
    descKey: 'shop.iap_gold_clap_blades_desc',
    priceLabelKey: 'shop.iap_gold_clap_blades_price',
    consumable: false,
    grantsGearIds: ['blades_t4_gold_clap'],
    yandexProduct: {
      id: 'gold_clap_blades',
      title: 'Gold Edition Clap Blades',
      description: 'Prestige titanium-gold clap blades with elite glide and grip.',
      price: '129 ₽',
      priceValue: '129',
      priceCurrencyCode: 'RUB',
    },
  },
  aero_pro_suit: {
    id: 'aero_pro_suit',
    nameKey: 'shop.iap_aero_pro_suit_name',
    descKey: 'shop.iap_aero_pro_suit_desc',
    priceLabelKey: 'shop.iap_aero_pro_suit_price',
    consumable: false,
    grantsGearIds: ['suit_t4_aero_pro'],
    yandexProduct: {
      id: 'aero_pro_suit',
      title: 'Aero Pro Carbon Skinsuit',
      description: 'Wind-tunnel carbon-weave skinsuit with maximum drag reduction.',
      price: '129 ₽',
      priceValue: '129',
      priceCurrencyCode: 'RUB',
    },
  },
};

export const IAP_PRODUCT_LIST: readonly ShopProductConfig[] = [
  IAP_PRODUCTS.no_ads,
  IAP_PRODUCTS.junior_pro_pack,
  IAP_PRODUCTS.second_coach_slot,
  IAP_PRODUCTS.gold_clap_blades,
  IAP_PRODUCTS.aero_pro_suit,
];

export const REWARDED_PLACEMENTS: Record<RewardedPlacementId, RewardedPlacementConfig> = {
  emergency_sharpen: {
    id: 'emergency_sharpen',
    nameKey: 'shop.rew_emergency_sharpen_name',
    descKey: 'shop.rew_emergency_sharpen_desc',
  },
  double_coins: {
    id: 'double_coins',
    nameKey: 'shop.rew_double_coins_name',
    descKey: 'shop.rew_double_coins_desc',
  },
  instant_recovery: {
    id: 'instant_recovery',
    nameKey: 'shop.rew_instant_recovery_name',
    descKey: 'shop.rew_instant_recovery_desc',
  },
  false_start_retry: {
    id: 'false_start_retry',
    nameKey: 'shop.rew_false_start_retry_name',
    descKey: 'shop.rew_false_start_retry_desc',
  },
};

export const REWARDED_PLACEMENT_LIST: readonly RewardedPlacementConfig[] = [
  REWARDED_PLACEMENTS.emergency_sharpen,
  REWARDED_PLACEMENTS.double_coins,
  REWARDED_PLACEMENTS.instant_recovery,
  REWARDED_PLACEMENTS.false_start_retry,
];
