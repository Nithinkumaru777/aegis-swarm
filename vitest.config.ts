import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['server/tests/**/*.test.ts', 'client/src/**/*.test.{ts,tsx}'],
    globals: true,
    coverage: {
      provider: 'v8',
      include: ['server/src/**/*.ts', 'client/src/lib/**/*.ts', 'client/src/components/**/*.tsx'],
      exclude: ['**/*.test.*', 'server/src/index.ts'],
      thresholds: {
        lines: 75,
        functions: 75,
      },
    },
  },
});
