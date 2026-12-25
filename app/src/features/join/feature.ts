import { defineFeature } from '../../feature.ts';
import { t } from './strings.ts';

export default defineFeature({
  id: 'join',
  routes: [
    {
      path: '/join/:manifestId',
      title: () => t('title'),
      needs: 'none',
      load: () => import('./Join.tsx'),
    },
  ],
});
