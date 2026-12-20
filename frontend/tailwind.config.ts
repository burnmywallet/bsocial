import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: 'var(--bg)',
        'bg-soft': 'var(--bg-soft)',
        surface: 'var(--surface)',
        'surface-2': 'var(--surface-2)',
        border: 'var(--border)',
        text: 'var(--text)',
        muted: 'var(--muted)',
        primary: 'var(--primary)',
        'primary-strong': 'var(--primary-strong)',
        accent: 'var(--accent)',
        danger: 'var(--danger)',
        success: 'var(--success)',
      },
      fontSize: {
        // The product scale, so a screen never invents its own size.
        caption: ['var(--text-caption)', { lineHeight: '1.35' }],
        meta: ['var(--text-meta)', { lineHeight: '1.4' }],
        body: ['var(--text-body)', { lineHeight: 'var(--leading-body)' }],
        'body-lg': ['var(--text-body-lg)', { lineHeight: 'var(--leading-body)' }],
        'title-sm': ['var(--text-title-sm)', { lineHeight: 'var(--leading-tight)' }],
        title: ['var(--text-title)', { lineHeight: 'var(--leading-tight)', letterSpacing: '-0.01em' }],
        display: ['var(--text-display)', { lineHeight: '1.15', letterSpacing: '-0.02em' }],
      },
      fontFamily: {
        // The platform's own face: SF on iOS and macOS, Roboto on Android, Segoe on
        // Windows. The Arabic faces come first in an RTL document (see globals.css),
        // where they carry the script better than the Latin default does.
        sans: [
          '-apple-system',
          'BlinkMacSystemFont',
          'Segoe UI',
          'Roboto',
          'Helvetica Neue',
          'Noto Sans',
          'Noto Sans Arabic',
          'SF Arabic',
          'Segoe UI Arabic',
          'Tahoma',
          'Arial',
          'sans-serif',
        ],
      },
      borderRadius: {
        xl: '16px',
        '2xl': '22px',
        '3xl': '28px',
      },
      boxShadow: {
        card: 'var(--elev-1)',
        raised: 'var(--elev-2)',
        glow: '0 0 0 1px var(--ring), 0 10px 30px -12px var(--glow)',
      },
      transitionTimingFunction: {
        smooth: 'cubic-bezier(0.22, 1, 0.36, 1)',
        standard: 'cubic-bezier(0.2, 0, 0, 1)',
      },
      transitionDuration: {
        fast: '120ms',
        base: '180ms',
        slow: '260ms',
      },
      keyframes: {
        'fade-up': {
          '0%': { opacity: '0', transform: 'translateY(8px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-400px 0' },
          '100%': { backgroundPosition: '400px 0' },
        },
      },
      animation: {
        'fade-up': 'fade-up 260ms cubic-bezier(0.22, 1, 0.36, 1) both',
        shimmer: 'shimmer 1.4s linear infinite',
      },
    },
  },
  plugins: [],
} satisfies Config;
