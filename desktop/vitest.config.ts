import { defineConfig } from 'vitest/config';

export default defineConfig({
  // 렌더러 컴포넌트 SSR 테스트가 tsconfig의 react-jsx와 같은 방식으로 컴파일되게 한다
  esbuild: { jsx: 'automatic' },
  test: { exclude: ['**/node_modules/**', 'dist-main/**', 'dist-renderer/**'] },
});
