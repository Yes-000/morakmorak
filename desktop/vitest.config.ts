import { defineConfig } from 'vitest/config';

export default defineConfig({
  // 렌더러 컴포넌트 SSR 테스트가 tsconfig의 react-jsx와 같은 방식으로 컴파일되게 한다
  esbuild: { jsx: 'automatic' },
  test: {
    exclude: ['**/node_modules/**', 'dist-main/**', 'dist-renderer/**'],
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'html'],
      reportsDirectory: 'coverage',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/renderer/main.tsx', 'src/main/preload.ts'],
      // 현재 수준보다 조금 낮게 잡아 하락만 막는다. 올릴 때는 측정 후 조정.
      thresholds: { lines: 40, functions: 40, branches: 30, statements: 40 },
    },
  },
});
