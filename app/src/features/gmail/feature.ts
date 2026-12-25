import { defineFeature } from '../../feature.ts';
import type { Feature } from '../../feature.ts';
import { t } from '../../gmail/strings.ts';
import { isDue, isOffered } from './offered.ts';

// Compared here and not through `config`, so that a build without it has none of the code.
const parts: Omit<Feature, 'id'> =
  import.meta.env.VITE_GMAIL_IMPORT === 'on'
    ? {
        jobs: [
          {
            id: 'gmail',
            on: ['open'],
            run: async (v, signal) => {
              const { importMail } = await import('../../gmail/import.ts');
              await importMail(v, signal);
            },
          },
        ],
        panels: [
          {
            slot: 'settings.section',
            id: 'gmail',
            order: 420,
            title: () => t('title'),
            when: ({ vault }) => isOffered(vault),
            load: () => import('./SettingsPanel.tsx'),
          },
          {
            slot: 'home.card',
            id: 'gmail',
            order: 80,
            title: () => t('title'),
            when: ({ vault }) => isOffered(vault) && isDue(vault),
            load: () => import('./HomeCard.tsx'),
          },
        ],
      }
    : {};

export default defineFeature({ id: 'gmail', ...parts });
