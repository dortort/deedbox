import { defineFeature } from '../../feature.ts';
import { keepCritical } from '../../offline/job.ts';
import { t } from '../../offline/strings.ts';
import { askToKeep, catchUp, followCopies, JOB } from './start.ts';

export default defineFeature({
  id: 'offline',
  jobs: [{ id: JOB, on: ['open', 'change'], needs: 'any', run: keepCritical }],
  panels: [
    {
      slot: 'settings.section',
      id: 'storage',
      order: 500,
      title: () => t('onThisDevice'),
      load: () => import('./StoragePanel.tsx'),
    },
  ],
  start(app) {
    const undo = [
      followCopies(app),
      catchUp(app, navigator.serviceWorker),
      askToKeep(app, document, navigator.storage),
    ];
    return () => undo.forEach((stop) => stop());
  },
});
