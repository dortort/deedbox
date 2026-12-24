import { defineFeature } from '../../feature.ts';
import type { ActivityEvent } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import { t } from './strings.ts';

const quoted = (name: string | undefined) => (name ? `“${name}”` : t('aRecord'));

function ends({ title, page, data }: ActivityEvent, v: OpenVault) {
  const pages = v.model.pages.value;
  const titleOf = (id: unknown) => pages.get(String(id))?.title;
  return { title: quoted(title ?? titleOf(page)), other: quoted(titleOf(data?.['id'])) };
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
