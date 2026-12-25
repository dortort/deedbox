import type { App } from '../../app.ts';
import { defineFeature } from '../../feature.ts';
import { navigate } from '../../shell/router.ts';
import { mayAdd } from '../../uploads/dest.ts';
import { t } from './strings.ts';

/** For the palette, which asks without saying of which household. */
let app: App | null = null;

export default defineFeature({
  id: 'scan',
  start(started) {
    app = started;
    return () => (app = null);
  },
  routes: [{ path: '/scan', title: () => t('title'), load: () => import('./Scan.tsx') }],
  commands: [
    {
      id: 'scan',
      title: () => t('title'),
      keywords: t('keywords'),
      when: () => {
        const vault = app?.vault.value;
        return vault ? mayAdd(vault, { to: 'inbox' }) : false;
      },
      run: () => navigate('/scan'),
    },
  ],
  panels: [
    {
      slot: 'add.source',
      id: 'scan',
      order: 100,
      title: () => t('title'),
      when: ({ vault, dest }) => mayAdd(vault, dest),
      load: () => import('./ScanSource.tsx'),
    },
  ],
});
