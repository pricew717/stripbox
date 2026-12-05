import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { useWorkbench } from '../context/WorkbenchContext';
import { useLocale } from '../locales/useLocale';

interface VerifyModalProps {
  open: boolean;
  onClose: () => void;
}

export const VerifyModal: React.FC<VerifyModalProps> = ({ open, onClose }) => {
  const t = useLocale();
  const { offlineReady, isOnline } = useWorkbench();
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };

    dialog.addEventListener('close', handleClose);
    return () => dialog.removeEventListener('close', handleClose);
  }, [onClose]);

  // Light-dismiss fallback when closedby="any" is unsupported (e.g., Safari)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;

    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };

    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e) && dialog.open) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', onPointerDown);
    dialog.addEventListener('pointerup', onPointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', onPointerDown);
      dialog.removeEventListener('pointerup', onPointerUp);
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className="nt-modal"
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-hairline bg-surface-raised px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 shrink-0 bg-led" aria-hidden="true" />
          <h1
            id={titleId}
            className="font-mono text-xs font-bold tracking-wider text-ink"
          >
            {t.verifyModal.title}
          </h1>
        </div>

        <form method="dialog">
          <button
            type="submit"
            aria-label={t.verifyModal.closeLabel}
            className="flex h-7 w-7 items-center justify-center border border-hairline bg-canvas text-ink-muted hover:border-ink hover:text-ink"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </form>
      </div>

      {/* Live Telemetry Readout */}
      <div className="grid grid-cols-1 gap-px border-b border-hairline bg-hairline sm:grid-cols-3">
        <div className="bg-canvas p-3">
          <p className="font-mono text-[10px] tracking-wider text-ink-muted">
            {t.verifyModal.cacheStatusLabel}
          </p>
          <p className="mt-1 font-mono text-xs font-semibold text-led">
            {offlineReady ? t.verifyModal.cacheReady : t.verifyModal.cachePending}
          </p>
        </div>
        <div className="bg-canvas p-3">
          <p className="font-mono text-[10px] tracking-wider text-ink-muted">
            {t.verifyModal.networkLabel}
          </p>
          <p
            className={[
              'mt-1 font-mono text-xs font-semibold',
              isOnline ? 'text-ink' : 'text-led',
            ].join(' ')}
          >
            {isOnline ? t.verifyModal.networkOnline : t.verifyModal.networkOffline}
          </p>
        </div>
        <div className="bg-canvas p-3">
          <p className="font-mono text-[10px] tracking-wider text-ink-muted">
            {t.verifyModal.uploadedLabel}
          </p>
          <p className="mt-1 font-mono text-xs font-semibold text-ink">
            {t.verifyModal.uploadedValue}
          </p>
        </div>
      </div>

      {/* 2-Step Verification Instructions */}
      <div className="flex flex-col gap-3 p-4">
        {t.verifyModal.steps.map((step) => (
          <div key={step.index} className="border border-hairline bg-canvas p-3">
            <div className="flex items-center gap-2">
              <span className="border border-signal px-1.5 py-0.5 font-mono text-[10px] font-semibold text-signal">
                {step.index}
              </span>
              <h2 className="font-mono text-xs font-semibold tracking-wider text-ink">
                {step.title}
              </h2>
            </div>
            <p className="mt-2 font-sans text-xs leading-relaxed text-ink-muted">
              {step.body}
            </p>
          </div>
        ))}
      </div>

      {/* Footer */}
      <div className="flex justify-end border-t border-hairline bg-surface-raised px-4 py-3">
        <form method="dialog">
          <button
            type="submit"
            autoFocus
            className="border border-signal bg-signal px-4 py-1.5 font-mono text-xs font-semibold tracking-wider text-canvas hover:bg-signal-hover"
          >
            {t.verifyModal.closeLabel}
          </button>
        </form>
      </div>
    </dialog>
  );
};
