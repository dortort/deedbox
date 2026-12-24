import { defineConfig } from 'vite';
import { applyEnv } from '../scripts/env.ts';
import { secureApp } from '../scripts/html.ts';

applyEnv();

export default defineConfig({
  base: '/app/',
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  plugins: [secureApp()],
  build: {
    target: 'baseline-widely-available',
    assetsInlineLimit: 0,
    cssCodeSplit: false,
    modulePreload: { polyfill: false },
    emptyOutDir: true,
    manifest: true,
  },
});
