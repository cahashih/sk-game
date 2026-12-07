import type { AudioFocusGuard } from './audioGuard';
import type { PurchaseResult, RawYandexSdk, YandexPaymentsApi, YandexProduct } from './types';
import type { VkGamesAdapter } from './vkAdapter';

export interface PaymentsDeps {
  audioGuard: AudioFocusGuard;
  onGameplayPause: () => void;
  onGameplayResume: () => void;
}

export class PaymentsManager {
  private payments: YandexPaymentsApi | null = null;
  private vkAdapter: VkGamesAdapter | null = null;
  private catalog: YandexProduct[] = [];
  private deps: PaymentsDeps;

  constructor(deps: PaymentsDeps) {
    this.deps = deps;
  }

  public async init(sdk: RawYandexSdk | null): Promise<void> {
    this.vkAdapter = null;
    if (!sdk?.getPayments) {
      this.payments = null;
      this.catalog = [];
      return;
    }

    try {
      this.payments = await sdk.getPayments({ signed: false });
      this.catalog = (await this.payments.getCatalog()) ?? [];
    } catch {
      this.payments = null;
      this.catalog = [];
    }
  }

  public initVk(vkAdapter: VkGamesAdapter, catalog: YandexProduct[]): void {
    this.payments = null;
    this.vkAdapter = vkAdapter;
    this.catalog = catalog;
  }

  public setCatalog(catalog: YandexProduct[]): void {
    this.catalog = catalog;
  }

  public isAvailable(): boolean {
    return (this.payments !== null || this.vkAdapter !== null) && this.catalog.length > 0;
  }

  public getCatalog(): YandexProduct[] {
    return this.catalog;
  }

  public async restorePurchases(
    onGrant: (productId: string) => void,
    consumableIds: ReadonlySet<string> = new Set()
  ): Promise<string[]> {
    if (!this.payments) return [];
    const granted: string[] = [];
    try {
      const purchases = await this.payments.getPurchases();
      for (const purchase of purchases) {
        onGrant(purchase.productID);
        granted.push(purchase.productID);
        if (consumableIds.has(purchase.productID)) {
          try {
            await this.payments.consumePurchase(purchase.purchaseToken);
          } catch {
            // Safe ignore; will retry next boot if needed
          }
        }
      }
    } catch {
      // Graceful fallback
    }
    return granted;
  }

  public async purchase(
    productId: string,
    options?: { consume?: boolean }
  ): Promise<PurchaseResult> {
    if (this.vkAdapter) {
      this.deps.audioGuard.setAdOpen(true);
      this.deps.onGameplayPause();
      try {
        const res = await this.vkAdapter.purchase(productId);
        return {
          ok: res.ok,
          productId,
          error: res.error,
        };
      } finally {
        this.deps.audioGuard.setAdOpen(false);
        this.deps.onGameplayResume();
      }
    }

    if (!this.payments) {
      return { ok: false, productId, error: 'payments_unavailable' };
    }

    this.deps.audioGuard.setAdOpen(true);
    this.deps.onGameplayPause();

    try {
      const result = await this.payments.purchase({ id: productId });
      if (options?.consume) {
        await this.payments.consumePurchase(result.purchaseToken);
      }
      return {
        ok: true,
        productId: result.productID,
        purchaseToken: result.purchaseToken,
      };
    } catch (err) {
      return {
        ok: false,
        productId,
        error: String(err ?? 'purchase_cancelled'),
      };
    } finally {
      this.deps.audioGuard.setAdOpen(false);
      this.deps.onGameplayResume();
    }
  }
}
