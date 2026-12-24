import { effect, untracked } from '@preact/signals';
import type { App } from '../../app.ts';
import { t } from '../../checks/strings.ts';
import { defineFeature } from '../../feature.ts';
import { launch } from '../../shell/launch.ts';
import type { Launch } from '../../shell/launch.ts';
import { navigate } from '../../shell/router.ts';

async function takeLaunch(app: App, opened: Launch): Promise<void> {
  const { noteLaunch } = await import('../../checks/openWith.ts');
  if (!(await noteLaunch(app, opened))) return;
  if (launch.peek() === opened) launch.value = null;
  navigate('/checks');
}

export default defineFeature({
  id: 'checks',
  routes: [
    {
      path: '/checks',
      title: () => t('title'),
      needs: 'none',
      load: () => import('./Checks.tsx'),
    },
  ],
  start: (app) =>
    effect(() => {
      const opened = launch.value;
      if (opened?.action !== 'open' || app.auth.state.value.status !== 'active') return;
      untracked(() => void takeLaunch(app, opened).catch((error) => console.warn(error)));
    }),
});
