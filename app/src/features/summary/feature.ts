import { defineFeature } from '../../feature.ts';
import { t } from './strings.ts';

const PATH = '/summary';

export default defineFeature({
  id: 'summary',
  routes: [
    { path: PATH, title: () => t('title'), needs: 'full', load: () => import('./Summary.tsx') },
  ],
  nav: [{ id: 'summary', title: () => t('title'), icon: 'summary', href: PATH, order: 800 }],
  activity: { 'summary.save': () => t('eventSaved') },
});
