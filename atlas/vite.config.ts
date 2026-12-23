import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative addresses, so the built atlas works at whatever address it is published under.
  base: './',
  plugins: [react()],
  test: {
    // tests/e2e holds Playwright files, which Vitest must not pick up.
    include: ['tests/{unit,data}/**/*.test.{ts,tsx}'],
  },
});
