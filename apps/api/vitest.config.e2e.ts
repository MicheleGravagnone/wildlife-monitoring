import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    include: ['test/e2e/**/*.e2e-spec.ts'],
    // Files share one database and list endpoints read every row, so parallel files race on cleanup
    fileParallelism: false,
  },
});
