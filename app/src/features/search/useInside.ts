import { useEffect, useState } from 'preact/hooks';
import { searchInside } from '../../search/inside.ts';
import type { VaultFile } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';

export interface Inside {
  status: 'idle' | 'searching' | 'failed' | 'done';
  files: VaultFile[];
  search: () => void;
}

/** A look inside documents, for one query at a time. Another query ends it. */
export function useInside(v: OpenVault, query: string): Inside {
  const [asked, setAsked] = useState<string | null>(null);
  const [answer, setAnswer] = useState<{ query: string; files: VaultFile[] | null } | null>(null);

  useEffect(() => {
    if (asked !== query) {
      setAsked(null);
      return;
    }
    const request = new AbortController();
    const ask = async () => {
      try {
        const files = await searchInside(v, query, request.signal);
        setAnswer({ query, files });
      } catch (error) {
        if (request.signal.aborted) return;
        console.warn(error);
        setAnswer({ query, files: null });
        setAsked(null);
      }
    };
    void ask();
    return () => request.abort();
  }, [v, query, asked]);

  const search = () => {
    setAnswer(null);
    setAsked(query);
  };
  if (answer?.query === query) {
    return { status: answer.files ? 'done' : 'failed', files: answer.files ?? [], search };
  }
  return { status: asked === query ? 'searching' : 'idle', files: [], search };
}
