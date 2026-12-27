import { defineConfig, devices } from '@playwright/test';
import type { PlaywrightTestOptions, PlaywrightWorkerOptions, Project } from '@playwright/test';
import base from './playwright.config.ts';
import type { Options } from './support/fixtures.ts';

type Kind = Project<PlaywrightTestOptions, PlaywrightWorkerOptions & Options>;

const popups = ['--disable-popup-blocking'];
const elsewhere = /@selfhosted|@extension|@docs-phone/;

/** Each kind of flow in both themes; only the light one is filmed, at a pace that can be followed. */
function themed(name: string, project: Kind): Kind[] {
  const use = {
    ...project.use,
    // The action marks of the video bring styles of their own.
    bypassCSP: true,
    record: 'docs',
    trace: 'off',
  } as const;
  return [
    {
      ...project,
      // Filmed at a slower pace, with time to read each chapter.
      timeout: 120_000,
      name: `${name}-light`,
      use: {
        ...use,
        colorScheme: 'light',
        launchOptions: { ignoreDefaultArgs: popups, slowMo: 250 },
      },
    },
    {
      ...project,
      name: `${name}-dark`,
      use: { ...use, colorScheme: 'dark', launchOptions: { ignoreDefaultArgs: popups } },
    },
  ];
}

const desktop = {
  ...devices['Desktop Chrome'],
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 2,
};

export default defineConfig<object, Options>({
  // Not merged by defineConfig, which would run the projects of both.
  ...base,
  workers: 1,
  projects: [
    ...themed('docs', { grep: /@report|@docs(?!-)/, grepInvert: elsewhere, use: desktop }),
    ...themed('docs-phone', {
      grep: /@docs-phone/,
      use: { ...devices['Pixel 7'], deviceScaleFactor: 2 },
    }),
    ...themed('docs-selfhosted', {
      grep: /^(?=.*@selfhosted)(?=.*@docs)/,
      use: { ...desktop, dist: 'dist-full' },
    }),
    ...themed('docs-extension', { grep: /^(?=.*@extension)(?=.*@docs)/, use: desktop }),
  ],
});
