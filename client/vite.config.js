import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// # Vercel routes /api before Vite receives the request. Only the standalone
// npm run dev workflow needs a loopback proxy and a fixed frontend port.
export default defineConfig(({ mode }) => {
  if (process.env.VERCEL || process.env.VERCEL_ENV) return { plugins: [react()] }
  const serverDir = fileURLToPath(new URL('../server/', import.meta.url))
  const { PORT = '4000' } = loadEnv(mode, serverDir, 'PORT')
  return {
    plugins: [react()],
    server: {
      port: 5173,
      strictPort: true,
      proxy: { '/api': `http://127.0.0.1:${PORT}` },
    },
  }
})
