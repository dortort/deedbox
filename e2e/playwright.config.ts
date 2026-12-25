import { defineConfig, devices } from '@playwright/test';
import type { Options } from './support/fixtures.ts';

const popups = { launchOptions: { ignoreDefaultArgs: ['--disable-popup-blocking'] } };
const elsewhere = /@selfhosted|@extension/;

export default defineConfig<object, Options>({
  testDir: './specs',
  outputDir: '../test-results',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  reporter: process.env['CI'] ? [['list'], ['github']] : 'list',
  use: {
    locale: 'en-GB',
    timezoneId: 'Europe/London',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'desktop',
      grepInvert: elsewhere,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, ...popups },
    },
    {
      name: 'mobile',
      grep: /@mobile/,
      grepInvert: elsewhere,
      use: { ...devices['Pixel 7'], ...popups },
    },
    {
      name: 'selfhosted',
      grep: /@selfhosted/,
      use: { ...devices['Desktop Chrome'], ...popups, dist: 'dist-full' },
    },
    {
      // Its specs start a browser of their own, because only a whole Chromium runs extensions.
      name: 'extension',
      grep: /@extension/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
    },
    {
      name: 'webkit',
      grep: /@smoke/,
      use: { ...devices['Desktop Safari'], serviceWorkers: 'block' },
    },
  ],
});
