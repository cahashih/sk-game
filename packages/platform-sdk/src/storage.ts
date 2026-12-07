import type { YandexPlayerApi } from './types';

const MAX_CLOUD_BYTES = 190_000; // Stay safely under Yandex's 200 KB setData limit.

export interface Envelope<T> {
  updatedAt: number;
  payload: T;
}

export class HybridCloudStorage {
  private player: YandexPlayerApi | null = null;
  private namespace: string;

  constructor(namespace = 'yandex_game_save') {
    this.namespace = namespace;
  }

  public setPlayer(player: YandexPlayerApi | null): void {
    this.player = player;
  }

  private getLocalKey(key: string): string {
    return `${this.namespace}:${key}`;
  }

  private readLocal<T>(key: string): Envelope<T> | null {
    if (typeof localStorage === 'undefined') return null;
    try {
      const raw = localStorage.getItem(this.getLocalKey(key));
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Envelope<T>;
      if (parsed && typeof parsed.updatedAt === 'number' && 'payload' in parsed) {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  }

  private writeLocal<T>(key: string, envelope: Envelope<T>): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(this.getLocalKey(key), JSON.stringify(envelope));
    } catch {
      // Ignore storage quota errors in restricted browsing modes.
    }
  }

  public async load<T>(key: string, fallback: T): Promise<T> {
    const localEnv = this.readLocal<T>(key);
    let cloudEnv: Envelope<T> | null = null;

    if (this.player) {
      try {
        const raw = await this.player.getData([key]);
        const candidate = raw?.[key] as Envelope<T> | undefined;
        if (candidate && typeof candidate.updatedAt === 'number' && 'payload' in candidate) {
          cloudEnv = candidate;
        }
      } catch {
        // Fallback to localStorage cleanly.
      }
    }

    if (cloudEnv && localEnv) {
      return cloudEnv.updatedAt >= localEnv.updatedAt ? cloudEnv.payload : localEnv.payload;
    }
    if (cloudEnv) {
      this.writeLocal(key, cloudEnv);
      return cloudEnv.payload;
    }
    if (localEnv) {
      return localEnv.payload;
    }
    return fallback;
  }

  public async save<T>(key: string, payload: T, flush = false): Promise<boolean> {
    const envelope: Envelope<T> = {
      updatedAt: Date.now(),
      payload,
    };

    this.writeLocal(key, envelope);

    if (!this.player) return true;

    try {
      const serialized = JSON.stringify({ [key]: envelope });
      const byteLength =
        typeof TextEncoder !== 'undefined'
          ? new TextEncoder().encode(serialized).length
          : serialized.length;
      if (byteLength > MAX_CLOUD_BYTES) {
        return false;
      }
      await this.player.setData({ [key]: envelope }, flush);
      return true;
    } catch {
      return false;
    }
  }

  public clearLocal(key: string): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.removeItem(this.getLocalKey(key));
    } catch {
      // Ignore
    }
  }
}
