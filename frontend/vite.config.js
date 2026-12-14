import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'WAREHOUSE_')
  const proxy = {
    '/api': {
      target: env.WAREHOUSE_API_TARGET || 'http://127.0.0.1:5168',
      changeOrigin: true,
    },
  }
  return { plugins: [react()], server: { proxy }, preview: { proxy } }
})
