import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

const jsx = { runtime: 'automatic', importSource: 'preact' } as const;

// The test clocks start at midnight UTC, and a day is counted where the device is.
process.env.TZ = 'UTC';

export default defineConfig({
  oxc: { jsx },
  test: {
    passWithNoTests: true,
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['{app,site,registry,extension,fake-google,scripts}/**/*.test.{ts,tsx}'],
          exclude: [
            '**/node_modules/**',
            '**/*.int.test.ts',
            '**/*.live.test.ts',
            '**/*.ui.test.{ts,tsx}',
          ],
        },
      },
      {
        extends: true,
        root: 'app',
        // Named here: a dependency found halfway through a run reloads the page under a test.
        optimizeDeps: {
          rolldownOptions: { transform: { jsx } },
          include: [
            '@preact/signals',
            'axe-core',
            'client-zip',
            'idb',
            'marked',
            'minisearch',
            'pdfjs-dist',
            'pdfmake',
            'preact',
            'preact/hooks',
            'preact/jsx-dev-runtime',
            'tesseract.js',
          ],
        },
        test: {
          name: 'ui',
          include: ['src/**/*.ui.test.{ts,tsx}'],
          setupFiles: ['test/ui.tsx'],
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            screenshotFailures: false,
            viewport: { width: 1024, height: 768 },
            instances: [{ browser: 'chromium' }],
          },
        },
      },
      {
        extends: true,
        test: {
          name: 'int',
          include: ['{app,site,registry,extension,fake-google,scripts}/**/*.int.test.ts'],
          exclude: ['**/node_modules/**'],
          setupFiles: ['fake-indexeddb/auto'],
          // More than the default second, which a busy machine takes, but within the limit of a test.
          expect: { poll: { timeout: 4500 } },
        },
      },
      {
        extends: true,
        test: {
          name: 'live',
          include: ['fake-google/**/*.live.test.ts'],
          exclude: ['**/node_modules/**'],
        },
      },
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      include: ['app/src/**/*.ts', 'registry/**/*.ts', 'scripts/csp.ts'],
      exclude: [
        '**/*.test.ts',
        '**/*.d.ts',
        '**/*.worker.ts',
        'app/src/main.ts',
        'app/src/boot.ts',
        'app/src/sw.ts',
        'app/src/core/spawnWorker.ts',
        'app/src/google/gis.ts',
        'app/src/google/picker.ts',
        'app/src/ai/providers/chrome.ts',
        'app/src/ai/providers/webgpu.ts',
      ],
      thresholds: { lines: 90, branches: 85 },
    },
  },
});
