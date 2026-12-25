import { computed, effect } from '@preact/signals';
import type { App } from '../../app.ts';
import { defineFeature } from '../../feature.ts';
import { openDialog } from '../../shell/dialogs.tsx';
import { t } from './strings.ts';

/** What the person began on this device or did on another one. */
async function finishElsewhere(app: App): Promise<void> {
  const [{ finishDeletions }, { finishLeaving }] = await Promise.all([
    import('../../household/delete.ts'),
    import('./leave.ts'),
  ]);
  await finishDeletions(app);
  await finishLeaving(app);
}

export default defineFeature({
  id: 'household',
  actions: [
    {
      target: 'account',
      id: 'switch-household',
      order: 100,
      title: () => t('switch'),
      icon: 'switch',
      run: async ({ vault }) => {
        await openDialog(() => import('./SwitchDialog.tsx'), { vault });
      },
    },
  ],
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
      slot: 'settings.section',
      id: 'leave-household',
      order: 950,
      title: () => t('leave'),
      when: ({ vault }) => vault !== null && vault.role !== 'owner',
      load: () => import('./LeaveSection.tsx'),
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
      // The next start tries again.
      finishElsewhere(app).catch((error: unknown) => console.warn(error));
    });
  },
});
