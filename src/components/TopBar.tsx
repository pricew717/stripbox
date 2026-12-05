import React, { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { FileText, Gauge, ImageOff, ScanEye } from 'lucide-react';
import { useLocale } from '../locales/useLocale';
import { useWorkbench } from '../context/WorkbenchContext';
import { VerifyModal } from './VerifyModal';

export const TopBar: React.FC = () => {
  const t = useLocale();
  const { offlineReady, isOnline } = useWorkbench();
  const [verifyOpen, setVerifyOpen] = useState(false);

  const navItems = [
    { to: '/exif', label: t.nav.exif, shortcut: '1', icon: ScanEye },
    { to: '/redact', label: t.nav.redact, shortcut: '2', icon: ImageOff },
    { to: '/compress', label: t.nav.compress, shortcut: '3', icon: Gauge },
    { to: '/pdf', label: t.nav.pdf, shortcut: '4', icon: FileText },
  ] as const;

  const statusLabel = !isOnline
    ? t.brand.statusOffline
    : offlineReady
      ? t.brand.statusOfflineReady
      : t.brand.statusLocal;

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-hairline bg-canvas">
        <a
          href="#main-content"
          className="visually-hidden fixed left-2 top-2 z-50 border border-signal bg-surface px-3 py-1.5 font-mono text-xs uppercase text-ink"
        >
          {t.brand.skipToContent}
        </a>

        <div className="mx-auto flex max-w-[1600px] flex-col md:h-12 md:flex-row md:items-center md:justify-between md:px-4">
          {/* Top Row (Mobile + Desktop Brand & Status) */}
          <div className="flex h-12 items-center justify-between px-3 md:px-0">
            <NavLink
              to="/"
              className="flex items-center gap-2.5 text-ink hover:text-ink"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="h-5 w-5 shrink-0"
                fill="none"
              >
                <rect x="2" y="2" width="20" height="20" stroke="#3D3D37" strokeWidth="1.5" />
                <rect x="7" y="7" width="10" height="10" stroke="#EDEDEA" strokeWidth="1.5" />
                <path d="M5 19L19 5" stroke="#FF5500" strokeWidth="2" strokeLinecap="square" />
              </svg>
              <span className="font-sans text-sm font-bold tracking-[0.12em]">
                {t.brand.name}
              </span>
            </NavLink>

            {/* Mobile & Tablet clickable status pill */}
            <button
              type="button"
              onClick={() => setVerifyOpen(true)}
              aria-label={t.verifyModal.triggerAria}
              className="flex shrink-0 items-center gap-1.5 whitespace-nowrap border border-hairline bg-surface px-2 py-1 font-mono text-[10px] tracking-wider text-ink transition-colors hover:border-led md:hidden"
            >
              <span
                className="h-2 w-2 shrink-0 bg-led"
                aria-hidden="true"
              />
              <span>{statusLabel}</span>
            </button>
          </div>

          {/* Navigation Strip */}
          <nav
            aria-label={t.nav.ariaLabel}
            className="grid shrink-0 grid-cols-4 border-t border-hairline md:flex md:h-12 md:items-stretch md:border-t-0"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    [
                      'relative flex items-center justify-center gap-1.5 border-r border-hairline px-2 py-2.5 font-mono text-xs tracking-wider transition-colors last:border-r-0 md:border-r-0 md:border-l md:px-4 md:py-0',
                      isActive
                        ? 'bg-surface-raised text-ink'
                        : 'text-ink-muted hover:bg-surface hover:text-ink',
                    ].join(' ')
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{item.label}</span>
                      <kbd className="hidden border border-hairline-strong bg-canvas px-1 py-0.5 text-[10px] leading-none text-ink-muted sm:inline-block">
                        {item.shortcut}
                      </kbd>
                      {isActive && (
                        <span
                          aria-hidden="true"
                          className="absolute inset-x-0 bottom-0 h-[2px] bg-signal"
                        />
                      )}
                    </>
                  )}
                </NavLink>
              );
            })}
          </nav>

          {/* Desktop clickable Hardware Status Pill */}
          <button
            type="button"
            onClick={() => setVerifyOpen(true)}
            aria-label={t.verifyModal.triggerAria}
            className="hidden shrink-0 items-center gap-2 whitespace-nowrap border border-hairline bg-surface px-2.5 py-1 font-mono text-[11px] tracking-wider text-ink transition-colors hover:border-led md:flex"
          >
            <span
              className="h-2 w-2 shrink-0 bg-led"
              aria-hidden="true"
            />
            <span>{statusLabel}</span>
          </button>
        </div>
      </header>

      <VerifyModal open={verifyOpen} onClose={() => setVerifyOpen(false)} />
    </>
  );
};
