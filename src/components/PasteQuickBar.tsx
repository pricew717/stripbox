import React from 'react';
import { useNavigate } from 'react-router-dom';
import { X } from 'lucide-react';
import { useWorkbench, type TargetToolRoute } from '../context/WorkbenchContext';
import { useLocale } from '../locales/useLocale';
import { formatBytes } from '../utils/format';

export const PasteQuickBar: React.FC = () => {
  const t = useLocale();
  const navigate = useNavigate();
  const { pastedHubImage, clearPastedHubImage, activeImage, setActiveImage, clearActiveImage } =
    useWorkbench();

  if (!pastedHubImage) return null;

  const openIn = (route: TargetToolRoute) => {
    const file = pastedHubImage.file;
    clearPastedHubImage();
    if (!activeImage || activeImage.file !== file) {
      setActiveImage(file);
    }
    navigate(route);
  };

  const handleDismiss = () => {
    const file = pastedHubImage.file;
    clearPastedHubImage();
    if (activeImage && activeImage.file === file) {
      clearActiveImage();
    }
  };

  return (
    <div
      role="region"
      aria-label={t.common.pasteBarLabel}
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hairline-strong bg-surface p-3.5"
    >
      <div className="flex items-center gap-3">
        <img
          src={pastedHubImage.previewUrl}
          alt={pastedHubImage.file.name}
          className="h-10 w-10 rounded-lg border border-hairline object-cover"
        />
        <div>
          <p className="font-sans text-xs font-medium text-ink">
            {t.common.pasteBarLabel}
          </p>
          <p className="font-mono text-xs text-ink-muted">
            {pastedHubImage.file.name} · {formatBytes(pastedHubImage.file.size)}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="font-sans text-xs text-ink-muted">{t.common.pasteOpenIn}</span>
        <button
          type="button"
          onClick={() => openIn('/redact')}
          className="rounded-lg bg-action px-3 py-1.5 font-sans text-xs font-medium text-action-ink transition-colors hover:bg-action-hover"
        >
          {t.nav.redact}
        </button>
        <button
          type="button"
          onClick={() => openIn('/exif')}
          className="rounded-lg border border-hairline-strong bg-surface px-3 py-1.5 font-sans text-xs font-medium text-ink transition-colors hover:bg-surface-raised"
        >
          {t.nav.exif}
        </button>
        <button
          type="button"
          onClick={() => openIn('/compress')}
          className="rounded-lg border border-hairline-strong bg-surface px-3 py-1.5 font-sans text-xs font-medium text-ink transition-colors hover:bg-surface-raised"
        >
          {t.nav.compress}
        </button>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label={t.common.dismiss}
          className="rounded-lg border border-hairline bg-canvas p-1.5 text-ink-muted transition-colors hover:text-ink"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};
