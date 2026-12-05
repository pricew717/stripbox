import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowUpRight, FileText, Gauge, ImageOff, ScanEye } from 'lucide-react';
import { Dropzone } from '../components/Dropzone';
import { PasteQuickBar } from '../components/PasteQuickBar';
import { useWorkbench } from '../context/WorkbenchContext';
import { useLocale } from '../locales/useLocale';

const CARD_ICONS = {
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
    <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-4 p-3 md:p-6">
      <PasteQuickBar />

      {/* Compact Workbench Header */}
      <section className="border border-hairline bg-surface p-4 md:p-5">
        <div className="flex flex-col justify-between gap-3 md:flex-row md:items-end">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-signal">
              {t.hub.quickDropTitle}
            </p>
            <h1
              id="main-heading"
              tabIndex={-1}
              className="mt-1 font-sans text-2xl font-bold tracking-tight text-ink md:text-3xl"
            >
              {t.hub.heading}
            </h1>
            <p className="mt-1 max-w-2xl font-sans text-sm text-ink-muted">
              {t.hub.subheading}
            </p>
          </div>
          <p className="font-mono text-[11px] tracking-wider text-ink-muted">
            {t.common.zeroBytesNotice}
          </p>
        </div>

        <div className="mt-4">
          <Dropzone
            accept="image/*,.pdf,application/pdf"
            label={t.common.dropImageOrPdf}
            sublabel={t.hub.quickDropHint}
            onFiles={handleUniversalFiles}
            compact
          />
        </div>
      </section>

      {/* 2x2 Architectural Tool Grid */}
      <section aria-label="Sanitization Tools" className="grid grid-cols-1 gap-px border border-hairline bg-hairline md:grid-cols-2">
        {t.hub.cards.map((card) => {
          const Icon = CARD_ICONS[card.route as keyof typeof CARD_ICONS];
          return (
            <Link
              key={card.route}
              to={card.route}
              className="group flex flex-col justify-between bg-surface p-5 transition-colors hover:bg-surface-raised"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-8 w-8 items-center justify-center border border-hairline-strong bg-canvas text-signal">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="font-mono text-xs tracking-widest text-ink-muted">
                      MODULE {card.index}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <kbd className="border border-hairline-strong bg-canvas px-1.5 py-0.5 font-mono text-[11px] text-ink-muted">
                      {card.shortcut}
                    </kbd>
                    <ArrowUpRight
                      className="h-4 w-4 text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-signal"
                      aria-hidden="true"
                    />
                  </div>
                </div>

                <h2 className="mt-4 font-sans text-lg font-semibold tracking-tight text-ink">
                  {card.title}
                </h2>
                <p className="mt-1 font-sans text-sm text-ink-muted">{card.summary}</p>
              </div>

              <div className="mt-5 border-t border-hairline pt-3 font-mono text-[11px] tracking-wider text-ink-muted group-hover:text-ink">
                {card.spec}
              </div>
            </Link>
          );
        })}
      </section>

      {/* Bottom Technical Datasheet Strip */}
      <section
        aria-label="Technical Architecture Datasheet"
        className="grid grid-cols-1 gap-px border border-hairline bg-hairline md:grid-cols-3"
      >
        {t.hub.datasheet.map((entry) => (
          <div key={entry.code} className="bg-surface p-4">
            <h2 className="font-mono text-[11px] font-semibold tracking-wider text-signal">
              {entry.code}
            </h2>
            <p className="mt-1.5 font-sans text-xs leading-relaxed text-ink-muted">
              {entry.body}
            </p>
          </div>
        ))}
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-3 font-mono text-[11px] tracking-wider text-ink-muted">
        <span>{t.hub.footer.brand}</span>
        <div className="flex items-center gap-4">
          <a
            href={t.hub.footer.feedbackUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-ink-muted transition-colors hover:text-signal"
          >
            <span>{t.hub.footer.feedbackLabel}</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
          <a
            href={t.hub.footer.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-ink-muted transition-colors hover:text-signal"
          >
            <span>{t.hub.footer.sourceLabel}</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
      </footer>
    </div>
  );
};
