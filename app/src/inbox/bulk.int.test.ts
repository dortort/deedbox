import { pageType } from '@deedbox/registry';
import type { FakeUser } from '@deedbox/fake-google';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedVault } from '../../test/seed.ts';
import type { SeedRole, VaultSpec } from '../../test/seed.ts';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import { registryLabel } from '../i18n/messages.ts';
import type { Suggestion } from '../pipeline/types.ts';
import { householdFolder } from '../vault/bootstrap.ts';
import type { VaultFile } from '../vault/model.ts';
import type { OpenVault, VaultRef } from '../vault/open.ts';
import { findDuplicateOf, moveFile, trashFile, uploadTo } from '../vault/ops/files.ts';
import { writeTags } from '../vault/tags.ts';
import { accept } from './accept.ts';
import { backToInbox, forEach, MOST, restoreFile } from './bulk.ts';
import { editExtraction, extractionOf } from './extraction.ts';
import { clearDecision } from './plan.ts';
import { readInbox } from './read.ts';
import { NEW, startDraft } from './review.ts';
import { field, suggestion } from './testing.ts';

const SLOW = 60_000;

let w: World;
let ann: FakeUser;
let ref: VaultRef;
let v: OpenVault;

async function start(spec: Partial<VaultSpec>, as?: SeedRole): Promise<void> {
  w = world();
  ann = w.person('ann');
  ref = await seedVault(w.google, ann, { name: 'Rivers', ...spec }, as && { as });
  v = await w.open(ann, ref);
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

const waiting = () => [...v.model.files.value.values()].filter(({ status }) => status === 'inbox');
const CAR = { type: 'insurance.vehicle', title: 'Volvo V60', id: 'volvo' };

describe('many at once', () => {
  it('deletes a hundred, and brings them back', { timeout: SLOW }, async () => {
    const inbox = Array.from({ length: MOST }, (_, i) => ({ name: `scan-${i}.txt` }));
    await start({ inbox });
    const files = waiting();
    expect(files).toHaveLength(100);
    const steps: number[] = [];
    const ended = await forEach(files, ({ id }) => trashFile(v, id), {
      onProgress: (n) => steps.push(n),
    });
    expect(ended).toEqual({ done: files, failed: [] });
    expect(steps).toEqual(Array.from({ length: 100 }, (_, i) => i + 1));
    expect(waiting()).toEqual([]);
    expect(w.tree('Rivers/Inbox')).toEqual(['Rivers/Inbox']);

    await forEach(files, (file) => restoreFile(v, file));
    expect(waiting()).toHaveLength(100);
    expect(w.tree('Rivers/Inbox')).toHaveLength(101);
  });

  it('brings back what a member could only mark as deleted', async () => {
    await start({ inbox: [{ name: 'scan.txt' }] }, 'full');
    const [file] = waiting();
    expect(file?.can.canTrash).toBe(false);
    await trashFile(v, file?.id ?? '');
    expect(waiting()).toEqual([]);
    if (file) await restoreFile(v, file);
    expect(waiting().map(({ id }) => id)).toEqual([file?.id]);
  });

  it('goes on after one that fails, four at a time', async () => {
    let open = 0;
    let most = 0;
    const ended = await forEach([1, 2, 3, 4, 5, 6], async (n) => {
      most = Math.max(most, (open += 1));
      await Promise.resolve();
      open -= 1;
      if (n === 2) throw new Error('no');
    });
    expect(ended).toEqual({ done: [1, 3, 4, 5, 6], failed: [new Error('no')] });
    expect(most).toBe(4);
  });

  it('undoes a move, except for what is gone since', async () => {
    await start({ pages: [CAR], inbox: [{ name: 'a.txt' }, { name: 'b.txt' }] });
    const [a, b] = waiting().map(({ id }) => id);
    for (const { id } of waiting()) await moveFile(v, id, { to: 'page', pageId: 'volvo' });
    await v.app.drive.delete(b ?? '');
    const back = await forEach([a, b], (id) => backToInbox(v, id ?? ''));
    expect(back.failed).toEqual([]);
    expect(waiting().map(({ id }) => id)).toEqual([a]);
  });
});

describe('a document that is filed already', () => {
  const said = suggestion({
    docType: 'insurance.policy',
    pageType: 'insurance.vehicle',
    types: [{ id: 'insurance.policy', score: 1 }],
    pageId: 'volvo',
    pages: [{ id: 'volvo', score: 1 }],
  });
  const read = (fileId: string) =>
    editExtraction(v, fileId, (e) => {
      e.set(['suggestion'], said as never);
      e.set(['status'], 'ready');
    });
  const clear = (file: VaultFile | undefined) =>
    file && clearDecision(v, file, extractionOf(v, file.id), () => 'Volvo V60');

  it(
    'is caught by what Drive says about it when it is too large to compare here',
    { timeout: SLOW },
    async () => {
      await start({ pages: [CAR] });
      const bytes = new Uint8Array(60 * 1024 * 1024).fill(7);
      const scan = () => new File([bytes], 'policy.pdf', { type: 'application/pdf' });
      const filed = await uploadTo(v, { to: 'page', pageId: 'volvo' }, scan(), {
        source: 'upload',
      });
      const again = await uploadTo(v, { to: 'inbox' }, scan(), { source: 'upload' });
      await read(again);
      expect(findDuplicateOf(v, again)?.id).toBe(filed);
      expect(clear(waiting()[0])).toBeNull();
    },
  );

  it('is caught when it was copied within Drive, and only once it is filed', async () => {
    await start({ pages: [CAR], inbox: [{ name: 'policy.pdf' }] });
    const [first] = waiting();
    const copy = await v.app.drive.copy(first?.id ?? '', {
      name: 'Copy of policy.pdf',
      parents: [await householdFolder(v, 'inbox')],
      appProperties: writeTags({ kind: 'file', vault: v.id, status: 'inbox' }),
    });
    await v.feed.ingest([copy]);
    for (const { id } of waiting()) await read(id);
    const decision = clear(first);
    expect(decision).toMatchObject({ place: { pageId: 'volvo', slot: 'policy' } });
    if (decision) await accept(v, first?.id ?? '', decision);
    expect(findDuplicateOf(v, copy.id)?.id).toBe(first?.id);
    expect(clear(waiting()[0])).toBeNull();
  });
});

describe('an item that needs no decision', () => {
  const BASE = {
    docType: 'insurance.policy',
    pageType: 'insurance.vehicle',
    types: [{ id: 'insurance.policy', score: 1 }],
    fields: [field('renewalDate', '2028-03-11')],
    institution: 'Aviva',
  };
  const clearFor = async (over: Partial<Parameters<typeof suggestion>[0]>, title = 'Aviva') => {
    const [file] = waiting();
    if (!file) return null;
    await editExtraction(v, file.id, (e) => {
      e.set(['suggestion'], suggestion({ ...BASE, ...over }) as never);
      e.set(['status'], 'ready');
    });
    return clearDecision(v, file, extractionOf(v, file.id), () => title);
  };
  beforeEach(() =>
    start({
      pages: [{ ...CAR, fields: { renewalDate: '2027-03-11', insurer: 'Aviva' } }],
      inbox: [{ name: 'scan.pdf' }],
    }),
  );

  it('makes a record, or joins the one of the same name', async () => {
    expect(await clearFor({ title: 'Car policy' })).toMatchObject({
      place: { create: { type: 'insurance.vehicle', title: 'Aviva' }, slot: 'policy' },
      name: 'Car policy.pdf',
      fields: [{ key: 'renewalDate' }],
    });
    expect(await clearFor({ fields: [field('insurer', 'Aviva')] }, 'volvo v60')).toMatchObject({
      place: { to: 'page', pageId: 'volvo' },
      fields: [],
    });
  });

  it.each<[string, Partial<Parameters<typeof suggestion>[0]>]>([
    ['another value in the record', { pageId: 'volvo' }],
    ['two types', { types: [...BASE.types, { id: 'insurance.claim', score: 0.9 }] }],
    ['no type', { docType: null, types: [] }],
    ['a record that is only likely', { pages: [{ id: 'volvo', score: 0.4 }] }],
    ['no name for the new record', { institution: null }],
    ['a value to check', { fields: [field('renewalDate', '2028-03-11', { warning: 'x' })] }],
  ])('is not one with %s', async (_, over) => {
    expect(await clearFor(over)).toBeNull();
  });
});

describe('papers of one kind about different people or things', () => {
  // As the screens name a record without a subject.
  const title = (s: Suggestion) => registryLabel(pageType(s.pageType ?? '')?.label ?? '');

  it.each([
    ['birth certificates', 'BIRTH CERTIFICATE\nAnn Rivers\nborn at', 'St Mary', 'City Hospital'],
    ['wills', 'Last will and testament\nI,', 'Ann Rivers', 'Carl Rivers'],
    ['leases', 'Tenancy agreement\nfor the house at', '12 Oak Lane', '7 Harbour Street'],
  ])('are not filed into one record without a question: %s', async (_, words, one, two) => {
    const inbox = [one, two].map((who, i) => ({ name: `${i}.txt`, content: `${words} ${who}` }));
    await start({ inbox });
    await readInbox(v, new AbortController().signal, {
      readDocument: async (file) => ({
        pages: [{ n: 1, text: await file.text(), from: 'text' }],
        truncated: false,
      }),
    });
    for (const file of waiting()) {
      const extraction = extractionOf(v, file.id);
      expect(extraction?.doc.suggestion?.v?.pageType).toBeTruthy();
      expect(clearDecision(v, file, extraction, title)).toBeNull();
    }
  });

  it('are not offered the record that the first of them has made', async () => {
    await start({
      pages: [{ type: 'family.person', title: 'Family member', id: 'first' }],
      inbox: [{ name: 'two.txt' }],
    });
    const said = suggestion({
      docType: 'family.birth-certificate',
      pageType: 'family.person',
      types: [{ id: 'family.birth-certificate', score: 1 }],
    });
    const [file] = waiting();
    if (!file) throw new Error('no file');
    expect(startDraft(v, file, said, title).target).toBe(NEW);
  });
});
