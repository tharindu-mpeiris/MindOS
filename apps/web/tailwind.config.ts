import type { Config } from 'tailwindcss';

/**
 * MINDOS Mission Control design tokens. Colors are HSL CSS variables (see
 * globals.css). The UI is dark-only, so `darkMode` is irrelevant — the single
 * token set in `:root` is the theme.
 *
 * Colors are declared with the `<alpha-value>` placeholder so every token works
 * with Tailwind's slash syntax (`border-hud-line/20`). That matters here: the
 * HUD is built almost entirely from translucent tints of two hues, and without
 * it each opacity step would need its own token.
 *
 * Spacing intentionally uses Tailwind's default 4px step: every value used in
 * the UI is an even step (2/4/6/8/…) so the rendered layout lands on an 8px grid.
 */
const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        /* Instrument palette. `accent` and `signal` are the two hues the whole
           HUD is tinted from; `state.*` names meaning, never hue. */
        accent2: 'hsl(var(--accent-hsl) / <alpha-value>)',
        signal: 'hsl(var(--signal-hsl) / <alpha-value>)',
        hud: {
          void: 'hsl(var(--hud-void) / <alpha-value>)',
          deep: 'hsl(var(--hud-deep) / <alpha-value>)',
          line: 'hsl(var(--hud-line) / <alpha-value>)',
          text: 'hsl(var(--hud-text) / <alpha-value>)',
          strong: 'hsl(var(--hud-text-strong) / <alpha-value>)',
          dim: 'hsl(var(--hud-text-dim) / <alpha-value>)',
          label: 'hsl(var(--hud-label) / <alpha-value>)',
        },
        state: {
          ok: 'hsl(var(--state-ok) / <alpha-value>)',
          warn: 'hsl(var(--state-warn) / <alpha-value>)',
          danger: 'hsl(var(--state-danger) / <alpha-value>)',
          idle: 'hsl(var(--state-idle) / <alpha-value>)',
          info: 'hsl(var(--state-info) / <alpha-value>)',
        },
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        surface: {
          1: 'hsl(var(--surface-1))',
          2: 'hsl(var(--surface-2))',
          3: 'hsl(var(--surface-3))',
        },
        rail: 'hsl(var(--rail))',
        sidebar: 'hsl(var(--sidebar))',
        stage: 'hsl(var(--stage))',
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          2: 'hsl(var(--primary-2))',
          foreground: 'hsl(var(--primary-foreground))',
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))',
        },
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },
        success: 'hsl(var(--success))',
        warning: 'hsl(var(--warning))',
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
        xl: 'calc(var(--radius) + 4px)',
        '2xl': 'calc(var(--radius) + 8px)',
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
        // Every number on the HUD — telemetry, timestamps, micro-labels.
        mono: ['var(--font-mono)'],
        // Manrope carries the wordmark and the orb's letter-spaced legend —
        // never body copy, which stays on the sans stack.
        brand: ['var(--font-manrope)', 'var(--font-sans)', 'sans-serif'],
      },
      boxShadow: {
        glass: '0 16px 48px -12px hsl(213 68% 2% / 0.7)',
        'glass-sm': '0 8px 24px -8px hsl(213 68% 2% / 0.6)',
        glow: '0 0 0 1px hsl(var(--primary) / 0.3), 0 0 24px -4px hsl(var(--primary) / 0.4)',
        // Emitter glow for live indicators — beacons, gauge dots, the eyes.
        'hud-glow': '0 0 12px 3px hsl(var(--accent-hsl) / 0.7)',
      },
      keyframes: {
        'fade-in': {
          from: { opacity: '0', transform: 'translateY(4px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        'scale-in': {
          from: { opacity: '0', transform: 'scale(0.97)' },
          to: { opacity: '1', transform: 'scale(1)' },
        },
        'slide-up': {
          from: { opacity: '0', transform: 'translateY(8px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        'pulse-ring': {
          '0%': { transform: 'scale(0.9)', opacity: '0.7' },
          '70%': { transform: 'scale(1.3)', opacity: '0' },
          '100%': { transform: 'scale(1.3)', opacity: '0' },
        },
        // Wider throw than `pulse-ring` — this one radiates off the orb, so it
        // has to clear the 88px presence ring rather than a 8px status dot.
        'orb-ring': {
          '0%': { transform: 'scale(1)', opacity: '0.55' },
          '100%': { transform: 'scale(1.9)', opacity: '0' },
        },
        shimmer: {
          '100%': { transform: 'translateX(100%)' },
        },
        // ── HUD motion ────────────────────────────────────────────────────
        // Five primitives cover every animated element in Mission Control.
        // All are opacity/transform only, so none of them trigger layout.
        'hud-pulse': {
          '0%, 100%': { opacity: '0.35' },
          '50%': { opacity: '1' },
        },
        'hud-ring': {
          '0%': { transform: 'scale(1)', opacity: '0.5' },
          '100%': { transform: 'scale(1.8)', opacity: '0' },
        },
        'hud-spin': {
          to: { transform: 'rotate(360deg)' },
        },
        'hud-scan': {
          '0%': { transform: 'translateY(-100%)' },
          '100%': { transform: 'translateY(1000%)' },
        },
        // The robot's blink: 8% of the cycle, so it reads as alive rather
        // than as a flicker.
        'hud-blink': {
          '0%, 92%, 100%': { transform: 'scaleY(1)' },
          '96%': { transform: 'scaleY(0.1)' },
        },
      },
      animation: {
        'fade-in': 'fade-in 0.2s ease-out',
        'scale-in': 'scale-in 0.16s cubic-bezier(0.16, 1, 0.3, 1)',
        'slide-up': 'slide-up 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
        'pulse-ring': 'pulse-ring 2s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        'orb-ring': 'orb-ring var(--orb-ring-speed, 2.4s) ease-out infinite',
        'hud-pulse': 'hud-pulse 1.4s ease-in-out infinite',
        'hud-ring': 'hud-ring 2.2s ease-out infinite',
        // Speeds are variables so a single element can be slowed without a new
        // keyframe: the mission radar turns at 12s, the focus dial at 18s.
        'hud-spin': 'hud-spin var(--hud-spin-speed, 12s) linear infinite',
        'hud-scan': 'hud-scan 9s linear infinite',
        'hud-blink': 'hud-blink 5s ease-in-out infinite',
      },
      transitionTimingFunction: {
        spring: 'cubic-bezier(0.16, 1, 0.3, 1)',
      },
    },
  },
  plugins: [require('tailwindcss-animate')],
};

export default config;
