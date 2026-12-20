import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface ModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}

/**
 * A dialog, presented as a sheet.
 *
 * On a phone it rises from the bottom edge with a grabber, its own surface and the
 * actions pinned to the bottom within thumb reach; on a wide screen it settles into
 * the middle as a card. Same behaviour either way: Escape closes, focus moves into
 * the sheet, and the page behind it does not scroll.
 */
export function Modal({ open, title, onClose, children, footer }: ModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  // Rendered into <body>: a transformed ancestor (the page's entry transition) would
  // otherwise become the containing block for position:fixed and push the overlay
  // off the viewport on a scrolled page.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
      <button
        type="button"
        aria-label="Close"
        className="sheet-scrim absolute inset-0 cursor-default"
        onClick={onClose}
        tabIndex={-1}
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className="sheet relative z-10 flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden pb-[var(--safe-bottom)] sm:max-h-[85vh] sm:pb-0"
      >
        <div className="sm:hidden">
          <div className="sheet-grabber" />
        </div>
        <header className="flex shrink-0 items-center justify-between gap-4 px-5 pb-3 pt-1 sm:border-b sm:pb-4 sm:pt-4">
          <h2 className="text-title-sm font-semibold">{title}</h2>
          <button type="button" onClick={onClose} className="app-bar-btn -me-2" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">{children}</div>
        {footer ? (
          <footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t px-5 py-3">{footer}</footer>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
