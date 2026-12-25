import { effect, untracked } from '@preact/signals';
import type { App } from '../../app.ts';
import { defineFeature } from '../../feature.ts';
import { missingGrants } from '../../sharing/manifests.ts';
import { launch } from '../../shell/launch.ts';
import type { Launch } from '../../shell/launch.ts';
import { navigate, route } from '../../shell/router.ts';
import { t } from './strings.ts';

/** The files of the platform check go to the check. */
async function takeLaunch(app: App, opened: Launch): Promise<void> {
  const { isForCheck } = await import('../../checks/openWith.ts');
  if (await isForCheck(app, opened)) return;
  if (launch.peek() === opened) navigate('/open', { replace: true });
}

export default defineFeature({
  id: 'grants',
  routes: [
    { path: '/open', title: () => t('title'), needs: 'none', load: () => import('./Open.tsx') },
  ],
  jobs: [
    {
      id: 'grants',
      on: ['open', 'change'],
      needs: 'any',
      run: async (v) => {
        const { reconcileManifests } = await import('../../sharing/manifests.ts');
        await reconcileManifests(v);
      },
    },
  ],
  panels: [
    {
      slot: 'banner',
      id: 'grants',
      order: 300,
      title: () => t('banner'),
      // Joining asks for the same.
      when: ({ vault }) =>
        vault !== null &&
        !route.value.path.startsWith('/join/') &&
        missingGrants(vault).value.length > 0,
      load: () => import('./GrantsBanner.tsx'),
    },
  ],
  start: (app) =>
    effect(() => {
      const opened = launch.value;
      if (opened?.action !== 'open' || app.auth.state.value.status !== 'active') return;
      untracked(() => void takeLaunch(app, opened).catch((error) => console.warn(error)));
    }),
});
