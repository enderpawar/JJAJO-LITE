import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

// GitHub Pages 배포 (https://<user>.github.io/JJAJO-LITE/) 기준으로 base 경로 설정.
// 로컬 dev에서는 base가 영향이 없도록 GH Pages 빌드일 때만 슬러그를 붙인다.
export default defineConfig(({ command }) => ({
  plugins: [react()],
  base: command === 'build' ? '/JJAJO-LITE/' : '/',
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
  },
}))
