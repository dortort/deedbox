import { defineFeature } from '../../feature.ts';
import { appLock } from '../../lock/appLock.ts';
import { t } from '../../lock/strings.ts';

const isOn = () => (appLock.value?.record.value ?? null) !== null;
const lock = () => appLock.value?.lock();

export default defineFeature({
  id: 'app-lock',
  actions: [
    {
      target: 'account',
      id: 'lock',
      order: 700,
      title: () => t('lockAction'),
      icon: 'lock',
      when: isOn,
      run: lock,
    },
  ],
  commands: [
    {
      id: 'lock',
      title: () => t('lockCommand'),
      keywords: t('lockWords'),
      when: isOn,
      run: lock,
    },
  ],
  panels: [
    {
      slot: 'settings.section',
      id: 'app-lock',
      order: 550,
      title: () => t('title'),
      load: () => import('./AppLockPanel.tsx'),
    },
  ],
  start() {
    const app = appLock.peek();
    const stop = app?.watch();
    return () => {
      stop?.();
      app?.reset();
    };
  },
});
