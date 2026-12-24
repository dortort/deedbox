import { computed, effect, untracked } from '@preact/signals';
import type { App } from '../../app.ts';
import type { SearchResult } from '../../search/index.ts';
import { route } from '../../shell/router.ts';
import { live } from '../../sync/registers.ts';
import type { PrefsDoc } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';

const KEPT = 20;
const SHOWN = 8;

const prefsOf = (app: App) => app.private.doc<PrefsDoc>('prefs.json');

type Recent = readonly [id: string, kind: SearchResult['kind']];

function recentsOf(prefs: PrefsDoc | undefined, vaultId: string): Recent[] {
  return Object.entries(live(prefs?.recents ?? {}))
    .filter(([, { v }]) => v?.vaultId === vaultId)
    .toSorted(([, a], [, b]) => (a.t < b.t ? 1 : -1))
    .map(([id, { v }]) => [id, v?.kind ?? 'page']);
}

function resolve({ model }: OpenVault, [id, kind]: Recent): SearchResult[] {
  if (kind === 'page') {
    const page = model.pages.value.get(id);
    return page ? [{ kind, page }] : [];
  }
  const file = model.files.value.get(id);
  return file ? [{ kind, file }] : [];
}

/** What this person opened last in this household, as far as it is still there. */
export function recentItems(v: OpenVault): SearchResult[] {
  return recentsOf(prefsOf(v.app).value.value, v.id)
    .flatMap((recent) => resolve(v, recent))
    .slice(0, SHOWN);
}

async function remember(v: OpenVault, [id, kind]: Recent): Promise<void> {
  const prefs = prefsOf(v.app);
  if (recentsOf(prefs.value.peek(), v.id)[0]?.[0] === id) return;
  await prefs.edit((e, current) => {
    // A register that is set to the value it has keeps its old time, and the time is the order.
    e.del(['recents', id]);
    e.set(['recents', id], { vaultId: v.id, kind });
    const others = recentsOf(current, v.id).filter(([other]) => other !== id);
    for (const [other] of others.slice(KEPT - 1)) e.del(['recents', other]);
  });
}

function recentAt(path: string): Recent | null {
  const [, screen, id] = /^\/([pf])\/([^/]+)$/.exec(path) ?? [];
  return id === undefined ? null : [id, screen === 'p' ? 'page' : 'file'];
}

/** Keeps the list up to date from the address. The result stops that. */
export function followRecents(app: App): () => void {
  const stopLoading = effect(() => {
    if (app.vault.value === null) return;
    // Before a new sign-in nobody else reads the copy on this device.
    untracked(
      () =>
        void prefsOf(app)
          .load()
          .catch(() => {}),
    );
  });
  // Other changes of the address, such as a tab, are not another visit.
  const path = computed(() => route.value.path);
  const stopRecording = effect(() => {
    const vault = app.vault.value;
    const recent = recentAt(path.value);
    if (!vault || !recent) return;
    untracked(() => {
      // Losing an entry of this list is no reason to disturb anybody.
      if (resolve(vault, recent).length > 0) void remember(vault, recent).catch(() => {});
    });
  });
  return () => {
    stopLoading();
    stopRecording();
  };
}
