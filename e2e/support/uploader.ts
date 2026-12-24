import { createHttp } from '@deedbox/app/src/google/http.ts';
import { uploadFile, xhrPut } from '@deedbox/app/src/google/upload.ts';
import { browserClock } from '@deedbox/app/src/shell/clock.ts';

/** The uploader of the app as `createApp` puts it together, for a page that has a file and a token. */
export async function upload(file: File, token: string) {
  const session = new AbortController();
  const auth = {
    token: async () => token,
    invalidate: () => {},
    session: () => session.signal,
  };
  const fetch = globalThis.fetch.bind(globalThis);
  const http = createHttp({ fetch, clock: browserClock, ...auth });
  const sent: number[] = [];
  const deps = { http, auth, clock: browserClock, put: xhrPut };
  const onProgress = (bytes: number) => void sent.push(bytes);
  const { id } = await uploadFile(deps, { name: file.name, parents: ['root'] }, file, {
    onProgress,
  });
  return { id, sent };
}
