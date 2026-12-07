import { defineConfig, presetWind4 } from 'unocss'

export default defineConfig({
  presets: [presetWind4({ preflights: { reset: true } })],
  theme: {
    colors: {
      background: 'var(--background)', foreground: 'var(--foreground)',
      sidebar: 'var(--sidebar)', 'sidebar-accent': 'var(--sidebar-accent)',
      primary: 'var(--primary)', 'primary-foreground': 'var(--primary-foreground)', 'primary-hover': 'var(--primary-hover)',
      muted: 'var(--muted)', 'muted-foreground': 'var(--muted-foreground)',
      accent: 'var(--accent)', 'accent-foreground': 'var(--foreground)',
      secondary: 'var(--accent)', 'secondary-foreground': 'var(--foreground)',
      input: 'var(--input)', ring: 'var(--ring)', border: 'var(--border)',
      card: 'var(--card)', 'card-foreground': 'var(--foreground)', popover: 'var(--popover)', 'popover-foreground': 'var(--foreground)',
      success: 'var(--success)', warning: 'var(--warning)', destructive: 'var(--destructive)',
    },
  },
})
