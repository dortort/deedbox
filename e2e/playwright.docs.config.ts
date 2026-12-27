import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config.ts';
import type { Options } from './support/fixtures.ts';

const use = {
  ...devices['Desktop Chrome'],
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 2,
  // The action marks of the video bring styles of their own.
  bypassCSP: true,
  record: 'docs',
  trace: 'off',
} as const;
const popups = ['--disable-popup-blocking'];

export default defineConfig<object, Options>({
  // Not merged by defineConfig, which would run the projects of both.
  ...base,
  grep: /@report/,
  workers: 1,
  projects: [
    {
      name: 'docs-light',
      use: {
        ...use,
        colorScheme: 'light',
        launchOptions: { ignoreDefaultArgs: popups, slowMo: 250 },
      },
    },
    {
      name: 'docs-dark',
      use: { ...use, colorScheme: 'dark', launchOptions: { ignoreDefaultArgs: popups } },
    },
  ],
});
