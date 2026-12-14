import type { CSSProperties, ImgHTMLAttributes } from 'react';

export interface ArtIconProps extends Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src: string;
  /**
   * Fixed square size (px or any CSS length). Omit it to let the layout's CSS
   * classes size the icon (inline styles would otherwise win over the stylesheet).
   */
  size?: number | string;
}

/**
 * Decorative WebP icon from the 3D art pack. Never draggable (game guardrail),
 * never a text-selection anchor, hidden from assistive tech unless `alt` is given.
 */
export function ArtIcon({ src, size, alt = '', className, style, ...rest }: ArtIconProps) {
  const sized: CSSProperties | undefined =
    size === undefined ? undefined : { width: typeof size === 'number' ? `${size}px` : size };
  const aspect: CSSProperties | undefined =
    size === undefined ? undefined : { aspectRatio: '1 / 1', height: 'auto' };
  return (
    <img
      src={src}
      alt={alt}
      draggable={false}
      decoding="async"
      aria-hidden={alt ? undefined : true}
      className={className}
      style={{ ...sized, ...aspect, ...style }}
      {...rest}
    />
  );
}
