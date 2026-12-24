import type { Clock } from '../app.ts';
import type { Auth } from './auth.ts';
import type { DriveItem, NewItem } from './drive.ts';
import type { Fetch, Http } from './http.ts';

export interface PutRequest {
  method: 'POST' | 'PATCH' | 'PUT';
  url: string;
  headers: Record<string, string>;
  body: Blob;
  onProgress?(sent: number): void;
  signal?: AbortSignal;
}

export interface PutResponse {
  status: number;
  header(name: string): string | null;
  text: string;
}

/** Resolves for every HTTP status and rejects only when no response arrives. */
export type Put = (r: PutRequest) => Promise<PutResponse>;

export interface UploadDeps {
  http: Http;
  auth: Pick<Auth, 'token' | 'invalidate'>;
  clock: Clock;
  put: Put;
}

export interface UploadOptions {
  onProgress?(sent: number): void;
  signal?: AbortSignal;
}

export function uploadFile(
  d: UploadDeps,
  m: NewItem,
  file: File,
  o: UploadOptions,
): Promise<DriveItem> {
  throw new Error('not implemented');
}

export function replaceFile(
  d: UploadDeps,
  id: string,
  file: File,
  o: UploadOptions,
): Promise<DriveItem> {
  throw new Error('not implemented');
}

export const xhrPut: Put = () => {
  throw new Error('not implemented');
};

export function fetchPut(send: Fetch): Put {
  throw new Error('not implemented');
}
