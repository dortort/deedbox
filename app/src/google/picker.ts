import type { Config } from '../config.ts';
import { GoogleError } from './http.ts';
import { loadScript } from './script.ts';

export type PickRequest =
  | { kind: 'grant'; fileIds: string[] }
  | { kind: 'browse'; parent?: string; mimeTypes?: string[] }
  | { kind: 'folder'; sharedDrives: boolean };

export interface Picker {
  pick(r: PickRequest): Promise<string[]>;
}

export interface PickerDeps {
  config: Config;
  token(): Promise<string>;
}

/** The IDs travel in a URL, and Google refuses one with 500 of them. */
const BATCH = 100;

declare global {
  interface Window {
    gapi?: { load(name: string, o: { callback(): void; onerror(): void }): void };
  }
}

async function loadPicker(): Promise<void> {
  await loadScript('https://apis.google.com/js/api.js');
  await new Promise<void>((resolve, reject) => {
    window.gapi?.load('picker', {
      callback: resolve,
      onerror: () => reject(new GoogleError('offline', 0, 'script')),
    });
  });
}

function viewFor(r: PickRequest): google.picker.DocsView {
  const { DocsView, DocsViewMode, ViewId } = google.picker;
  const view = new DocsView(r.kind === 'folder' ? ViewId.FOLDERS : ViewId.DOCS)
    .setIncludeFolders(true)
    .setMode(DocsViewMode.LIST);
  switch (r.kind) {
    case 'grant':
      return view.setSelectFolderEnabled(true).setFileIds(r.fileIds.join(','));
    case 'browse':
      if (r.parent) view.setParent(r.parent);
      if (r.mimeTypes) view.setMimeTypes(r.mimeTypes.join(','));
      return view;
    case 'folder':
      return view.setSelectFolderEnabled(true).setEnableDrives(r.sharedDrives);
  }
}

export function createPicker(d: PickerDeps): Picker {
  async function show(r: PickRequest): Promise<string[]> {
    const [token] = await Promise.all([d.token(), loadPicker()]);
    const { Action, Feature, PickerBuilder } = google.picker;
    return new Promise((resolve) => {
      const builder = new PickerBuilder()
        .addView(viewFor(r))
        .setAppId(d.config.appId)
        .setDeveloperKey(d.config.apiKey)
        .setOAuthToken(token)
        .setCallback(({ action, docs }) => {
          const picked = action === (Action.PICKED as string);
          if (!picked && action !== (Action.CANCEL as string)) return;
          picker.dispose();
          resolve(picked ? (docs ?? []).map(({ id }) => id) : []);
        });
      if (r.kind !== 'folder') builder.enableFeature(Feature.MULTISELECT_ENABLED);
      if (r.kind === 'folder' && r.sharedDrives) builder.enableFeature(Feature.SUPPORT_DRIVES);
      if (r.kind === 'grant') builder.setMaxItems(r.fileIds.length);
      const picker = builder.build();
      picker.setVisible(true);
    });
  }

  return {
    async pick(r) {
      if (r.kind !== 'grant') return show(r);
      const picked: string[] = [];
      for (let i = 0; i < r.fileIds.length; i += BATCH) {
        const batch = await show({ kind: 'grant', fileIds: r.fileIds.slice(i, i + BATCH) });
        if (batch.length === 0) break;
        picked.push(...batch);
      }
      return picked;
    },
  };
}
