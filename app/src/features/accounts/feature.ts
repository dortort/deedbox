import { defineFeature } from '../../feature.ts';
import { hasAccounts } from './hasAccounts.ts';
import { t } from './strings.ts';

export default defineFeature({
  id: 'accounts',
  panels: [
    {
      slot: 'page.section',
      id: 'accounts',
      order: 250,
      title: () => t('title'),
      when: ({ page }) => hasAccounts(page),
      load: () => import('./AccountsPanel.tsx'),
    },
  ],
});
