import { recordName } from '../../activity/names.ts';
import { defineFeature } from '../../feature.ts';
import type { ActivityEvent } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import { t } from './strings.ts';

function ends({ title, page, data }: ActivityEvent, v: OpenVault) {
  return {
    title: recordName(v, page, title) ?? t('aRecord'),
    other: recordName(v, data?.['id']) ?? t('aRecord'),
  };
}

export default defineFeature({
  id: 'connections',
  panels: [
    {
      slot: 'page.section',
      id: 'connections',
      order: 200,
      title: () => t('title'),
      load: () => import('./ConnectionsPanel.tsx'),
    },
  ],
  jobs: [
    {
      id: 'connections-repair',
      on: ['open'],
      run: async (v, signal) => {
        // A device that is offline may not have the code yet, and could not repair anything either.
        await v.app.auth.token(signal);
        const { repairConnections } = await import('../../vault/ops/connectionsRepair.ts');
        await repairConnections(v, signal);
      },
    },
  ],
  activity: {
    'connection.add': (e, v) => t('activityAdd', ends(e, v)),
    'connection.remove': (e, v) => t('activityRemove', ends(e, v)),
  },
});
