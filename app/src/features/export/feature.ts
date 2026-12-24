import { effect } from '@preact/signals';
import { defineFeature } from '../../feature.ts';
import { t } from '../../export/strings.ts';
import { navigate } from '../../shell/router.ts';
import { cancelExport, isExporting, SECTION } from './state.ts';

const warn = (event: BeforeUnloadEvent) => event.preventDefault();

export default defineFeature({
  id: 'export',
  panels: [
    {
      slot: 'settings.section',
      id: 'export',
      order: 150,
      title: () => t('title'),
      when: ({ vault }) => vault !== null,
      load: () => import('./ExportPanel.tsx'),
    },
  ],
  commands: [
    {
      id: 'export',
      title: () => t('command'),
      keywords: t('commandWords'),
      run: () => navigate(SECTION),
    },
  ],
  activity: { 'vault.export': () => t('eventExported') },
  start(app) {
    void import('../../export/place.ts')
      .then(({ clearCopies }) => clearCopies(app))
      // The next start tries again.
      .catch(() => {});
    // Its documents are those of the household that was open.
    const stopFollowing = app.vault.subscribe(cancelExport);
    const stopWarning = effect(() => {
      if (!isExporting.value) return;
      addEventListener('beforeunload', warn);
      return () => removeEventListener('beforeunload', warn);
    });
    return () => {
      stopFollowing();
      stopWarning();
      cancelExport();
    };
  },
});
