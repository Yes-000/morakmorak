import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  // 개발에서도 같은 출처 /api로 호출해 쿠키 세션이 그대로 동작하게 한다.
  server: {
    proxy: {
      '/api': {
        target: 'https://morakmorak-api.minminy1346.workers.dev',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
});
