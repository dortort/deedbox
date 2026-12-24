import { defineFeature } from '../../feature.ts';
import type { OpenVault } from '../../vault/open.ts';
import { t } from '../../reminders/calendar/strings.ts';
import { followLeftCalendars, leftBehind } from './left.ts';
import { isOffered } from './offered.ts';

const mayUse = (vault: OpenVault | null): vault is OpenVault =>
  vault !== null && vault.role !== 'partial' && vault.app.config.calendar;

export default defineFeature({
  id: 'calendar',
  jobs: [
    {
      id: 'calendar',
      on: ['open', 'change'],
      after: ['auto-reminders'],
      run: async (v, signal) => {
        // Most people never turn it on, and this is part of the first load.
        if (!v.app.config.calendar || !v.app.auth.hasScope('calendar')) return;
        const { mirrorReminders } = await import('../../reminders/calendar.ts');
        await mirrorReminders(v, signal, location.origin + location.pathname);
      },
    },
  ],
  panels: [
    {
      slot: 'settings.section',
      id: 'calendar',
      order: 300,
      title: () => t('title'),
      when: ({ vault }) => mayUse(vault),
      load: () => import('./SettingsPanel.tsx'),
    },
    {
      slot: 'home.card',
      id: 'calendar',
      order: 900,
      title: () => t('title'),
      when: ({ vault }) => mayUse(vault) && isOffered(vault),
      load: () => import('./OfferCard.tsx'),
    },
    {
      slot: 'banner',
      id: 'calendar-left',
      order: 200,
      title: () => t('title'),
      when: () => leftBehind.value.length > 0,
      load: () => import('./LeftBanner.tsx'),
    },
  ],
  start: (app) => (app.config.calendar ? followLeftCalendars(app) : () => {}),
});
