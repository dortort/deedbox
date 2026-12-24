import { flushWhenHidden } from '../../activity/household.ts';
import { recordViews } from '../../activity/views.ts';
import { defineFeature } from '../../feature.ts';
import { navigate } from '../../shell/router.ts';
import { activity } from './activity.ts';
import { t } from './strings.ts';

export default defineFeature({
  id: 'activity',
  routes: [{ path: '/activity', title: () => t('title'), load: () => import('./Activity.tsx') }],
  commands: [
    {
      id: 'activity',
      title: () => t('command'),
      keywords: t('commandWords'),
      run: () => navigate('/activity'),
    },
  ],
  panels: [
    {
      slot: 'home.tab',
      id: 'activity',
      order: 400,
      title: () => t('title'),
      load: () => import('./ActivityList.tsx'),
    },
    {
      slot: 'page.section',
      id: 'activity',
      order: 600,
      title: () => t('recordTitle'),
      load: () => import('./RecordPanel.tsx'),
    },
  ],
  activity,
  start(app) {
    const stopViews = recordViews(app);
    const stopFlushing = flushWhenHidden(app);
    return () => {
      stopViews();
      stopFlushing();
    };
  },
});
