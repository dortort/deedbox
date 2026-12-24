import { defineFeature } from '../../feature.ts';
import { bindShortcut } from './palette.ts';
import { followRecents } from './recents.ts';
import { t } from './strings.ts';

export default defineFeature({
  id: 'search',
  routes: [{ path: '/search', title: () => t('title'), load: () => import('./SearchScreen.tsx') }],
  nav: [{ id: 'search', title: () => t('title'), icon: 'search', href: '/search', order: 200 }],
  start(app) {
    const stopRecents = followRecents(app);
    const unbind = bindShortcut(app);
    return () => {
      unbind();
      stopRecents();
    };
  },
});
