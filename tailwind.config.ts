import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: 'rgb(var(--sb-canvas) / <alpha-value>)',
        surface: 'rgb(var(--sb-surface) / <alpha-value>)',
        'surface-raised': 'rgb(var(--sb-surface-raised) / <alpha-value>)',
        hairline: 'rgb(var(--sb-hairline) / <alpha-value>)',
        'hairline-strong': 'rgb(var(--sb-hairline-strong) / <alpha-value>)',
        ink: 'rgb(var(--sb-ink) / <alpha-value>)',
        'ink-muted': 'rgb(var(--sb-ink-muted) / <alpha-value>)',
        'ink-dim': 'rgb(var(--sb-ink-dim) / <alpha-value>)',
        action: 'rgb(var(--sb-action) / <alpha-value>)',
        'action-hover': 'rgb(var(--sb-action-hover) / <alpha-value>)',
        'action-ink': 'rgb(var(--sb-action-ink) / <alpha-value>)',
        alert: 'rgb(var(--sb-alert) / <alpha-value>)',
        'alert-bg': 'rgb(var(--sb-alert-bg) / <alpha-value>)',
        'alert-border': 'rgb(var(--sb-alert-border) / <alpha-value>)',
        clean: 'rgb(var(--sb-clean) / <alpha-value>)',
        'clean-bg': 'rgb(var(--sb-clean-bg) / <alpha-value>)',
        'clean-border': 'rgb(var(--sb-clean-border) / <alpha-value>)',
      },
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'Roboto', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
    },
  },
  plugins: [],
} satisfies Config;
