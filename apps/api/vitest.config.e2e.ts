import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    include: ['test/e2e/**/*.e2e-spec.ts'],
    // All files share one database, and list endpoints read every row, so
    // parallel files race with each other's cleanup.
    fileParallelism: false,
  },
});
