// Browser tests of the built atlas: `npm run test:e2e`. The browser is not a package of this project; the script finds a global Playwright.
export default {
  testDir: './tests/e2e',
  outputDir: './node_modules/.cache/e2e',
  // One at a time: without a graphics card each map is drawn by the processor.
  workers: 1,
  timeout: 90_000,
  reporter: 'list',
  use: {
    viewport: { width: 1440, height: 900 },
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
    contextOptions: { reducedMotion: 'reduce' },
  },
};
