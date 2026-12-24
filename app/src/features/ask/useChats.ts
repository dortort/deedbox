import { useEffect, useState } from 'preact/hooks';
import { allChats } from '../../ask/chat.ts';
import type { OpenVault } from '../../vault/open.ts';

/** Fetches what other devices have added. What this one has can be shown before that. */
export function useChats({ app }: OpenVault) {
  const [state, setState] = useState<'loading' | 'loaded' | 'failed'>('loading');
  const [tries, setTries] = useState(0);
  const isActive = app.auth.state.value.status === 'active';
  useEffect(() => {
    let isCurrent = true;
    const set = (next: typeof state) => {
      if (isCurrent) setState(next);
    };
    allChats(app)
      .load()
      .then(
        () => set('loaded'),
        (error: unknown) => {
          console.warn(error);
          set('failed');
        },
      );
    return () => {
      isCurrent = false;
    };
  }, [app, isActive, tries]);
  return { state, again: () => setTries(tries + 1) };
}
