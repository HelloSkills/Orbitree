import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  server: {
    proxy: {
      '/api/web-workspace': { target: 'http://127.0.0.1:3001', changeOrigin: false },
      '/api': 'http://127.0.0.1:3001',
    },
  },
})
