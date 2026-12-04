import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative asset paths so the build works from any subpath (e.g. GitHub Pages at /handhop/).
  base: './',
  server: { port: 5173 },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
