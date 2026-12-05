import React from 'react';
import { useNavigate } from 'react-router-dom';
import { X } from 'lucide-react';
import { useWorkbench, type TargetToolRoute } from '../context/WorkbenchContext';
import { useLocale } from '../locales/useLocale';
import { formatBytes } from '../utils/format';

export const PasteQuickBar: React.FC = () => {
  const t = useLocale();
  const navigate = useNavigate();
  const { pastedHubImage, clearPastedHubImage, queueFileForRoute } = useWorkbench();

  if (!pastedHubImage) return null;

  const openIn = (route: TargetToolRoute) => {
    const file = pastedHubImage.file;
    clearPastedHubImage();
    queueFileForRoute(file, route);
    navigate(route);
  };

  return (
    <div
      role="region"
      aria-label={t.common.pasteBarLabel}
      className="flex flex-wrap items-center justify-between gap-3 border border-signal bg-surface-raised p-3"
    >
      <div className="flex items-center gap-3">
        <img
          src={pastedHubImage.previewUrl}
          alt={pastedHubImage.file.name}
          className="h-10 w-10 border border-hairline object-cover"
        />
        <div>
          <p className="font-mono text-[11px] font-semibold tracking-wider text-signal">
            {t.common.pasteBarLabel}
          </p>
          <p className="font-mono text-xs text-ink">
            {pastedHubImage.file.name} · {formatBytes(pastedHubImage.file.size)}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-[11px] text-ink-muted">{t.common.pasteOpenIn}</span>
        <button
          type="button"
          onClick={() => openIn('/redact')}
          className="border border-signal bg-signal px-2.5 py-1 font-mono text-xs font-semibold text-canvas hover:bg-signal-hover"
        >
          {t.nav.redact}
        </button>
        <button
          type="button"
          onClick={() => openIn('/exif')}
          className="border border-hairline-strong bg-surface px-2.5 py-1 font-mono text-xs text-ink hover:border-ink"
        >
          {t.nav.exif}
        </button>
        <button
          type="button"
          onClick={() => openIn('/compress')}
          className="border border-hairline-strong bg-surface px-2.5 py-1 font-mono text-xs text-ink hover:border-ink"
        >
          {t.nav.compress}
        </button>
        <button
          type="button"
          onClick={clearPastedHubImage}
          aria-label={t.common.dismiss}
          className="border border-hairline bg-canvas p-1.5 text-ink-muted hover:text-ink"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};
