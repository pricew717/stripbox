import React from 'react';
import { useLocale } from '../locales/useLocale';

export const Footer: React.FC = () => {
  const t = useLocale();

  return (
    <footer className="border-t border-hairline bg-surface/60">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 font-sans text-[13px] text-ink-muted">
        <span>{t.hub.footer.note}</span>
        <div className="flex items-center gap-5">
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
        </div>
      </div>
    </footer>
  );
};
