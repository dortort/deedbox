import type { App } from '../../app.ts';
import { defineFeature } from '../../feature.ts';
import { householdName } from '../../shell/households.ts';
import { navigate } from '../../shell/router.ts';
import HomeScreen from './HomeScreen.tsx';
import { t } from './strings.ts';

let app: App | null = null;

export default defineFeature({
  id: 'home',
  routes: [
    {
      path: '/',
      // Someone with several households tells their tabs apart by the name.
      title: () => (app?.vault.value && householdName(app.vault.value)) || t('title'),
      // Part of the shell: everybody starts here, and it must open without a connection from the
      // first visit on, before the service worker has seen any lazy file go by.
      load: async () => ({ default: HomeScreen }),
    },
  ],
  nav: [{ id: 'home', title: () => t('title'), icon: 'home', href: '/', order: 100 }],
  commands: [
    {
      id: 'home',
      title: () => t('command'),
      keywords: t('commandWords'),
      run: () => navigate('/'),
    },
  ],
  start(started) {
    app = started;
    return () => {
      app = null;
    };
  },
});
