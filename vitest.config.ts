import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['server/tests/**/*.test.ts', 'client/src/**/*.test.{ts,tsx}'],
    globals: true,
  },
});
