/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'

// Saat dev, /api, /stream, dan /webrtc diteruskan ke pintu lokal compose (fase 1).
const LOCAL_ENTRY = 'http://127.0.0.1:8088'

// https://vite.dev/config/
export default defineConfig({
  devtools: {
    // Remove this `apply` property to enable devtools for build as well
    apply: 'serve',
  },
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      '/api': LOCAL_ENTRY,
      '/stream': LOCAL_ENTRY,
      '/webrtc': LOCAL_ENTRY,
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: 'src/test/setup.ts',
    css: false,
  },
})
