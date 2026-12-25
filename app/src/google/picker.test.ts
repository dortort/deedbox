import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readConfig } from '../config.ts';
import { createPicker } from './picker.ts';

vi.mock('./script.ts', () => ({ loadScript: async () => {} }));

/** What each window of Google's was asked to show. */
let shown: string[][];
/** What the person picks in each of them. */
let choose: (ids: string[]) => string[];

type Callback = (r: { action: string; docs?: { id: string }[] }) => void;

/** The part of Google's library that the app uses. */
function library() {
  class DocsView {
    ids: string[] = [];
    setIncludeFolders = () => this;
    setMode = () => this;
    setSelectFolderEnabled = () => this;
    setFileIds(ids: string) {
      this.ids = ids.split(',');
      return this;
    }
  }
  class PickerBuilder {
    #ids: string[] = [];
    #callback: Callback = () => {};
    setAppId = () => this;
    setDeveloperKey = () => this;
    setOAuthToken = () => this;
    setMaxItems = () => this;
    enableFeature = () => this;
    build = () => ({
      dispose: () => {},
      setVisible: () => {
        shown.push(this.#ids);
        const docs = choose(this.#ids).map((id) => ({ id }));
        this.#callback(docs.length > 0 ? { action: 'picked', docs } : { action: 'cancel' });
      },
    });
    addView({ ids }: DocsView) {
      this.#ids = ids;
      return this;
    }
    setCallback(callback: Callback) {
      // The library answers after `build` has returned.
      this.#callback = (r) => queueMicrotask(() => callback(r));
      return this;
    }
  }
  return {
    DocsView,
    PickerBuilder,
    DocsViewMode: { LIST: 'list' },
    ViewId: { DOCS: 'all', FOLDERS: 'folders' },
    Action: { PICKED: 'picked', CANCEL: 'cancel' },
    Feature: { MULTISELECT_ENABLED: 'multi', SUPPORT_DRIVES: 'drives' },
  };
}

beforeEach(() => {
  shown = [];
  choose = (ids) => ids;
  vi.stubGlobal('window', {
    gapi: { load: (_: string, o: { callback(): void }) => o.callback() },
  });
  vi.stubGlobal('google', { picker: library() });
});
afterEach(() => void vi.unstubAllGlobals());

const picker = () => createPicker({ config: readConfig({}), token: async () => 'token' });
const ids = (n: number) => Array.from({ length: n }, (_, i) => `id${i}`);

it.each([
  [1, [1]],
  [100, [100]],
  [101, [100, 1]],
  [250, [100, 100, 50]],
])('asks for %i items in batches of at most 100', async (n, sizes) => {
  expect(await picker().pick({ kind: 'grant', fileIds: ids(n) })).toEqual(ids(n));
  expect(shown.map(({ length }) => length)).toEqual(sizes);
  expect(shown.flat()).toEqual(ids(n));
});

it('goes on after a batch from which some were left out', async () => {
  choose = (batch) => batch.slice(1);
  const picked = await picker().pick({ kind: 'grant', fileIds: ids(150) });
  expect(picked).toHaveLength(148);
});

it('stops at the first window that is closed, and keeps what was picked before', async () => {
  choose = (batch) => (shown.length === 2 ? [] : batch);
  expect(await picker().pick({ kind: 'grant', fileIds: ids(250) })).toEqual(ids(100));
  expect(shown).toHaveLength(2);
});
