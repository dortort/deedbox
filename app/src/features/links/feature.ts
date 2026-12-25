import type { App } from '../../app.ts';
import { defineFeature } from '../../feature.ts';
import { openDialog } from '../../shell/dialogs.tsx';
import { navigate } from '../../shell/router.ts';
import { activity } from './activity.ts';
import { t } from './strings.ts';

let app: App | null = null;

export default defineFeature({
  id: 'links',
  routes: [
    { path: '/links', title: () => t('title'), needs: 'full', load: () => import('./Links.tsx') },
  ],
  nav: [{ id: 'links', title: () => t('title'), icon: 'link', href: '/links', order: 920 }],
  commands: [
    {
      id: 'links',
      title: () => t('command'),
      keywords: t('commandWords'),
      when: () => (app?.vault.value?.role ?? 'partial') !== 'partial',
      run: () => navigate('/links'),
    },
  ],
  actions: [
    {
      target: 'file',
      id: 'share-link',
      order: 250,
      title: () => t('action'),
      icon: 'link',
      when: ({ vault }) => vault.role !== 'partial' && vault.editable.value,
      async run({ vault, file }) {
        await openDialog(() => import('./CreateDialog.tsx'), { vault, file });
      },
    },
  ],
  jobs: [
    {
      id: 'links-expiry',
      on: ['open'],
      run: async (v, signal) => (await import('../../sharing/links.ts')).expireLinks(v, signal),
    },
  ],
  activity,
  start(current) {
    app = current;
    return () => {
      app = null;
    };
  },
});
