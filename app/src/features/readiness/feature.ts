import { defineFeature } from '../../feature.ts';
import { t } from './strings.ts';

export default defineFeature({
  id: 'readiness',
  routes: [
    {
      path: '/readiness',
      title: () => t('title'),
      needs: 'full',
      load: () => import('./ReadinessScreen.tsx'),
    },
  ],
  nav: [
    { id: 'readiness', title: () => t('title'), icon: 'readiness', href: '/readiness', order: 700 },
  ],
  jobs: [
    {
      id: 'score',
      on: ['open', 'change'],
      run: async (v) => (await import('../../score/snapshot.ts')).keepSnapshot(v),
    },
  ],
  panels: [
    {
      slot: 'home.card',
      id: 'readiness',
      order: 100,
      title: () => t('title'),
      when: ({ vault }) => vault.role !== 'partial',
      load: () => import('./HomeCard.tsx'),
    },
  ],
});
