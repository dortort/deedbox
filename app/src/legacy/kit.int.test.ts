import type { FakeUser } from '@deedbox/fake-google';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readPdf } from '../../test/pdf.ts';
import { seedVault } from '../../test/seed.ts';
import { sharedDrive } from '../../test/sharedDrive.ts';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import { hashOf, savedSummary, sourceOf } from '../summary/state.ts';
import { createVault } from '../vault/open.ts';
import type { OpenVault } from '../vault/open.ts';
import { createPage } from '../vault/ops/pages.ts';
import { readTags } from '../vault/tags.ts';
import { designeeOf, nameDesignee } from './designee.ts';
import { makeKit } from './kit.ts';

vi.mock('../pdf/fonts.ts', () => import('../../test/pdf.ts'));
vi.mock('../pdf/draw.ts', () => import('../../test/pdf.ts'));

// Each kit comes with a whole summary, which takes long on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

const cleo = { name: 'Cleo Rivers', email: 'cleo@example.com', pageId: null };
const flat = (text: string) => text.replaceAll(/\s+/g, ' ');

let w: World;
let ann: FakeUser;
beforeEach(() => {
  vi.stubGlobal('document', { baseURI: 'https://deedbox.test/app/' });
  w = world();
  ann = w.person('ann', { name: 'Ann Rivers' });
});
afterEach(() => void vi.unstubAllGlobals());

const open = async (): Promise<OpenVault> =>
  w.open(ann, await seedVault(w.google, ann, { name: 'Rivers' }));
const summaryText = async () => {
  const bytes = w.file('Rivers/Family summary.pdf')?.content ?? new Uint8Array();
  const { pages } = await readPdf(new Blob([bytes] as BlobPart[]));
  return flat(pages.map(({ text }) => text).join('\n'));
};

it('saves a new summary to the household and makes two pages', async () => {
  const v = await open();
  await nameDesignee(v, cleo);
  const log = vi.spyOn(v, 'log');
  const fractions: number[] = [];
  const kit = await makeKit(v, { sensitive: true, onProgress: (n) => fractions.push(n) });
  const { pages, title } = await readPdf(kit);
  expect(title).toBe('Legacy kit');
  expect(pages).toHaveLength(2);
  expect(flat(pages[0]?.text ?? '')).toContain('For Ann Rivers: what to set up');
  expect(flat(pages[1]?.text ?? '')).toContain('For Cleo Rivers: how to get the documents');
  expect(pages[1]?.links).toContain('https://deedbox.test/#/');
  expect(fractions.at(-1)).toBe(1);
  expect(log.mock.calls.map(([{ type }]) => type)).toEqual(['summary.save', 'member.legacy']);
  const { kitPrintedAt } = designeeOf(v)?.agreement ?? {};
  expect(kitPrintedAt).toBe(new Date(w.clock.now()).toISOString());

  const id = savedSummary(v)?.id;
  // To note that the kit was made is no reason for another summary.
  expect(readTags(savedSummary(v)?.item.appProperties)?.hash).toBe(await hashOf(sourceOf(v)));
  await createPage(v, {
    type: 'insurance.home',
    title: 'Home insurance',
    fields: { policyNumber: 'HM-7731902' },
  });
  await makeKit(v, { sensitive: false });
  expect(savedSummary(v)?.id).toBe(id);
  const text = await summaryText();
  expect(text).toContain('Home insurance');
  expect(text).not.toContain('HM-7731902');
});

it('notes nothing when the summary cannot be saved, or when it is stopped', async () => {
  const v = await open();
  await expect(makeKit(v, { sensitive: true })).rejects.toThrow('nobody');
  expect(savedSummary(v)).toBeNull();
  await nameDesignee(v, cleo);
  const stopping = new AbortController();
  const making = makeKit(
    v,
    { sensitive: true, onProgress: () => stopping.abort() },
    stopping.signal,
  );
  await expect(making).rejects.toThrow(/abort/i);
  w.google.fail((r) => r.url.includes('/upload/'), 'network', 9);
  await expect(makeKit(v, { sensitive: true })).rejects.toMatchObject({ kind: 'offline' });
  expect(designeeOf(v)?.agreement.kitPrintedAt).toBeNull();
});

it('gives other advice for a household in a shared drive', async () => {
  const boss = w.person('boss', { canCreateDrives: true });
  const drive = await sharedDrive(w.google, boss);
  const app = await w.app(boss);
  const v = await w.open(
    boss,
    await createVault(app, { name: 'Rivers', parentId: drive.folderId }),
  );
  await nameDesignee(v, cleo);
  const { pages } = await readPdf(await makeKit(v, { sensitive: true }));
  expect(flat(pages[0]?.text ?? '')).toContain('“Rivers” is in a shared drive');
  expect(flat(pages[1]?.text ?? '')).toContain('Under Shared drives');
});
