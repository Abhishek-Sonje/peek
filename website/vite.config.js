import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: './',
  plugins: [react()],
  define: {
    __VERCEL_ANALYTICS__: JSON.stringify(process.env.VERCEL === '1'),
  },
})
