import { globSync, readFileSync } from 'node:fs';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

const unwritten = globSync(['app/src/**/*.ts', 'registry/**/*.ts', 'scripts/csp.ts'], {
  exclude: ['**/node_modules/**', '**/*.test.ts'],
}).filter((file) => readFileSync(file, 'utf8').includes("new Error('not implemented')"));

const jsx = { runtime: 'automatic', importSource: 'preact' } as const;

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
        // Named here, because a dependency found halfway through a run reloads the page under a test.
        optimizeDeps: {
          rolldownOptions: { transform: { jsx } },
          include: [
            '@preact/signals',
            'axe-core',
            'preact',
            'preact/hooks',
            'preact/jsx-dev-runtime',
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
        // The gate applies to a contract stub from the moment its last throwing body is gone.
        ...unwritten,
      ],
      thresholds: { lines: 90, branches: 85 },
    },
  },
});
