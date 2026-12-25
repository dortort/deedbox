import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { ORIGIN } from '../site/layout.ts';
import { screenshotName } from './capture.ts';
import { manifest, versionOf } from './manifest.ts';
import { APP_ORIGIN } from './origins.ts';

const pem = readFileSync(new URL('key.pub', import.meta.url), 'utf8');

it('talks to the address of the site and to no other', () => {
  expect(APP_ORIGIN).toBe(ORIGIN);
  expect(manifest(pem, 'v1.2.3')).toMatchObject({
    externally_connectable: { matches: [`${ORIGIN}/*`] },
  });
});

it('asks for nothing before it is needed', () => {
  const made = manifest(pem, 'v1.2.3');
  expect(made).toMatchObject({ permissions: ['activeTab', 'scripting'] });
  expect(made).not.toHaveProperty('host_permissions');
  expect(made).not.toHaveProperty('content_scripts');
});

it.each([
  ['v1.2.3', '1.2.3'],
  ['v1.2.3-4-gabcdef', '1.2.3'],
  ['abcdef0', '0.0.1'],
])('makes a version of %s that Chrome accepts', (described, version) => {
  expect(versionOf(described)).toEqual({ version, version_name: described });
});

it('names a screenshot after its page and time', () => {
  const at = new Date(2027, 2, 1, 9, 5);
  expect(screenshotName('Water bill', at)).toBe('Water bill 2027-03-01 09.05.png');
  expect(screenshotName('', at)).toBe('Screenshot 2027-03-01 09.05.png');
  expect(screenshotName('a/b: c', at)).toBe('a b  c 2027-03-01 09.05.png');
  expect(screenshotName(`${'x'.repeat(79)}😀`, at)).toBe(`${'x'.repeat(79)} 2027-03-01 09.05.png`);
});
