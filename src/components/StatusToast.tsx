import React from 'react';
import { X } from 'lucide-react';
import { useWorkbench } from '../context/WorkbenchContext';
import { useLocale } from '../locales/useLocale';

export const StatusToast: React.FC = () => {
  const t = useLocale();
  const { toast, dismissToast } = useWorkbench();

  if (!toast) return null;

  const borderTone =
    toast.tone === 'error'
      ? 'border-alert text-alert'
      : toast.tone === 'success'
        ? 'border-led text-led'
        : 'border-signal text-signal';

  return (
    <div
      role={toast.tone === 'error' ? 'alert' : 'status'}
      aria-live={toast.tone === 'error' ? 'assertive' : 'polite'}
      className={[
        'fixed bottom-4 right-4 z-50 flex items-center gap-3 border bg-surface-raised px-3.5 py-2.5 font-mono text-xs shadow-none',
        borderTone,
      ].join(' ')}
    >
      <span className="text-ink">{toast.message}</span>
      <button
        type="button"
        onClick={dismissToast}
        aria-label={t.common.dismiss}
        className="p-0.5 text-ink-muted hover:text-ink"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
};
