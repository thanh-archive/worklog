import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  return {
    plugins: [react()],
    server: {
      // Like vercel.json on the live site: /cal/<token>.ics is the calendar
      // feed, served by the calendar-feed Edge Function.
      proxy: env.VITE_SUPABASE_URL
        ? {
            '^/cal/[0-9a-f]{64}\\.ics$': {
              target: env.VITE_SUPABASE_URL,
              changeOrigin: true,
              rewrite: (path) => path.replace(/^\/cal\/([0-9a-f]{64})\.ics$/, '/functions/v1/calendar-feed?token=$1'),
            },
          }
        : undefined,
    },
  }
})
