import { computed, effect, untracked } from '@preact/signals';
import type { App } from '../app.ts';
import { route } from '../shell/router.ts';
import type { OpenVault } from '../vault/open.ts';

export interface Visit {
  kind: 'page' | 'file';
  id: string;
}

function visitOf(path: string): Visit | null {
  const [, screen, id] = /^\/([pf])\/([^/]+)$/.exec(path) ?? [];
  return id === undefined ? null : { kind: screen === 'p' ? 'page' : 'file', id };
}

/** Tells of every record and file whose screen is opened, by the address. The result stops that. */
export function followVisits(app: App, tell: (v: OpenVault, visit: Visit) => void): () => void {
  // Other changes of the address, such as a tab, are not another visit.
  const path = computed(() => route.value.path);
  return effect(() => {
    const vault = app.vault.value;
    const visit = visitOf(path.value);
    if (!vault || !visit) return;
    untracked(() => {
      const { files, pages } = vault.model;
      const known = visit.kind === 'page' ? pages.value : files.value;
      if (known.has(visit.id)) tell(vault, visit);
    });
  });
}
