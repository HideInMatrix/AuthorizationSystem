import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import UnoCSS from 'unocss/vite'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  cacheDir: process.env.ADMIN_VITE_CACHE_DIR ?? 'node_modules/.vite',
  plugins: [react(), tailwindcss(), UnoCSS()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { port: Number(process.env.ADMIN_WEB_PORT ?? 5173), strictPort: true, proxy: { '/api': process.env.ADMIN_API_TARGET ?? 'http://127.0.0.1:3100' } },
})
