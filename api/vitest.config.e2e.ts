import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // All test requests come from one address: raise the rate limits so only the limit test hits them.
    env: { THROTTLE_SCALE: '100' },
  },
});
