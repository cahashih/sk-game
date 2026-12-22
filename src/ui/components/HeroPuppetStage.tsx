import { useEffect, useRef, useState } from 'react';
import { HeroPuppetRenderer } from '../../render/heroPuppetMesh';
import type { CareerState } from '../../types/domain';

export interface HeroPuppetStageProps {
  src: string;
  equippedGear: CareerState['equippedGear'];
  tinted: boolean;
}

/**
 * Displays the Style C hero cutout with real-time WebGL puppet deformation
 * (subtle breathing, weight shift, rigid head tilt, arm micro-sway; pinned skates).
 * Falls back seamlessly to the crisp <img> in SSR, reduced-motion, or non-WebGL contexts.
 */
export function HeroPuppetStage({ src, equippedGear, tinted }: HeroPuppetStageProps) {
  const figureRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<HeroPuppetRenderer | null>(null);
  const startMsRef = useRef(0);
  const [imgVersion, setImgVersion] = useState(0);
  const [puppetReady, setPuppetReady] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setPuppetReady(false);
      return;
    }
    const canvas = canvasRef.current;
    const figure = figureRef.current;
    if (!canvas || !figure) return;

    let renderer: HeroPuppetRenderer;
    try {
      renderer = new HeroPuppetRenderer(canvas);
    } catch {
      setPuppetReady(false);
      return;
    }
    rendererRef.current = renderer;

    const syncSize = () => {
      const rect = figure.getBoundingClientRect();
      renderer.resize(rect.width, rect.height);
    };
    syncSize();

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncSize) : null;
    ro?.observe(figure);

    let rafId = 0;
    startMsRef.current = performance.now();

    const loop = (nowMs: number) => {
      if (renderer.isLost()) {
        setPuppetReady(false);
        return;
      }
      if (!document.hidden) {
        const drew = renderer.render((nowMs - startMsRef.current) * 0.001);
        if (drew) setPuppetReady((prev) => (prev ? prev : true));
      }
      rafId = window.requestAnimationFrame(loop);
    };
    rafId = window.requestAnimationFrame(loop);

    return () => {
      window.cancelAnimationFrame(rafId);
      ro?.disconnect();
      renderer.dispose();
      rendererRef.current = null;
      setPuppetReady(false);
    };
  }, []);

  useEffect(() => {
    const renderer = rendererRef.current;
    const img = imgRef.current;
    if (!renderer || !img || !img.complete || img.naturalWidth === 0) return;
    if (renderer.setImage(img) && !document.hidden) {
      const drew = renderer.render((performance.now() - startMsRef.current) * 0.001);
      if (drew) setPuppetReady(true);
    }
  }, [src, imgVersion]);

  return (
    <div className="hub-hero__figure" ref={figureRef}>
      <img
        ref={imgRef}
        className={`hub-hero__img${puppetReady ? ' is-puppet-active' : ''}`}
        data-testid="hub-hero-img"
        data-gear-suit={equippedGear.suit}
        data-gear-boots={equippedGear.boots}
        data-gear-blades={equippedGear.blades}
        data-gear-visor={equippedGear.visor}
        data-gear-tinted={String(tinted)}
        src={src}
        alt=""
        draggable={false}
        decoding="async"
        onLoad={() => setImgVersion((v) => v + 1)}
      />
      <canvas
        ref={canvasRef}
        className={`hub-hero__puppet${puppetReady ? ' is-ready' : ''}`}
        data-testid="hub-hero-puppet"
        aria-hidden="true"
      />
    </div>
  );
}
