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

it('the Android package says what the web app says', () => {
  const app = read('../../../public/manifest.webmanifest');
  const twa = read('../../../twa/twa-manifest.json');
  const url = (path: string) => `https://${String(twa['host'])}/app/${path}`;
  expect(twa).toMatchObject({
    packageId: 'dev.dortort.deedbox',
    name: app['name'],
    launcherName: app['short_name'],
    display: app['display'],
    startUrl: app['start_url'],
    themeColor: app['theme_color'],
    backgroundColor: app['background_color'],
    webManifestUrl: url('manifest.webmanifest'),
    fullScopeUrl: url(''),
  });
  const icons = (app['icons'] as { src: string }[]).map(({ src }) => url(src));
  expect(icons).toEqual(expect.arrayContaining([twa['iconUrl'], twa['maskableIconUrl']]));
  // Android refuses to install a package that names an ending where it expects a type.
  expect(twa['shareTarget']).toEqual({
    ...(app['share_target'] as object),
    action: url('share'),
    params: { files: [{ name: 'files', accept: ACCEPTED_TYPES.map(({ mime }) => mime) }] },
  });
});
