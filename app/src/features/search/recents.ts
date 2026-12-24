import { effect, untracked } from '@preact/signals';
import { followVisits } from '../../activity/visits.ts';
import type { App } from '../../app.ts';
import type { SearchResult } from '../../search/index.ts';
import { live } from '../../sync/registers.ts';
import type { PrefsDoc } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import { prefsOf } from '../../vault/privateStore.ts';

const KEPT = 20;
const SHOWN = 8;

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
  const stopRecording = followVisits(app, (v, { id, kind }) => {
    // Losing an entry of this list is no reason to disturb anybody.
    void remember(v, [id, kind]).catch(() => {});
  });
  return () => {
    stopLoading();
    stopRecording();
  };
}
