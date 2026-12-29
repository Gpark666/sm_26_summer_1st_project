
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const apiProxy = {
  '/api': {
    target: 'http://127.0.0.1:8080',
    changeOrigin: true,
  },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: apiProxy,
    allowedHosts: ['.trycloudflare.com'],
  },
  preview: {
    proxy: apiProxy,
    allowedHosts: ['.trycloudflare.com'],
  },
})
