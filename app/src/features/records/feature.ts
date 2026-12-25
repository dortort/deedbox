import { registry } from '@deedbox/registry';
import type { App } from '../../app.ts';
import { defineFeature } from '../../feature.ts';
import type { NavEntry } from '../../feature.ts';
import { route } from '../../shell/router.ts';
import { iconName } from '../../ui/Icon.tsx';
import { missingDocuments } from '../../vault/missing.ts';
import { seesCategory } from '../../vault/rights.ts';
import { actions, creatableIn, newRecord } from './actions.ts';
import { activity } from './activity.ts';
import { categoryById, categoryName, titleOf } from './names.ts';
import { canEdit } from './rights.ts';
import { t } from './strings.ts';

/** For what the shell asks without saying of which household. */
let app: App | null = null;

function openPage() {
  return app?.vault.value?.model.pages.value.get(route.value.params['pageId'] ?? '');
}

function categoryTitle(): string {
  const id = route.value.params['category'] ?? '';
  return categoryById(id) ? categoryName(id) : t('unknownCategory');
}

export default defineFeature({
  id: 'records',
  start(started) {
    app = started;
    return () => (app = null);
  },
  routes: [
    { path: '/c/:category', title: categoryTitle, load: () => import('./CategoryScreen.tsx') },
    {
      path: '/p/:pageId',
      title() {
        const page = openPage();
        return page ? titleOf(page) : t('notHere');
      },
      load: () => import('./RecordScreen.tsx'),
    },
  ],
  nav: registry.categories.map(({ id, icon, order }): NavEntry => ({
    id: `category-${id}`,
    title: () => categoryName(id),
    icon: iconName(icon),
    href: `/c/${id}`,
    order: 1000 + order,
    when: (v) => seesCategory(v, id),
  })),
  commands: [
    {
      id: 'new-record',
      title: () => t('newRecord'),
      when: () => {
        const vault = app?.vault.value;
        return vault ? creatableIn(vault).length > 0 : false;
      },
      async run() {
        const vault = app?.vault.value;
        if (vault) await newRecord(vault);
      },
    },
  ],
  panels: [
    {
      slot: 'page.section',
      id: 'details',
      order: 100,
      title: () => t('details'),
      load: () => import('./DetailsPanel.tsx'),
    },
    {
      slot: 'page.section',
      id: 'suggested',
      order: 350,
      title: () => t('suggested'),
      when: ({ vault, page }) => canEdit(vault, page) && missingDocuments(vault, page).length > 0,
      load: () => import('./SuggestedPanel.tsx'),
    },
    {
      slot: 'page.section',
      id: 'notes',
      order: 400,
      title: () => t('notes'),
      load: () => import('./NotesPanel.tsx'),
    },
  ],
  actions,
  activity,
});
