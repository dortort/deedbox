import { defineFeature } from '../../feature.ts';
import { locksOf } from '../../vault/fieldLockState.ts';
import { noticeOf, isOffered } from './notices.ts';
import { t } from './strings.ts';
import { followLocks, mayHaveKey, sealNow } from './work.ts';

const STEPS = { on: 'didOn', off: 'didOff', passphrase: 'didPassphrase', key: 'didKey' } as const;

export default defineFeature({
  id: 'locked-fields',
  jobs: [
    {
      id: 'seal',
      on: ['open', 'change'],
      after: ['grants'],
      run: async (v, signal) => {
        // Most households never turn it on, and the rest of this is not part of the first load.
        if (locksOf(v.model.vault.peek())) await sealNow(v, signal);
      },
    },
  ],
  panels: [
    {
      slot: 'settings.section',
      id: 'locked-fields',
      order: 330,
      title: () => t('title'),
      when: ({ vault }) => mayHaveKey(vault),
      load: () => import('./Section.tsx'),
    },
    {
      slot: 'page.section',
      id: 'locked-fields',
      order: 30,
      title: () => t('offerTitle'),
      when: ({ page, vault }) => page.category === 'passwords' && isOffered(vault),
      load: () => import('./OfferCard.tsx'),
    },
    {
      slot: 'banner',
      id: 'locked-fields',
      order: 450,
      title: () => t('title'),
      when: ({ vault }) => mayHaveKey(vault) && noticeOf(vault) !== null,
      load: () => import('./NoticeBanner.tsx'),
    },
  ],
  activity: {
    'vault.lock': ({ data }) => t(STEPS[data?.['step'] as keyof typeof STEPS] ?? 'didOn'),
  },
  start: followLocks,
});
