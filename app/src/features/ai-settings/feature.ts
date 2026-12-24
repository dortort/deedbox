import { followChoice } from '../../ai/active.ts';
import { defineFeature } from '../../feature.ts';
import { t } from './strings.ts';

export default defineFeature({
  id: 'ai-settings',
  panels: [
    {
      slot: 'settings.section',
      id: 'ai',
      order: 350,
      title: () => t('title'),
      load: () => import('./AiPanel.tsx'),
    },
  ],
  start: followChoice,
});
