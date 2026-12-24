import { defineFeature } from '../../feature.ts';
import { t } from './strings.ts';

export default defineFeature({
  id: 'settings',
  routes: [
    {
      path: '/settings',
      title: () => t('title'),
      needs: 'none',
      load: () => import('./Settings.tsx'),
    },
  ],
  nav: [
    {
      id: 'settings',
      title: () => t('title'),
      icon: 'settings',
      href: '/settings',
      // After the categories, next to the account.
      order: 9000,
    },
  ],
  panels: [
    {
      slot: 'settings.section',
      id: 'household',
      order: 100,
      title: () => t('household'),
      when: ({ vault }) => vault !== null,
      load: () => import('./HouseholdSection.tsx'),
    },
    {
      slot: 'settings.section',
      id: 'appearance',
      order: 200,
      title: () => t('appearance'),
      load: () => import('./AppearanceSection.tsx'),
    },
    {
      slot: 'settings.section',
      id: 'account',
      order: 700,
      title: () => t('account'),
      load: () => import('./AccountSection.tsx'),
    },
    {
      slot: 'settings.section',
      id: 'about',
      order: 800,
      title: () => t('about'),
      load: () => import('./AboutSection.tsx'),
    },
  ],
  activity: {
    'vault.settings': ({ data }) =>
      Array.isArray(data?.['keys']) && data['keys'].includes('name')
        ? t('activityName')
        : t('activitySettings'),
  },
});
