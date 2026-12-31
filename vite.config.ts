import { fileURLToPath, URL } from 'node:url'

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// Keep this alias aligned with tsconfig.app.json; Vitest inherits this configuration.
export default defineConfig({
  plugins: [vue()],
  // Local development only. Production hosting must route /api to NestJS itself.
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://127.0.0.1:3000', changeOrigin: true },
    },
  },
  // Do not mistake a development proxy for a production routing configuration.
  preview: { proxy: {} },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)), // ???
    },
  },
})
