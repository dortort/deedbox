import type { FakeUser } from '@deedbox/fake-google';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { seedVault } from '../../test/seed.ts';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import { uuid } from '../core/ids.ts';
import { features } from '../features.ts';
import { invite, removeMember } from '../sharing/members.ts';
import { reconcileManifests } from '../sharing/manifests.ts';
import type { ScopeItem } from '../vault/formats.ts';
import type { OpenVault, VaultRef } from '../vault/open.ts';
import { connect } from '../vault/ops/connections.ts';
import {
  createFolder,
  renameFile,
  renameFolder,
  setFileType,
  trashFile,
  trashFolder,
  uploadTo,
} from '../vault/ops/files.ts';
import { archivePage, createPage, editPage, trashPage } from '../vault/ops/pages.ts';

const TAX = '2026';
const WILL = 'will';
const pageSpec = (type: string, title: string, id: string) => ({
  type,
  title,
  id,
  files: [{ name: `${id}.pdf` }],
});

let w: World;
let ann: FakeUser;
let bob: FakeUser;
let ref: VaultRef;
beforeEach(async () => {
  vi.stubGlobal('document', { baseURI: 'https://deedbox.test/app/' });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  w = world();
  ann = w.person('ann', { name: 'Ann Moss' });
  bob = w.person('bob', { name: 'Bob Reed' });
  ref = await seedVault(w.google, ann, {
    name: 'Moss household',
    pages: [
      pageSpec('taxes.year', '2026', TAX),
      pageSpec('taxes.year', '2025', '2025'),
      pageSpec('legal.will', 'Will', WILL),
    ],
    inbox: [{ name: 'scan.pdf' }],
  });
  return () => void vi.unstubAllGlobals();
});

type Who = 'owner' | 'full' | 'partial view' | 'partial edit' | 'removed';

/** The household on the device of that person, after a real invitation and the Picker. */
async function openAs(who: Who): Promise<OpenVault> {
  const owner = await w.open(ann, ref);
  await createFolder(owner, TAX, 'Receipts', { id: await newId(owner) });
  await createFolder(owner, WILL, 'Drafts', { id: await newId(owner) });
  await owner.docs.flush();
  if (who === 'owner') return owner;
  const access = who === 'partial edit' ? 'edit' : 'view';
  const isPartial = who.startsWith('partial');
  const scope: ScopeItem[] = isPartial ? [{ kind: 'category', id: 'taxes', access }] : [];
  await invite(owner, {
    email: bob.email,
    pageId: null,
    role: isPartial ? 'partial' : 'full',
    scope,
    expiresAt: null,
  });
  await w.pickAll(bob);
  const v = await w.open(bob, { ...ref, role: isPartial ? 'partial' : 'full' });
  await settled(v);
  // Their device has not heard of it yet, so nothing but Google is in the way.
  if (who === 'removed') await removeMember(owner, bob.permissionId);
  await settled(owner);
  return v;
}

const newId = async (v: OpenVault) => (await v.app.drive.ids(1))[0] ?? '';
async function settled(v: OpenVault): Promise<void> {
  await v.docs.flush().catch(() => {});
  await w.clock.advance(120_000);
}

const idOf = (name: string) =>
  [...w.google.files.values()].find((file) => file.name === name)?.id ?? name;
const inDrive = () =>
  JSON.stringify(
    [...w.google.files.values()]
      .filter(({ space, appProperties }) => {
        const kind = appProperties?.['vf.kind'] ?? '';
        return space === 'drive' && !['activity', 'manifest', 'access'].includes(kind);
      })
      .map(({ name, parents, trashed, content }) => [
        name,
        parents,
        trashed,
        content && new TextDecoder().decode(content),
      ]),
  );

interface Place {
  page: string;
  other: string;
  file: string;
  folder: string;
  type: string;
}
const REMINDER = {
  title: 'File it',
  due: '2027-04-15',
  repeat: 'NONE' as const,
  notify: [],
  notes: '',
  auto: null,
};
const operations: Record<string, (v: OpenVault, at: Place) => Promise<unknown>> = {
  'record: edit': (v, { page }) => editPage(v, page, (e) => e.notes('Ask the bank')),
  'record: create': (v, { type }) => createPage(v, { type, title: 'Another' }),
  'record: archive': (v, { page }) => archivePage(v, page, true),
  'record: delete': (v, { page }) => trashPage(v, page),
  'file: add': (v, { page }) =>
    uploadTo(v, { to: 'page', pageId: page }, new File(['x'], 'new.pdf'), { source: 'upload' }),
  'file: rename': (v, { file }) => renameFile(v, idOf(file), 'renamed.pdf'),
  'file: change type': (v, { file }) => setFileType(v, idOf(file), 'taxes.return'),
  'file: delete': (v, { file }) => trashFile(v, idOf(file)),
  'folder: create': (v, { page }) => createFolder(v, page, 'New folder'),
  'folder: rename': (v, { folder }) => renameFolder(v, idOf(folder), 'Renamed'),
  'folder: delete': (v, { folder }) => trashFolder(v, idOf(folder)),
  'connection: connect': (v, { page, other }) => connect(v, page, other),
  'reminder: add': (v, { page }) => editPage(v, page, (e) => e.reminder(uuid(), REMINDER)),
  'letter: write': (v, { page }) =>
    uploadTo(v, { to: 'page', pageId: page }, new File(['Dear Lola'], 'Letter.md'), {
      source: 'letter',
    }),
};
const TAXES: Place = {
  page: TAX,
  other: '2025',
  file: `${TAX}.pdf`,
  folder: 'Receipts',
  type: 'taxes.year',
};
const LEGAL: Place = {
  page: WILL,
  other: 'nowhere',
  file: `${WILL}.pdf`,
  folder: 'Drafts',
  type: 'legal.will',
};

const allowed: Record<Who, { taxes: boolean; legal: boolean }> = {
  owner: { taxes: true, legal: true },
  full: { taxes: true, legal: true },
  'partial edit': { taxes: true, legal: false },
  'partial view': { taxes: false, legal: false },
  removed: { taxes: false, legal: false },
};
const cases = (Object.keys(allowed) as Who[]).flatMap((who) =>
  Object.keys(operations).map((name) => [who, name] as const),
);

/** Whether it changed anything in Drive. */
async function changes(v: OpenVault, work: () => Promise<unknown>): Promise<boolean> {
  const before = inDrive();
  const done = work().catch(() => {});
  await w.clock.advance(120_000);
  await done;
  await settled(v);
  return inDrive() !== before;
}

it.each(cases)('%s: %s', async (who, name) => {
  const v = await openAs(who);
  const run = operations[name];
  if (!run) throw new Error(name);
  const from = w.google.requests.length;
  const legal = await changes(v, () => run(v, LEGAL));
  const isPartial = v.role === 'partial';
  // What this person cannot see is not even asked for.
  expect(isPartial ? w.google.requests.slice(from).filter(isWrite) : []).toEqual([]);
  expect({ taxes: await changes(v, () => run(v, TAXES)), legal }).toEqual(allowed[who]);
});

const isWrite = ({ method, url }: { method: string; url: string }) =>
  method !== 'GET' && url.includes('/drive/') && !url.includes('appDataFolder');

/** Items of `_system` that requests name, by their name in Drive. */
function systemItems(requests: { url: string }[]): string[] {
  const top = idOf('_system');
  const isIn = (id: string): boolean => {
    const file = w.google.files.get(id);
    return file !== undefined && (id === top || isIn(file.parents[0] ?? ''));
  };
  const named = requests.flatMap(({ url }) => decodeURIComponent(url).match(/[\w-]{20,}/g) ?? []);
  return [...new Set(named.filter(isIn))].map((id) => w.google.files.get(id)?.name ?? id);
}

describe.each<Who>(['partial edit', 'partial view'])('as %s', (who) => {
  it('nothing of _system is asked for but their own manifest', async () => {
    let start = w.google.requests.length;
    const owner = await w.open(ann, ref);
    await settled(owner);
    expect(systemItems(w.google.requests.slice(start)).length).toBeGreaterThan(1);

    const v = await openAs(who);
    start = w.google.requests.length;
    const jobs = features
      .flatMap((feature) => feature.jobs ?? [])
      .filter(({ needs }) => needs === 'any');
    expect(jobs.map(({ id }) => id)).toContain('owner-cleanup');
    const runs = [
      ...jobs.map((job) => () => job.run(v, new AbortController().signal)),
      ...Object.values(operations).map((run) => () => run(v, TAXES)),
    ];
    for (const run of runs) {
      const done = run().catch(() => {});
      await w.clock.advance(10_000);
      await done;
    }
    await v.feed.rebuild();
    await v.feed.poll();
    const own = `${bob.permissionId}.json`;
    expect(systemItems(w.google.requests.slice(start)).filter((name) => name !== own)).toEqual([]);
  });
});

it('an edit of a partial editor writes the record and their own manifest only', async () => {
  const v = await openAs('partial edit');
  const versions = () =>
    new Map(
      [...w.google.files.values()]
        .filter(({ space }) => space === 'drive')
        .map(({ name, content, id }) => [id, [name, content && new TextDecoder().decode(content)]]),
    );
  const before = versions();
  await editPage(v, TAX, (e) => e.field('preparer', 'Mia Brook'));
  await connect(v, TAX, '2025');
  await uploadTo(v, { to: 'page', pageId: TAX }, new File(['x'], 'w2.pdf'), { source: 'upload' });
  await reconcileManifests(v);
  await settled(v);
  const after = versions();
  const touched = [...after].filter(([id, now]) => before.get(id)?.[1] !== now[1]);
  expect(touched.map(([, [name]]) => name).toSorted()).toEqual(
    [`${bob.permissionId}.json`, 'page.json', 'page.json', 'w2.pdf'].toSorted(),
  );
});

describe('commands that make something', () => {
  const offered = () =>
    features
      .flatMap((feature) => feature.commands ?? [])
      .filter(({ when }) => when?.('') ?? true)
      .map(({ id }) => id);

  it.each<[Who, boolean, boolean]>([
    ['owner', true, true],
    ['partial edit', true, false],
    ['partial view', false, false],
  ])('%s: a record %s, contacts %s', async (who, record, contacts) => {
    const v = await openAs(who);
    v.app.vault.value = v;
    const stops = features
      .filter(({ id }) => ['records', 'people'].includes(id))
      .map((feature) => feature.start?.(v.app));
    expect(offered().includes('new-record')).toBe(record);
    expect(offered().includes('people.import')).toBe(contacts);
    for (const stop of stops) stop?.();
  });
});
