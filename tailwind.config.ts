import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: '#0F0F0E',
        surface: '#171715',
        'surface-raised': '#1E1E1B',
        hairline: '#2A2A26',
        'hairline-strong': '#3D3D37',
        ink: '#EDEDEA',
        'ink-muted': '#8E8E87',
        'ink-dim': '#5E5E58',
        signal: '#FF5500',
        'signal-hover': '#FF6A1A',
        led: '#22C55E',
        alert: '#EF4444',
      },
      fontFamily: {
        sans: ['"Space Grotesk"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
} satisfies Config;
