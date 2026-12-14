import { ART_TIMEOUT_MS } from '../config/animation';

interface Asset {
  image: HTMLImageElement;
  ready: Promise<void>;
}
const cache = new Map<string, Asset>();
// A failed URL is retried on the next explicit warm-up, never on every animation frame.
const failed = new Set<string>();

function load(src: string, retry: boolean): Asset | null {
  if (typeof Image === 'undefined') return null;
  const cached = cache.get(src);
  if (cached) return cached;
  if (!retry && failed.has(src)) return null;
  failed.delete(src);
  const image = new Image();
  image.decoding = 'async';
  image.loading = 'eager';
  const ready = new Promise<void>((resolve) => {
    const done = (ok: boolean) => {
      clearTimeout(timer);
      image.onload = image.onerror = null;
      if (!ok && cache.get(src)?.image === image) {
        cache.delete(src);
        failed.add(src);
      }
      resolve();
    };
    const timer = setTimeout(() => done(false), ART_TIMEOUT_MS);
    image.onerror = () => done(false);
    image.onload = () => {
      if (!image.decode) done(true);
      else
        void image.decode().then(
          () => done(true),
          () => done(image.naturalWidth > 0)
        );
    };
  });
  const asset = { image, ready };
  cache.set(src, asset);
  image.src = src;
  return asset;
}

export function getArtImage(src: string): HTMLImageElement | null {
  const img = load(src, false)?.image;
  return img?.complete && img.naturalWidth > 0 ? img : null;
}

export async function preloadRaceArt(sources: readonly string[]): Promise<void> {
  await Promise.all(sources.map((src) => load(src, true)?.ready));
}
