import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

let openModalCount = 0;

/**
 * Renders modal overlays on `document.body` so they stay centered in the
 * viewport even when opened from inside a scrollable screen container.
 * Falls back to inline rendering during SSR (`renderToStaticMarkup`).
 */
export function ModalPortal({
  open = true,
  onClose,
  children,
}: {
  open?: boolean;
  onClose?: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    openModalCount += 1;
    document.body.dataset.modalOpen = 'true';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && onClose) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      openModalCount = Math.max(0, openModalCount - 1);
      if (openModalCount === 0) {
        delete document.body.dataset.modalOpen;
      }
    };
  }, [open, onClose]);

  if (!open) return null;
  if (typeof document === 'undefined') {
    return <>{children}</>;
  }
  return createPortal(children, document.body);
}
