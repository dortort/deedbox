import type { App } from '../../app.ts';
import { defineFeature } from '../../feature.ts';
import { navigate } from '../../shell/router.ts';
import { activity } from './activity.ts';
import { currentDay, followDay } from './day.ts';
import { canAdd, canChange, pressingCount, remindersOn } from './listing.ts';
import { t } from './strings.ts';

/** For the command, which does not say for which household. */
let app: App | null = null;

export default defineFeature({
  id: 'reminders',
  routes: [{ path: '/reminders', title: () => t('title'), load: () => import('./Reminders.tsx') }],
  nav: [
    {
      id: 'reminders',
      title: () => t('title'),
      icon: 'reminder',
      href: '/reminders',
      order: 600,
      badge: pressingCount,
    },
  ],
  commands: [
    {
      id: 'reminders',
      title: () => t('command'),
      keywords: t('commandWords'),
      run: () => navigate('/reminders'),
    },
    {
      id: 'new-reminder',
      title: () => t('add'),
      when: () => {
        const vault = app?.vault.value;
        return Boolean(vault && canAdd(vault));
      },
      async run() {
        const vault = app?.vault.value;
        if (vault) await (await import('./changes.ts')).addReminder(vault, null);
      },
    },
  ],
  jobs: [
    {
      id: 'auto-reminders',
      on: ['open', 'change'],
      // Whoever changes a date moves its reminder, also a member who sees only that record.
      needs: 'any',
      run: async (v, signal) =>
        (await import('../../reminders/autoJob.ts')).updateAutoReminders(v, signal),
    },
  ],
  panels: [
    {
      slot: 'home.tab',
      id: 'reminders',
      order: 300,
      title: () => t('title'),
      badge: ({ vault }) => pressingCount(vault),
      load: () => import('./ReminderList.tsx'),
    },
    {
      slot: 'page.section',
      id: 'reminders',
      order: 500,
      title: () => t('title'),
      when: ({ vault, page }) =>
        canChange(vault, page) || remindersOn(page, currentDay(vault.app)).length > 0,
      load: () => import('./RemindersPanel.tsx'),
    },
  ],
  activity,
  start(started) {
    app = started;
    const stop = followDay(started);
    return () => {
      stop();
      app = null;
    };
  },
});
