import { SignInError } from '../core/errors.ts';
import type { Probe } from './probe.ts';
import { t } from './strings.ts';

const renewal: Probe = {
  id: 'renewal',
  decision: '0005',
  title: () => t('renewalTitle'),
  about: () => t('renewalAbout'),
  needs: { person: true },
  async run({ app: { auth, clock } }) {
    const before = auth.state.peek();
    const startedAt = clock.now();
    const minutesLeft =
      before.status === 'active' ? Math.round((before.expiresAt - startedAt) / 60_000) : 0;
    try {
      await auth.renew();
    } catch (error) {
      // The other kinds are something the person did in the window.
      if (!(error instanceof SignInError && error.kind === 'popup-blocked')) throw error;
      return {
        outcome: 'refused',
        detail: t('renewalBlocked'),
        data: { minutesLeft, reason: error.kind },
      };
    }
    const seconds = Math.round((clock.now() - startedAt) / 100) / 10;
    return {
      outcome: 'confirmed',
      detail: t('renewalDone', { n: seconds }),
      data: { minutesLeft, seconds },
    };
  },
};

export default [renewal];
