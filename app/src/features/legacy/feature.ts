import { defineFeature } from '../../feature.ts';
import { reviewIsDue } from '../../legacy/designee.ts';
import { t } from './strings.ts';

const PATH = '/legacy';
const STEPS = {
  name: 'didName',
  remove: 'didRemove',
  confirm: 'didConfirm',
  kit: 'didKit',
} as const;

export default defineFeature({
  id: 'legacy',
  routes: [
    { path: PATH, title: () => t('title'), needs: 'full', load: () => import('./Legacy.tsx') },
  ],
  nav: [{ id: 'legacy', title: () => t('title'), icon: 'archive', href: PATH, order: 990 }],
  panels: [
    {
      slot: 'home.card',
      id: 'legacy',
      order: 50,
      title: () => t('reviewTitle'),
      when: ({ vault }) => vault.role === 'owner' && reviewIsDue(vault),
      load: () => import('./HomeCard.tsx'),
    },
  ],
  activity: {
    'member.legacy': ({ data }) => {
      const step = data?.['step'] as keyof typeof STEPS;
      return t(STEPS[step] ?? 'didChange');
    },
  },
});
