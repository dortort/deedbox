import { effect, untracked } from '@preact/signals';
import { defineFeature } from '../../feature.ts';
import { route } from '../../shell/router.ts';
import { forgetImports } from './imports.ts';
import { forgetShares, takeIn, waiting } from './shares.ts';
import { t } from './strings.ts';

export default defineFeature({
  id: 'intake',
  routes: [
    {
      path: '/inbox/shared/:shareId',
      title: () => t('shared'),
      load: () => import('./Shared.tsx'),
    },
  ],
  panels: [
    {
      slot: 'add.source',
      id: 'intake.drive',
      order: 300,
      title: () => t('driveTitle'),
      load: () => import('./DriveSource.tsx'),
    },
    {
      slot: 'banner',
      id: 'intake.shared',
      order: 500,
      title: () => t('shared'),
      when: ({ vault }) =>
        vault !== null &&
        waiting.value.length > 0 &&
        !route.value.path.startsWith('/inbox/shared/'),
      load: () => import('./SharedBanner.tsx'),
    },
  ],
  start(app) {
    const stop = effect(() => {
      if (!app.vault.value) return;
      untracked(() => void takeIn(app).catch(console.warn));
    });
    return () => {
      stop();
      forgetShares();
      forgetImports();
    };
  },
});
