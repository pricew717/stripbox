import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FileText, Gauge, ImageOff, ScanEye } from 'lucide-react';
import { Dropzone } from '../components/Dropzone';
import { PasteQuickBar } from '../components/PasteQuickBar';
import { useWorkbench } from '../context/WorkbenchContext';
import { useLocale } from '../locales/useLocale';

const TOOL_ICONS = {
  '/exif': ScanEye,
  '/redact': ImageOff,
  '/compress': Gauge,
  '/pdf': FileText,
} as const;

export const HubView: React.FC = () => {
  const t = useLocale();
  const navigate = useNavigate();
  const { queueFileForRoute, showToast } = useWorkbench();

  const handleUniversalFiles = (files: File[]) => {
    const first = files[0];
    if (!first) return;
    const isPdf = first.type === 'application/pdf' || first.name.toLowerCase().endsWith('.pdf');
    if (isPdf) {
      queueFileForRoute(first, '/pdf');
      navigate('/pdf');
      return;
    }
    if (first.type.startsWith('image/') || /\.(jpe?g|png|webp|tiff?|avif)$/i.test(first.name)) {
      queueFileForRoute(first, '/exif');
      navigate('/exif');
      return;
    }
    showToast(t.common.errorUnsupportedFile, 'error');
  };

  return (
    <div className="mx-auto flex min-h-[calc(100vh-3.5rem)] w-full max-w-2xl flex-col justify-between gap-10 px-4 py-10 md:py-16">
      <div className="flex flex-col gap-6">
        <PasteQuickBar />

        <div className="text-center">
          <h1
            id="main-heading"
            tabIndex={-1}
            className="font-sans text-2xl font-semibold tracking-tight text-ink sm:text-3xl"
          >
            {t.hub.heading}
          </h1>
          <p className="mx-auto mt-2 max-w-lg font-sans text-sm leading-relaxed text-ink-muted">
            {t.hub.subheading}
          </p>
        </div>

        <Dropzone
          accept="image/*,.pdf,application/pdf"
          label={t.common.dropImageOrPdf}
          sublabel={t.hub.quickDropHint}
          onFiles={handleUniversalFiles}
        />

        {/* Compact 4-item inline tool row */}
        <nav
          aria-label="Tools"
          className="grid grid-cols-2 gap-2.5 sm:grid-cols-4"
        >
          {t.hub.tools.map((tool) => {
            const Icon = TOOL_ICONS[tool.route as keyof typeof TOOL_ICONS];
            return (
              <Link
                key={tool.route}
                to={tool.route}
                className="group flex flex-col gap-1.5 rounded-xl border border-hairline bg-surface p-3.5 transition-colors hover:border-hairline-strong hover:bg-surface-raised/50"
              >
                <div className="flex items-center gap-2 text-ink">
                  <Icon className="h-4 w-4 shrink-0 text-ink-muted transition-colors group-hover:text-ink" aria-hidden="true" />
                  <span className="font-sans text-sm font-medium">{tool.title}</span>
                </div>
                <p className="font-sans text-xs text-ink-muted">{tool.detail}</p>
              </Link>
            );
          })}
        </nav>
      </div>

      <footer className="flex items-center justify-center gap-6 border-t border-hairline pt-5 font-sans text-xs text-ink-muted">
        <a
          href={t.hub.footer.feedbackUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="transition-colors hover:text-ink"
        >
          {t.hub.footer.feedbackLabel}
        </a>
        <a
          href={t.hub.footer.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="transition-colors hover:text-ink"
        >
          {t.hub.footer.sourceLabel}
        </a>
      </footer>
    </div>
  );
};
