import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PdfBlock } from '../../pdf/doc.ts';
import { filesVault } from '../../vault/ops/files.testing.ts';
import type { OpenVault } from '../../vault/open.ts';
import { summaryDoc } from './document.ts';
import { createTexts } from './texts.ts';

const at = { t: '2027-01-01T00:00:00.000Z', by: 'ann' };
const register = <T>(v: T) => ({ v, ...at });

beforeEach(() => void vi.stubGlobal('document', { baseURI: 'https://deedbox.test/app/' }));
afterEach(() => void vi.unstubAllGlobals());

interface Doc {
  fields?: object;
  notes?: string;
  archived?: boolean;
}

function household(
  docs: Record<string, Doc>,
  pages: { id: string; type: string; title: string }[],
) {
  const { v } = filesVault({ pages, files: [{ id: 'scan' }] });
  for (const { id, doc } of v.model.pages.value.values()) {
    const { archived = false, fields = {}, notes = null } = docs[id] ?? {};
    const rest = { accounts: {}, connections: {}, reminders: {}, reminderState: {} };
    Object.assign(doc, { ...rest, fields, notes: register(notes), archived: register(archived) });
  }
  return v;
}

async function blocksOf(v: OpenVault): Promise<PdfBlock[]> {
  const contents = { sensitive: true, keepLocked: false };
  return summaryDoc(v, await createTexts(v, contents), contents).blocks;
}

const headings = (blocks: PdfBlock[]) =>
  blocks.flatMap((block) => (block.kind === 'heading' ? [[block.level, block.text]] : []));
const paragraphs = (blocks: PdfBlock[]) =>
  blocks.flatMap((block) =>
    block.kind === 'paragraph' ? [block.runs.map(({ text }) => text).join('')] : [],
  );

const car = { id: 'car', type: 'insurance.vehicle', title: 'Car' };
const old = { id: 'old', type: 'insurance.home', title: 'Old house' };

describe('sections', () => {
  it('follow the categories, and a category is there once something is in it', async () => {
    const blocks = await blocksOf(household({ old: { archived: true } }, [car, old]));
    expect(headings(blocks)).toEqual([
      [1, 'Family summary'],
      [2, 'Stone household'],
      [1, 'Contents'],
      [1, 'Who has access'],
      [1, 'Insurance'],
      [2, 'Checklist: Insurance'],
      [2, 'Car'],
      [1, 'Inbox'],
      [1, 'Archived records'],
      [2, 'Old house'],
    ]);
    expect(paragraphs(blocks)).toContain(
      'Nothing is kept yet under Family, Finance, Property, Legal, Taxes, Employment, Business, Passwords, Contacts, or Family Resources.',
    );
  });

  it('hold records of a kind that only a newer version knows', async () => {
    const blocks = await blocksOf(
      household({}, [{ id: 'new', type: 'garden.tree', title: 'The oak' }]),
    );
    expect(headings(blocks)).toContainEqual([1, 'Other records']);
    expect(headings(blocks)).toContainEqual([2, 'The oak']);
  });
});

describe('a record', () => {
  it('has no empty tables', async () => {
    const blocks = await blocksOf(household({}, [car]));
    const from = blocks.findIndex((block) => block.kind === 'heading' && block.text === 'Car');
    expect(blocks.slice(from, from + 3).map(({ kind }) => kind)).toEqual([
      'heading',
      'paragraph',
      'qr',
    ]);
  });

  it('keeps long values whole', async () => {
    const long = 'Harbour '.repeat(800).trim();
    const notes = Array.from({ length: 300 }, (_, i) => `Line ${i}`).join('\n');
    const fields = { insurer: register(long) };
    const blocks = await blocksOf(household({ car: { fields, notes } }, [car]));
    expect(blocks).toContainEqual({
      kind: 'table',
      header: [],
      rows: [[[{ text: 'Insurer', bold: true }], [{ text: long }]]],
    });
    expect(paragraphs(blocks)).toContain(`Notes\n${notes}`);
  });
});
