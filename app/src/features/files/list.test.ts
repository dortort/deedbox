import { describe, expect, it } from 'vitest';
import { filesVault } from '../../vault/ops/files.testing.ts';
import { chosenFilters, resetFilters, filters, clearFilters } from './filters.ts';
import { applyFilters, filterOptions, listFiles, personName } from './list.ts';

const HOME = { to: 'page', pageId: 'home' } as const;

const { v } = filesVault({
  pages: [
    { id: 'home', type: 'insurance.home', title: 'Home insurance' },
    { id: 'kent', type: 'contacts.company', title: 'Kent Energy' },
    { id: 'sam', type: 'family.person', title: 'Sam Rivers' },
  ],
  files: [
    {
      id: 'policy',
      name: 'Policy 10.pdf',
      dest: HOME,
      entry: {
        docType: 'insurance.policy',
        summary: 'Cover for the café building',
        keywords: ['Thatched roof'],
        extracted: {
          insurer: 'Harbour Mutual',
          renewalDate: '2028-03-11',
          policyNumber: 'HM-7731902',
        },
        addedAt: '2027-03-02T10:00:00.000Z',
      },
      item: { size: '900' },
    },
    {
      id: 'bill',
      name: 'policy 9.pdf',
      dest: HOME,
      entry: { docType: 'insurance.bill', addedBy: 'bob', addedAt: '2027-03-03T10:00:00.000Z' },
      item: { size: '5000' },
    },
    {
      id: 'passport',
      name: 'Passport.jpg',
      dest: { to: 'page', pageId: 'sam' },
      entry: {
        docType: 'family.passport',
        addedBy: 'gone',
        addedAt: '2027-03-01T10:00:00.000Z',
      },
      item: { size: '70' },
    },
    {
      id: 'power',
      name: 'May.pdf',
      dest: { to: 'page', pageId: 'kent' },
      entry: {
        docType: 'contacts.bill',
        extracted: { serviceType: 'Mobile phone', accountNumber: '99 1234' },
        addedAt: '2027-02-02T10:00:00.000Z',
      },
      item: { size: '80' },
    },
    { id: 'scan', name: 'Scan.pdf', item: { createdTime: '2027-02-01T10:00:00.000Z', size: '10' } },
  ],
});
const all = listFiles(v);
const none = filters.value;
const ids = (patch: object) => applyFilters(all, { ...none, ...patch }).map(({ id }) => id);

describe('the order', () => {
  it.each([
    ['newest', ['bill', 'policy', 'passport', 'power', 'scan']],
    ['oldest', ['scan', 'power', 'passport', 'policy', 'bill']],
    ['name', ['power', 'passport', 'bill', 'policy', 'scan']],
    ['largest', ['bill', 'policy', 'power', 'passport', 'scan']],
  ])('%s', (sort, order) => {
    expect(ids({ sort })).toEqual(order);
  });
});

describe('the filters', () => {
  it.each([
    ['a category', { category: 'insurance' }, ['bill', 'policy']],
    ['a type', { type: 'family.passport' }, ['passport']],
    ['a person', { uploader: 'bob' }, ['bill']],
    ['the Inbox', { status: 'inbox' }, ['scan']],
    ['what is filed', { status: 'filed' }, ['bill', 'policy', 'passport', 'power']],
    ['a word of the name, in any case', { text: 'POLICY' }, ['bill', 'policy']],
    ['a word of the summary, without its accent', { text: 'cafe' }, ['policy']],
    ['a keyword', { text: 'thatched' }, ['policy']],
    ['a value that was read from it', { text: 'harbour' }, ['policy']],
    ['a date that was read from it', { text: 'march 2028' }, ['policy']],
    ['a bill by what it is for', { text: 'mobile phone' }, ['power']],
    ['no bill by its account number', { text: '99 1234' }, []],
    ['nothing by a value that is hidden', { text: '7731902' }, []],
    ['words of both, in any order', { text: ' building  policy' }, ['policy']],
    ['words that no file has together', { text: 'cafe passport' }, []],
    ['two filters at once', { category: 'insurance', uploader: 'ann' }, ['policy']],
  ])('find %s', (_, patch, found) => {
    expect(ids(patch)).toEqual(found);
  });

  it('offer only what there is', () => {
    const options = filterOptions(v, all, none);
    expect(options.category.map(({ label }) => label)).toEqual(['Family', 'Insurance', 'Contacts']);
    expect(options.type).toHaveLength(4);
    // Nobody knows the name of the member who left.
    expect(options.uploader).toEqual([
      { value: 'bob', label: 'Bob Reed' },
      { value: 'ann', label: 'You' },
    ]);
  });

  it('keep an option that is chosen when its last file has gone', () => {
    const f = { ...none, uploader: 'bob' };
    expect(filterOptions(v, [], f).uploader).toEqual([{ value: 'bob', label: 'Bob Reed' }]);
  });

  it('can be cleared without losing the order', () => {
    filters.value = { ...none, text: 'x', type: 'family.passport', status: 'inbox', sort: 'name' };
    expect(chosenFilters(filters.value)).toBe(2);
    clearFilters();
    expect(filters.value).toEqual({ ...none, sort: 'name' });
    resetFilters();
    expect(filters.value).toEqual(none);
  });
});

it('names an owner who is not in the household from the file itself', () => {
  const owners = [{ permissionId: 'eve', displayName: 'Eve Hill' }];
  const eve = filesVault({ files: [{ id: 'f', item: { owners } }] }).v;
  const file = eve.model.files.value.get('f');
  expect(personName(eve, 'eve', file)).toBe('Eve Hill');
  expect(listFiles(eve)).toMatchObject([{ uploader: 'eve', type: '', category: '' }]);
});
