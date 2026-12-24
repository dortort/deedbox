import { computed, effect } from '@preact/signals';
import { useEffect, useMemo } from 'preact/hooks';
import { attempt } from '../../shell/attempt.ts';
import { toast } from '../../shell/toasts.tsx';
import type { Page } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { createDrafts } from './drafts.ts';
import type { Drafts } from './drafts.ts';
import { canEdit } from './rights.ts';
import { t } from './strings.ts';

export interface Editing extends Drafts {
  /** Saves, and offers to undo everything since the last time. */
  end(): Promise<void>;
}

/** What somebody types into this record is saved after a pause, and when they leave. */
export function useDrafts(
  vault: OpenVault,
  page: Page,
  kind: 'detailsChanged' | 'notesChanged',
): Editing {
  const pageId = page.id;
  const drafts = useMemo(() => {
    const made = createDrafts(vault, pageId);
    const end = async () => {
      const changes = await made.finish();
      if (made.error.peek() !== null) toast(t('saveFailed'));
      if (!changes) return;
      const run = () => void attempt(changes.undo);
      const message = kind === 'notesChanged' ? t(kind) : t(kind, { n: changes.count });
      toast(message, { action: { label: t('undo'), run } });
    };
    return { ...made, end };
  }, [vault, pageId, kind]);

  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && void drafts.flush();
    document.addEventListener('visibilitychange', onHide);
    // What could not be saved before is tried again once the record can be edited again.
    const isEditable = computed(() => {
      const current = vault.model.pages.value.get(pageId);
      return current !== undefined && canEdit(vault, current);
    });
    const stop = effect(() => {
      if (isEditable.value && drafts.values.peek().size > 0) void drafts.flush();
    });
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onHide);
      void drafts.end();
    };
  }, [drafts, vault, pageId]);
  return drafts;
}
