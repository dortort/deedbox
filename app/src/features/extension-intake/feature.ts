import { defineFeature } from '../../feature.ts';
import { reset } from './intake.ts';
import { isOffered } from './store.ts';
import { t } from './strings.ts';

export default defineFeature({
  id: 'extension-intake',
  routes: [{ path: '/extension', title: () => t('title'), load: () => import('./Intake.tsx') }],
  panels: [
    {
      slot: 'settings.section',
      id: 'extension',
      order: 650,
      title: () => t('title'),
      when: () => isOffered(),
      load: () => import('./SettingsPanel.tsx'),
    },
  ],
  start(app) {
    const stop = app.vault.subscribe(reset);
    return () => {
      stop();
      reset();
    };
  },
});
