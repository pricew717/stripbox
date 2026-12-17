import React from 'react';
import { X } from 'lucide-react';
import { useWorkbench } from '../context/WorkbenchContext';
import { useLocale } from '../locales/useLocale';

export const StatusToast: React.FC = () => {
  const t = useLocale();
  const { toast, dismissToast } = useWorkbench();

  if (!toast) return null;

  const toneClasses =
    toast.tone === 'error'
      ? 'border-alert-border bg-alert-bg text-alert'
      : toast.tone === 'success'
        ? 'border-clean-border bg-clean-bg text-clean'
        : 'border-hairline-strong bg-surface text-ink';

  return (
    <div
      role={toast.tone === 'error' ? 'alert' : 'status'}
      aria-live={toast.tone === 'error' ? 'assertive' : 'polite'}
      className={[
        'fixed bottom-4 right-4 z-50 flex max-w-[calc(100vw-2rem)] items-center gap-3 rounded-xl border px-4 py-2.5 font-sans text-xs font-medium shadow-sm',
        toneClasses,
      ].join(' ')}
    >
      <span>{toast.message}</span>
      <button
        type="button"
        onClick={dismissToast}
        aria-label={t.common.dismiss}
        className="rounded p-0.5 text-ink-muted transition-colors hover:text-ink"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
};
