import { signal } from '@preact/signals';
import { categoryOf, pageType } from '@deedbox/registry';
import { describe, expect, it } from 'vitest';
import type { FileEntry, PageDoc, Register } from '../vault/formats.ts';
import type { Model, Page, VaultFile } from '../vault/model.ts';
import { searchIndex } from './index.ts';
import type { SearchResult } from './index.ts';

type Extra<T> = Partial<Register<T>>;

function register<T>(v: T | null, extra: Extra<T> = {}): Register<T> {
  return { v, t: '2027-01-01T00:00:00.000Z', by: 'ann', ...extra };
}

function registers<T>(values: Record<string, T>): Record<string, Register<T>> {
  return Object.fromEntries(Object.entries(values).map(([key, v]) => [key, register(v)]));
}

interface PageSketch {
  id?: string;
  type?: string;
  title?: string;
  notes?: string;
  archived?: boolean;
  fields?: PageDoc['fields'];
  accounts?: PageDoc['accounts'];
  accountNumbers?: PageDoc['accountNumbers'];
}

function pageOf({ id = 'p1', type = 'family.person', title = '', ...o }: PageSketch): Page {
  const doc = {
    title: register(title),
    notes: register(o.notes ?? null),
    archived: register(o.archived ?? null),
    fields: o.fields ?? {},
    accounts: o.accounts ?? {},
    accountNumbers: o.accountNumbers ?? {},
  };
  const category = categoryOf(type)?.id ?? '';
  return { id, title, category, type: pageType(type) ?? null, doc } as unknown as Page;
}

function fileOf(
  id: string,
  name: string,
  entry: Partial<FileEntry> | null = null,
  pageId: string | null = null,
): VaultFile {
  return { id, item: { id, name }, entry, pageId, status: 'filed' } as unknown as VaultFile;
}

function householdOf(pages: PageSketch[], files: VaultFile[] = []) {
  const model = {
    pages: signal(new Map<string, Page>()),
    files: signal(new Map<string, VaultFile>()),
  };
  const hold = (nextPages: PageSketch[], nextFiles: VaultFile[] = []) => {
    model.pages.value = new Map(nextPages.map(pageOf).map((page) => [page.id, page]));
    model.files.value = new Map(nextFiles.map((file) => [file.id, file]));
  };
  hold(pages, files);
  const index = searchIndex({ model: model as unknown as Model });
  const idOf = (found: SearchResult) => (found.kind === 'page' ? found.page.id : found.file.id);
  return { index, hold, find: (query: string) => index.search(query).map(idOf) };
}

describe('what is found', () => {
  const PERSON: PageSketch = {
    title: 'José Núñez',
    notes: 'Spare key under the flowerpot',
    fields: registers<unknown>({
      phone: '+44 20 7946 0000',
      email: 'jose@example.com',
      nationality: 'ES',
      birthDate: '1980-03-31',
      allergies: ['Peanuts', 'Penicillin'],
      address: {
        lines: ['12 Mill Lane'],
        city: 'Leeds',
        region: '',
        postcode: 'LS1 4AP',
        country: 'GB',
      },
    }) as PageDoc['fields'],
    accounts: {
      a1: register({
        name: 'Water',
        serviceType: 'Utility',
        folderId: null,
        notes: 'Paid quarterly',
      }),
    },
  };

  it.each([
    ['the title without its accents', 'jose nunez'],
    ['the start of a word', 'nun'],
    ['a slip of the finger', 'pencillin'],
    ['the type', 'family member'],
    ['a phone number with spaces', '7946 0000'],
    ['a phone number without them', '+442079460000'],
    ['an email address', 'jose@example.com'],
    ['a country by its name', 'spain'],
    ['a date by its month', 'march 1980'],
    ['an address', 'mill lane ls1'],
    ['the notes', 'flowerpot'],
    ['a service account', 'water quarterly'],
  ])('a record by %s', (_, query) => {
    expect(householdOf([PERSON]).find(query)).toEqual(['p1']);
  });

  it('a file by its name, type, summary, keywords, record and what was read from it', () => {
    const entry = {
      docType: 'insurance.policy',
      summary: 'Covers storm damage',
      keywords: ['roof'],
      extracted: { insurer: 'Harbour Mutual', renewalDate: '2028-03-11' },
    };
    const { find } = householdOf(
      [{ title: 'Mill Lane cover', type: 'insurance.home' }],
      [fileOf('f1', 'scan_0042.pdf', entry, 'p1')],
    );
    const queries = ['0042', 'policy', 'storm', 'roof', 'lane pdf', 'harbour', 'march 2028'];
    expect(queries.filter((query) => !find(query).includes('f1'))).toEqual([]);
  });

  it('a choice by its label', () => {
    const fields = registers<unknown>({ premiumFrequency: 'half-yearly' }) as PageDoc['fields'];
    const { find } = householdOf([{ type: 'insurance.home', fields }]);
    expect(find('every six months')).toEqual(['p1']);
  });

  it('only what has every word', () => {
    const { find } = householdOf([
      { id: 'home', title: 'Home insurance' },
      { id: 'car', title: 'Car insurance' },
    ]);
    expect(find('home insurance')).toEqual(['home']);
    expect(find('boat')).toEqual([]);
    expect(find('  ')).toEqual([]);
  });

  it('no other year when a year is typed', () => {
    const { find } = householdOf([{ title: 'Tax return 2026' }]);
    expect(find('2026')).toEqual(['p1']);
    expect(find('2027')).toEqual([]);
  });

  it('a title before a keyword, and what is in use before what is archived', () => {
    const { find } = householdOf(
      [
        { id: 'old', title: 'Passport', archived: true },
        { id: 'notes', title: 'Travel', notes: 'passport' },
      ],
      [
        fileOf('keyword', 'scan.pdf', { keywords: ['passport'] }),
        fileOf('title', 'A long name for the scan of one passport.pdf'),
      ],
    );
    const found = find('passport');
    expect(found).toHaveLength(4);
    expect(found.indexOf('title')).toBeLessThan(found.indexOf('keyword'));
    expect(found.indexOf('keyword')).toBeLessThan(found.indexOf('notes'));
    expect(found.indexOf('notes')).toBeLessThan(found.indexOf('old'));
  });
});

describe('what never gets into the index', () => {
  const sealed = { k: 'k1', n: 'nonceword', c: 'cipherword' };
  const SECRETS: PageSketch = {
    title: 'Sam',
    fields: {
      passportNumber: register<string>('sensitivebyregistry'),
      doctor: register<string>('sensitivebyregister', { sensitive: true }),
      company: register<string>(null, { e: sealed }),
      jobTitle: register<string>('deletedvalue', { del: true }),
      unknownField: register<string>('undeclaredvalue'),
    },
    accounts: { a1: register({ name: 'Bank', serviceType: '', folderId: null, notes: '' }) },
    accountNumbers: { a1: register('accountnumbervalue', { sensitive: true }) },
  };

  it('holds nothing sensitive, sealed, deleted or undeclared, and no account number', () => {
    // What was read from a file before the record began to hide it, or as another program wrote it.
    const extracted = {
      passportNumber: 'sensitivebyregistry',
      doctor: 'sensitivebyregister',
      company: 'cipherword',
      unknownField: 'undeclaredvalue',
    };
    const files = [
      fileOf('filed', 'One.pdf', { extracted }, 'p1'),
      fileOf('waiting', 'Two.pdf', { extracted }),
    ];
    const { index, find } = householdOf([SECRETS], files);
    expect(find('sam')).toEqual(['p1', 'filed']);
    const stored = JSON.stringify(index);
    expect(stored).toContain('bank');
    expect(stored).not.toMatch(
      /sensitiveby|nonceword|cipherword|deletedvalue|undeclaredvalue|accountnumbervalue/,
    );
  });

  it('forgets the words of what was changed or removed at once', () => {
    const { index, find, hold } = householdOf(
      [
        { id: 'a', title: 'Alpha' },
        { id: 'b', title: 'Beta' },
      ],
      [fileOf('f', 'Gamma.pdf')],
    );
    expect(find('alpha')).toEqual(['a']);
    hold([{ id: 'a', title: 'Delta' }]);
    expect(find('delta')).toEqual(['a']);
    expect(find('beta')).toEqual([]);
    expect(JSON.stringify(index)).not.toMatch(/alpha|beta|gamma/);
  });
});
