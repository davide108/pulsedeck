import type { Config } from 'tailwindcss'

const config: Config = {
  content: ['./src/renderer/index.html', './src/renderer/src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        surface0: 'rgb(var(--surface-0-rgb) / <alpha-value>)',
        surface1: 'rgb(var(--surface-1-rgb) / <alpha-value>)',
        surface2: 'rgb(var(--surface-2-rgb) / <alpha-value>)',
        surfaceInset: 'rgb(var(--surface-inset-rgb) / <alpha-value>)',
        obsidian: 'rgb(var(--surface-0-rgb) / <alpha-value>)',
        surface: 'rgb(var(--surface-1-rgb) / <alpha-value>)',
        surfaceElevated: 'rgb(var(--surface-2-rgb) / <alpha-value>)',
        accent: 'rgb(var(--accent-rgb) / <alpha-value>)',
        accentGlow: 'rgb(var(--accent-glow-rgb) / <alpha-value>)',
        deckA: 'rgb(var(--deck-a-rgb) / <alpha-value>)',
        deckB: 'rgb(var(--deck-b-rgb) / <alpha-value>)'
      },
      fontFamily: {
        sans: [
          'Inter',
          'Segoe UI Variable',
          'Segoe UI',
          'system-ui',
          '-apple-system',
          'sans-serif'
        ],
        mono: ['JetBrains Mono', 'Cascadia Code', 'Consolas', 'monospace']
      },
      boxShadow: {
        glow: '0 0 28px -6px rgb(var(--accent-rgb) / 0.45)',
        'glow-soft': '0 0 40px -12px rgb(var(--accent-glow-rgb) / 0.35)'
      }
    }
  },
  plugins: []
}

export default config
