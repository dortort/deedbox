import type { App } from '../../app.ts';
import { defineFeature } from '../../feature.ts';
import { openDialog } from '../../shell/dialogs.tsx';
import { navigate } from '../../shell/router.ts';
import { canAddTo } from '../../vault/rights.ts';
import { canConvert } from './convert.ts';
import { offersFolders } from './folders.ts';
import { t } from './strings.ts';

/** For what the shell asks without saying of which household. */
let app: App | null = null;

export default defineFeature({
  id: 'people',
  start(started) {
    app = started;
    return () => (app = null);
  },
  routes: [
    {
      path: '/contacts/import',
      title: () => t('importTitle'),
      load: () => import('./ImportScreen.tsx'),
    },
  ],
  commands: [
    {
      id: 'people.import',
      title: () => t('importTitle'),
      keywords: 'vcard vcf address book',
      when: () => {
        const vault = app?.vault.value;
        return vault ? canAddTo(vault, 'contacts') : false;
      },
      run: () => navigate('/contacts/import'),
    },
  ],
  panels: [
    {
      slot: 'add.source',
      id: 'people.import',
      order: 900,
      title: () => t('importTitle'),
      when: ({ vault, dest }) => dest.to === 'inbox' && canAddTo(vault, 'contacts'),
      load: () => import('./ImportSource.tsx'),
    },
    {
      slot: 'page.section',
      id: 'people.folders',
      // Before the files, which these folders are for.
      order: 290,
      title: () => t('folders'),
      when: ({ vault, page }) => offersFolders(vault, page),
      load: () => import('./FoldersPanel.tsx'),
    },
  ],
  actions: [
    {
      target: 'page',
      id: 'people.to-family',
      order: 300,
      title: () => t('toFamily'),
      icon: 'family',
      when: ({ vault, page }) =>
        page.type?.id === 'contacts.person' && canConvert(vault, page, 'family'),
      run: async ({ vault, page }) => (await import('./actions.ts')).moveTo(vault, page, 'family'),
    },
    {
      target: 'page',
      id: 'people.to-contacts',
      order: 300,
      title: () => t('toContacts'),
      icon: 'contacts',
      when: ({ vault, page }) =>
        page.type?.id === 'family.person' && canConvert(vault, page, 'contacts'),
      run: async ({ vault, page }) =>
        (await import('./actions.ts')).moveTo(vault, page, 'contacts'),
    },
    {
      target: 'page',
      id: 'people.marriage',
      order: 310,
      title: () => t('marriage'),
      icon: 'link',
      when: ({ vault, page }) =>
        page.type?.id === 'family.person' && page.can.canEdit && canAddTo(vault, 'family'),
      run: ({ vault, page }) => void openDialog(() => import('./AddMarriage.tsx'), { vault, page }),
    },
    {
      target: 'page',
      id: 'people.export',
      order: 320,
      title: () => t('exportCard'),
      icon: 'download',
      when: ({ page }) =>
        ['family.person', 'contacts.person', 'contacts.company'].includes(page.type?.id ?? ''),
      run: async ({ page }) => (await import('./exportCard.ts')).exportCard(page),
    },
  ],
});
