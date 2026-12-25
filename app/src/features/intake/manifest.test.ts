import { readFileSync } from 'node:fs';
import { ACCEPTED_TYPES } from '@deedbox/registry/validators.ts';
import { expect, it } from 'vitest';

const read = (path: string) =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as Record<string, unknown>;

it('the manifest offers Deedbox for every kind of file it takes', () => {
  const accept = ACCEPTED_TYPES.flatMap(({ mime, ext }) => [mime, ...ext.map((e) => `.${e}`)]);
  expect(read('../../../public/manifest.webmanifest')['share_target']).toEqual({
    action: '/app/share',
    method: 'POST',
    enctype: 'multipart/form-data',
    params: { files: [{ name: 'files', accept }] },
  });
});
