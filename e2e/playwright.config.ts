import { defineConfig, devices } from '@playwright/test';
import type { Options } from './support/fixtures.ts';

const popups = { launchOptions: { ignoreDefaultArgs: ['--disable-popup-blocking'] } };
const elsewhere = /@selfhosted/;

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
      name: 'webkit',
      grep: /@smoke/,
      use: { ...devices['Desktop Safari'], serviceWorkers: 'block' },
    },
  ],
});
