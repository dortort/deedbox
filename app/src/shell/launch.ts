import { signal } from '@preact/signals';

/** What Google Drive hands over when Deedbox is opened from its Open with or New menu. */
export type Launch =
  | { action: 'open'; ids: string[]; resourceKeys: Record<string, string>; userId: string }
  | { action: 'create'; folderId: string; userId: string };

/** Whoever acts on it sets it back to null. */
export const launch = signal<Launch | null>(null);

function isId(value: unknown): value is string {
  return typeof value === 'string' && /^[\w-]+$/.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Anyone can write such a link, so whatever does not look like Drive's own form is dropped. */
export function parseLaunch(search: string): Launch | null {
  const text = new URLSearchParams(search).get('state');
  if (!text) return null;
  let state: unknown;
  try {
    state = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(state) || !isId(state.userId)) return null;
  const { userId } = state;
  if (state.action === 'create') {
    return isId(state.folderId) ? { action: 'create', folderId: state.folderId, userId } : null;
  }
  const ids = Array.isArray(state.ids) ? state.ids.filter(isId) : [];
  if (state.action !== 'open' || ids.length === 0) return null;
  const given = isRecord(state.resourceKeys) ? state.resourceKeys : {};
  const resourceKeys = Object.fromEntries(
    ids.flatMap((id) => {
      const key = given[id];
      return isId(key) ? [[id, key]] : [];
    }),
  );
  return { action: 'open', ids, resourceKeys, userId };
}
