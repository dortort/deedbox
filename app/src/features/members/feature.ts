import type { App } from '../../app.ts';
import { defineFeature } from '../../feature.ts';
import { driftOf } from '../../sharing/drift/state.ts';
import { navigate, route } from '../../shell/router.ts';
import type { ActivityEvent } from '../../vault/formats.ts';
import { t } from './strings.ts';

const PATH = '/people';

let app: App | null = null;

const nameIn = ({ data }: ActivityEvent): string => {
  const name = data?.['name'];
  return typeof name === 'string' && name ? name : t('somebody');
};

export default defineFeature({
  id: 'members',
  routes: [
    {
      path: PATH,
      title: () => t('title'),
      needs: 'full',
      load: () => import('./MembersScreen.tsx'),
    },
  ],
  nav: [
    {
      id: 'members',
      title: () => t('title'),
      icon: 'people',
      href: PATH,
      order: 900,
      badge: (v) => driftOf(v).value.length,
    },
  ],
  commands: [
    {
      id: 'members.invite',
      title: () => t('inviteTitle'),
      keywords: t('inviteWords'),
      when: () => (app?.vault.value?.role ?? 'partial') !== 'partial',
      run: () => navigate(`${PATH}?invite=`),
    },
  ],
  jobs: [
    {
      id: 'access-expiry',
      on: ['open', 'change'],
      run: async (v) => (await import('../../sharing/drift.ts')).endExpired(v),
    },
    {
      id: 'drift',
      on: ['open', 'change'],
      // Both change who has access, or show items that were not known before.
      after: ['grants', 'access-expiry'],
      run: async (v) => (await import('../../sharing/drift.ts')).checkDrift(v),
    },
  ],
  panels: [
    {
      slot: 'banner',
      id: 'members.drift',
      order: 400,
      title: () => t('findings'),
      when: ({ vault }) =>
        vault !== null &&
        vault.role !== 'partial' &&
        route.value.path !== PATH &&
        driftOf(vault).value.length > 0,
      load: () => import('./DriftBanner.tsx'),
    },
  ],
  activity: {
    'member.invite': (e) =>
      t(e.data?.['accepted'] ? 'eventAccepted' : 'eventInvited', { name: nameIn(e) }),
    'member.change': (e) => t('eventChanged', { name: nameIn(e) }),
    'member.remove': (e) =>
      t(e.data?.['expired'] ? 'eventExpired' : 'eventRemoved', { name: nameIn(e) }),
  },
  start(current) {
    app = current;
    return () => {
      app = null;
    };
  },
});
