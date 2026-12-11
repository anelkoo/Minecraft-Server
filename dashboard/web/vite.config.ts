import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, './src') } },
  // In dev, API and live console go to the dashboard server. The Host header stays, so it matches the Origin (src/guard.ts).
  server: { proxy: { '/api': { target: 'http://localhost:8080' }, '/ws': { target: 'ws://localhost:8080', ws: true } } },
})
