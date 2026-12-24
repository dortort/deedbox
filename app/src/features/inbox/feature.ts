import type { ActionTargets } from '../../feature.ts';
import { defineFeature } from '../../feature.ts';
import type { OpenVault } from '../../vault/open.ts';
import { activity } from './activity.ts';
import { t } from './strings.ts';

// What reads, files and shows documents comes with its first use, because this is part of the
// first load.
const isFull = ({ role }: OpenVault) => role !== 'partial';

function waiting({ model }: OpenVault): number {
  let n = 0;
  for (const { status } of model.files.value.values()) if (status === 'inbox') n += 1;
  return n;
}

/** Reading a document again leads to its review, which only a full member has. */
const mayRead = ({ vault, file, page }: ActionTargets['file']) =>
  isFull(vault) &&
  vault.editable.value &&
  file.status === 'filed' &&
  file.can.canEdit &&
  (page === null || page.id === file.pageId) &&
  !file.item.mimeType.startsWith('text/markdown');

export default defineFeature({
  id: 'inbox',
  activity,
  routes: [
    { path: '/inbox', title: () => t('inbox'), needs: 'full', load: () => import('./Inbox.tsx') },
    {
      path: '/inbox/:fileId',
      title: () => t('review'),
      needs: 'full',
      load: () => import('./Review.tsx'),
    },
  ],
  nav: [
    {
      id: 'inbox',
      title: () => t('inbox'),
      icon: 'inbox',
      href: '/inbox',
      order: 450,
      badge: waiting,
    },
  ],
  jobs: [
    {
      id: 'inbox-accept',
      on: ['open'],
      run: async (v, signal) => (await import('../../inbox/accept.ts')).finishAccepts(v, signal),
    },
    {
      id: 'inbox-read',
      on: ['open', 'change'],
      after: ['gmail'],
      run: async (v, signal) => (await import('../../inbox/read.ts')).readInbox(v, signal),
    },
  ],
  panels: [
    {
      slot: 'home.tab',
      id: 'inbox',
      order: 100,
      title: () => t('inbox'),
      when: ({ vault }) => isFull(vault),
      badge: ({ vault }) => waiting(vault),
      load: () => import('./InboxList.tsx'),
    },
    {
      slot: 'settings.section',
      id: 'suggestions',
      order: 400,
      title: () => t('settings'),
      when: ({ vault }) => vault !== null && isFull(vault),
      load: () => import('./SettingsPanel.tsx'),
    },
  ],
  actions: [
    {
      target: 'file',
      id: 'read-again',
      order: 700,
      title: () => t('readAgain'),
      icon: 'refresh',
      when: mayRead,
      run: async ({ vault, file }) => (await import('./rereading.ts')).reread(vault, file),
    },
    {
      target: 'file',
      id: 'replace-scan',
      order: 750,
      title: () => t('replaceScan'),
      icon: 'camera',
      when: mayRead,
      run: async ({ vault, file }) => {
        const { openDialog } = await import('../../shell/dialogs.tsx');
        await openDialog(() => import('./ReplaceDialog.tsx'), { vault, file });
      },
    },
  ],
});
