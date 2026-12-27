import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config.ts';
import type { Options } from './support/fixtures.ts';

export default defineConfig<object, Options>({
  // Not merged by defineConfig, which would run the projects of both.
  ...base,
  grep: /@report/,
  projects: [
    {
      name: 'report',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        deviceScaleFactor: 2,
        // The chapter cards bring styles of their own.
        bypassCSP: true,
        record: 'report',
        trace: 'off',
        launchOptions: { ignoreDefaultArgs: ['--disable-popup-blocking'], slowMo: 250 },
      },
    },
  ],
});
