import { FakeGoogle } from '@deedbox/fake-google';
import { expect, it } from 'vitest';
import type { AccessDoc, ActivityEvent } from '../src/vault/formats.ts';
import { findVaults } from '../src/vault/open.ts';
import { editPage } from '../src/vault/ops/pages.ts';
import { seedVault } from './seed.ts';
import type { SeedRole, VaultSpec } from './seed.ts';
import { world } from './world.ts';

const RIVERS: VaultSpec = {
  name: 'Rivers household',
  pages: [
    {
      type: 'family.person',
      title: 'Sam Rivers',
      id: 'page-sam',
      fields: { phone: '123' },
      notes: 'Likes tea.',
    },
    {
      type: 'insurance.home',
      title: 'Home insurance',
      files: [
        { name: 'Policy.pdf', docType: 'insurance.policy' },
        { name: 'notes.txt', content: 'hello' },
      ],
    },
  ],
  inbox: [{ name: 'Scan 1.pdf' }, { name: 'Scan 1.pdf' }],
};

it('seeds a household of one own', async () => {
  const w = world();
  const sam = w.person('sam');
  const ref = await seedVault(w.google, sam, RIVERS);
  expect(await findVaults(await w.app(sam))).toEqual([ref]);
  const { model, role } = await w.open(sam, ref);
  expect(role).toBe('owner');
  const page = model.pages.value.get('page-sam');
  expect(page?.doc.notes.v).toBe('Likes tea.');
  expect(page?.doc.fields['phone']?.v).toBe('123');
  const files = [...model.files.value.values()].map(({ item, status, entry }) => [
    item.name,
    item.mimeType,
    status,
    entry?.docType,
  ]);
  expect(files).toHaveLength(4);
  expect(files).toEqual(
    expect.arrayContaining([
      ['Policy.pdf', 'application/pdf', 'filed', 'insurance.policy'],
      ['notes.txt', 'text/plain', 'filed', null],
      ['Scan 1.pdf', 'application/pdf', 'inbox', undefined],
    ]),
  );
  const hashes = [...model.files.value.values()].map(({ item }) => item.sha256Checksum);
  expect(new Set(hashes).size).toBe(4);
  const log = w.file(`Rivers household/_system/activity/${sam.permissionId}.jsonl`);
  const lines = new TextDecoder().decode(log?.content).trim().split('\n');
  const types = lines.map((line) => (JSON.parse(line) as ActivityEvent).type);
  expect(types.filter((type) => type === 'file.upload')).toHaveLength(4);
});

it.each<[SeedRole, object]>([
  ['full', { role: 'full', files: 3, canEdit: true }],
  ['partial-view', { role: 'partial', files: 2, canEdit: false }],
  ['partial-edit', { role: 'partial', files: 2, canEdit: true }],
])('seeds a household in which the person is a member: %s', async (as, expected) => {
  const w = world();
  const sam = w.person('sam');
  const ref = await seedVault(w.google, sam, { ...RIVERS, inbox: [{ name: 'Scan.pdf' }] }, { as });
  expect(await findVaults(await w.app(sam))).toEqual([ref]);
  const v = await w.open(sam, ref);
  const page = v.model.pages.value.get('page-sam');
  expect(v.model.pages.value.size).toBe(2);
  const { size } = v.model.files.value;
  expect({ role: v.role, files: size, canEdit: page?.can.canEdit }).toEqual(expected);
  const edited = await editPage(v, 'page-sam', (e) => e.notes('Tea.')).then(
    () => true,
    () => false,
  );
  expect(edited).toBe(page?.can.canEdit);
  const owner = await w.open(w.person('owner'), ref);
  expect(owner.role).toBe('owner');
  const { members = {} } = owner.model.system<AccessDoc>('access').value ?? {};
  expect(members[sam.permissionId]?.v).toMatchObject({ email: sam.email, role: ref.role });
});

it('starts on the day that a test has given the fake', async () => {
  const google = new FakeGoogle({ now: () => Date.UTC(2031, 4, 6) });
  const { id } = await seedVault(google, google.user('sam@example.com'), { name: 'Home' });
  const doc = [...google.files.values()].find(({ name }) => name === 'vault.json');
  const text = new TextDecoder().decode(doc?.content);
  expect(JSON.parse(text)).toMatchObject({ id, createdAt: expect.stringContaining('2031-05-06') });
});
