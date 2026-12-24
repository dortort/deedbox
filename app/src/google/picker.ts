import type { Config } from '../config.ts';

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

export function createPicker(d: PickerDeps): Picker {
  throw new Error('not implemented');
}
