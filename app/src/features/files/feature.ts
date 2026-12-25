import { effect } from '@preact/signals';
import { defineFeature } from '../../feature.ts';
import { clearQueue, isActive, queue } from '../../uploads/queue.ts';
import { openPages } from '../../vault/rights.ts';
import { actions } from './actions.ts';
import { activity } from './activity.ts';
import { checking } from './checking.ts';
import { dropTarget, watchDrops } from './drop.ts';
import { resetFilters } from './filters.ts';
import { t } from './strings.ts';

const warn = (event: BeforeUnloadEvent) => event.preventDefault();

export default defineFeature({
  id: 'files',
  routes: [
    { path: '/files', title: () => t('files'), load: () => import('./Files.tsx') },
    { path: '/f/:fileId', title: () => t('file'), load: () => import('./File.tsx') },
    { path: '/add', title: () => t('add'), load: () => import('./Add.tsx') },
  ],
  nav: [
    {
      id: 'add',
      title: () => t('addNav'),
      icon: 'add',
      href: '/add',
      order: 400,
      when: (v) => v.role !== 'partial' || openPages(v).length > 0,
    },
    { id: 'files', title: () => t('files'), icon: 'file', href: '/files', order: 500 },
  ],
  panels: [
    {
      slot: 'home.tab',
      id: 'files',
      order: 200,
      title: () => t('files'),
      load: () => import('./FileList.tsx'),
    },
    {
      slot: 'page.section',
      id: 'files',
      order: 300,
      title: () => t('files'),
      load: () => import('./FilesPanel.tsx'),
    },
    {
      slot: 'banner',
      id: 'uploads',
      order: 900,
      title: () => t('uploads'),
      // Loaded only then, so that the first visit has nothing to miss when it goes offline.
      when: () =>
        dropTarget.value !== null ||
        checking.value > 0 ||
        queue.value.some(({ status }) => status !== 'done'),
      load: () => import('./Tray.tsx'),
    },
  ],
  actions,
  jobs: [
    {
      id: 'owner-cleanup',
      on: ['open'],
      // Partial members own what they have added.
      needs: 'any',
      run: async (v, signal) => {
        const { trashRemoved } = await import('../../vault/cleanup.ts');
        await trashRemoved(v, signal);
      },
    },
  ],
  activity,
  start(app) {
    const stopDrops = watchDrops(app);
    // Another household has other people and types to filter by.
    const stopFilters = app.vault.subscribe(resetFilters);
    const stopWarning = effect(() => {
      if (!queue.value.some(isActive)) return;
      addEventListener('beforeunload', warn);
      return () => removeEventListener('beforeunload', warn);
    });
    return () => {
      stopDrops();
      stopFilters();
      stopWarning();
      clearQueue();
    };
  },
});
