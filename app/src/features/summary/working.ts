import { useEffect, useRef, useState } from 'preact/hooks';
import { buildSummary } from '../../summary/build.ts';
import { saveSummary, SUMMARY_NAME } from '../../summary/save.ts';
import { hashOf, savedSummary, sourceOf } from '../../summary/state.ts';
import { saveBlob } from '../../preview/download.ts';
import { explain } from '../../shell/attempt.ts';
import { readTags } from '../../vault/tags.ts';
import type { OpenVault } from '../../vault/open.ts';
import { t } from './strings.ts';

export type Target = 'save' | 'download';

export interface Working {
  target: Target;
  /** Null until the first page is written. */
  fraction: number | null;
}

/** Whether the saved summary still tells what the household holds. Null while that is worked out. */
export function useIsCurrent(v: OpenVault): boolean | null {
  const hash = readTags(savedSummary(v)?.item.appProperties)?.hash;
  const source = sourceOf(v);
  const [made, setMade] = useState<{ source: string; hash: string } | null>(null);
  useEffect(() => {
    let isStale = false;
    void (async () => {
      const found = await hashOf(source);
      if (!isStale) setMade({ source, hash: found });
    })();
    return () => {
      isStale = true;
    };
  }, [source]);
  return made?.source === source ? made.hash === hash : null;
}

/** Makes one summary at a time. Leaving the screen stops it. */
export function useSummary(v: OpenVault, onSaved: () => void) {
  const [working, setWorking] = useState<Working | null>(null);
  const [error, setError] = useState<string | null>(null);
  const runningRef = useRef<AbortController | null>(null);
  useEffect(() => () => runningRef.current?.abort(), []);

  async function start(target: Target, sensitive: boolean): Promise<void> {
    if (runningRef.current) return;
    const stopping = new AbortController();
    const { signal } = stopping;
    runningRef.current = stopping;
    setError(null);
    setWorking({ target, fraction: null });
    const onProgress = (fraction: number) => {
      if (!signal.aborted) setWorking({ target, fraction });
    };
    try {
      if (target === 'save') {
        await saveSummary(v, { sensitive, onProgress }, signal);
        if (!signal.aborted) onSaved();
      } else {
        const blob = await buildSummary(v, { sensitive, onProgress }, signal);
        signal.throwIfAborted();
        saveBlob(blob, SUMMARY_NAME);
      }
    } catch (caught) {
      if (!signal.aborted) {
        console.warn(caught);
        setError(explain(caught, t(target === 'save' ? 'saveFailed' : 'failed')));
      }
    } finally {
      runningRef.current = null;
      setWorking(null);
    }
  }

  return { cancel: () => runningRef.current?.abort(), error, start, working };
}
