import { defineFeature } from '../../feature.ts';
import { fence } from '../../sync/migrate.ts';
import { canInstall, install, wantsHint, watchOffers } from './install.ts';
import { t } from './strings.ts';

const loadOffline = () => import('./OfflineBanner.tsx');

export default defineFeature({
  id: 'pwa',
  actions: [
    {
      target: 'account',
      id: 'install',
      order: 800,
      title: () => t('install'),
      icon: 'download',
      when: canInstall,
      run: install,
    },
  ],
  panels: [
    {
      slot: 'banner',
      id: 'offline',
      order: 100,
      title: () => t('offline'),
      when: ({ vault }) => vault !== null && !vault.editable.value && !fence.value,
      load: loadOffline,
    },
    {
      slot: 'home.card',
      id: 'install',
      order: 900,
      title: () => t('hintTitle'),
      when: ({ vault }) => wantsHint(vault),
      load: () => import('./InstallHint.tsx'),
    },
    {
      slot: 'settings.section',
      id: 'install',
      order: 600,
      title: () => t('install'),
      when: canInstall,
      load: () => import('./InstallPanel.tsx'),
    },
  ],
  start() {
    // It is too late to fetch it when it is needed.
    void loadOffline().catch(() => {});
    return watchOffers(window);
  },
});
