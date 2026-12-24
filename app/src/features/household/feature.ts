import { computed, effect } from '@preact/signals';
import { defineFeature } from '../../feature.ts';
import { t } from './strings.ts';

export default defineFeature({
  id: 'household',
  panels: [
    {
      slot: 'settings.section',
      id: 'delete-household',
      order: 900,
      title: () => t('delete'),
      when: ({ vault }) => vault?.role === 'owner',
      load: () => import('./DeleteSection.tsx'),
    },
    {
      slot: 'banner',
      id: 'household-gone',
      order: 100,
      title: () => t('gone'),
      when: ({ vault }) => vault?.role === 'owner' && vault.model.item(vault.id) === undefined,
      load: () => import('./GoneBanner.tsx'),
    },
  ],
  start(app) {
    const isActive = computed(() => app.auth.state.value.status === 'active');
    return effect(() => {
      if (!isActive.value) return;
      void import('../../household/delete.ts')
        .then(({ finishDeletions }) => finishDeletions(app))
        // The next start tries again.
        .catch((error: unknown) => console.warn(error));
    });
  },
});
