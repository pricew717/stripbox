import React from 'react';
import { NavLink } from 'react-router-dom';
import { FileText, Gauge, ImageOff, Moon, ScanEye, Sun } from 'lucide-react';
import { useLocale } from '../locales/useLocale';
import { useTheme } from '../utils/theme';

export const TopBar: React.FC = () => {
  const t = useLocale();
  const [theme, toggleTheme] = useTheme();

  const navItems = [
    { to: '/exif', label: t.nav.exif, icon: ScanEye },
    { to: '/redact', label: t.nav.redact, icon: ImageOff },
    { to: '/compress', label: t.nav.compress, icon: Gauge },
    { to: '/pdf', label: t.nav.pdf, icon: FileText },
  ] as const;

  const toggleLabel = theme === 'dark' ? t.brand.toggleToLight : t.brand.toggleToDark;

  return (
    <header className="sticky top-0 z-30 border-b border-hairline bg-surface/95 backdrop-blur-sm">
      <a
        href="#main-content"
        className="visually-hidden fixed left-3 top-3 z-50 rounded-lg border border-hairline-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink"
      >
        {t.brand.skipToContent}
      </a>

      <div className="mx-auto grid max-w-6xl grid-cols-[1fr_auto] items-center gap-2 px-4 md:h-16 md:grid-cols-[1fr_auto_1fr]">
        {/* Left: Wordmark */}
        <div className="flex h-12 items-center justify-self-start md:h-16">
          <NavLink
            to="/"
            className="flex items-center gap-2.5 text-ink transition-opacity hover:opacity-80"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-5 w-5 shrink-0"
              fill="none"
            >
              <rect
                x="2.5"
                y="2.5"
                width="19"
                height="19"
                rx="3.5"
                className="stroke-hairline-strong"
                strokeWidth="1.5"
              />
              <rect
                x="7"
                y="7"
                width="10"
                height="10"
                rx="1.5"
                stroke="currentColor"
                strokeWidth="1.5"
              />
              <path
                d="M5.5 18.5L18.5 5.5"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
            <span className="font-sans text-base font-semibold tracking-tight">
              {t.brand.name}
            </span>
          </NavLink>
        </div>

        {/* Right (mobile order / desktop col 3): Icon-only Theme Toggle */}
        <div className="justify-self-end md:order-3">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={toggleLabel}
            aria-pressed={theme === 'dark'}
            title={toggleLabel}
            className="flex h-9 w-9 items-center justify-center rounded-[10px] border border-hairline bg-surface text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Center: 4 Clean Navigation Tabs */}
        <nav
          aria-label={t.nav.ariaLabel}
          className="col-span-2 grid grid-cols-4 gap-1 border-t border-hairline py-2 md:order-2 md:col-span-1 md:flex md:items-center md:gap-1.5 md:border-t-0 md:py-0"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  [
                    'flex items-center justify-center gap-1.5 rounded-[10px] px-1.5 py-2 font-sans text-xs transition-colors sm:px-3.5 sm:text-sm md:text-[14.5px]',
                    isActive
                      ? 'bg-surface-raised font-medium text-ink'
                      : 'font-normal text-ink-muted hover:bg-surface-raised/60 hover:text-ink',
                  ].join(' ')
                }
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
      </div>
    </header>
  );
};
