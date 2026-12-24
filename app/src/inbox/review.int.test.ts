import { beforeEach, describe, expect, it } from 'vitest';
import { seedVault } from '../../test/seed.ts';
import { world } from '../../test/world.ts';
import type { Suggestion } from '../pipeline/types.ts';
import { live } from '../sync/registers.ts';
import type { OpenVault } from '../vault/open.ts';
import { accept } from './accept.ts';
import { editExtraction } from './extraction.ts';
import { decisionOf, NEW, shownFor, startDraft, typesFor, undecided, withType } from './review.ts';
import type { Draft } from './review.ts';
import { field, suggestion } from './testing.ts';

let v: OpenVault;
const fileNamed = (name: string) => {
  const file = [...v.model.files.value.values()].find(({ item }) => item.name === name);
  if (!file) throw new Error(`no file ${name}`);
  return file;
};
const titled = ({ pageType }: Suggestion) => (pageType === 'insurance.vehicle' ? 'Car' : 'Other');

const RENEWAL = suggestion({
  docType: 'insurance.policy',
  pageType: 'insurance.vehicle',
  types: [{ id: 'insurance.policy', score: 1 }],
  pageId: 'volvo',
  pages: [{ id: 'volvo', score: 1 }],
  title: 'Car policy 2027',
  summary: 'A year of cover.',
  keywords: ['car'],
  fields: [
    field('renewalDate', '2028-03-11'),
    field('insurer', 'Harbour Mutual'),
    field('vehicle', 'Volvo V60'),
    field('passportNumber', '1'),
  ],
  reminders: [
    { ruleId: 'renewal', title: 'Policy renewal', due: '2028-03-11' },
    { ruleId: null, title: 'Ask for a quote', due: '2028-02-01' },
  ],
  connections: ['sam'],
  institution: 'Harbour Mutual',
});

beforeEach(async () => {
  const w = world();
  const sam = w.person('sam');
  const ref = await seedVault(w.google, sam, {
    name: 'Rivers',
    pages: [
      { type: 'family.person', title: 'Sam Rivers', id: 'sam' },
      {
        type: 'insurance.vehicle',
        title: 'Volvo V60',
        id: 'volvo',
        fields: { insurer: 'Harbour Mutual', renewalDate: '2027-03-11' },
        files: [{ name: 'old.pdf', docType: 'insurance.policy' }],
      },
    ],
    inbox: [{ name: 'scan.pdf' }],
  });
  v = await w.open(sam, ref);
  await w.clock.advance(1000);
});

function look(
  s: Suggestion | undefined,
  change: (draft: Draft) => Draft = (d) => d,
  name = 'scan.pdf',
) {
  const file = fileNamed(name);
  const draft = change(startDraft(v, file, s, titled));
  const shown = shownFor(v, draft, s, s?.fields ?? [], titled);
  return { draft, shown, decision: decisionOf(file, draft, shown, s) };
}
const keys = (defs: readonly { key: string }[]) => defs.map(({ key }) => key);

describe('a review', () => {
  it('asks which of two values stays, and writes nothing until then', () => {
    const { decision, draft, shown } = look(RENEWAL);
    expect(shown.rows.map(({ def }) => def.key)).toEqual(['renewalDate', 'vehicle']);
    expect(keys(shown.same)).toEqual(['insurer']);
    expect(keys(undecided(draft, shown))).toEqual(['renewalDate']);
    expect(decision).toBeNull();
    // The date of the record stays for now, and so does its reminder.
    expect(shown.reminders.map(({ ruleId }) => ruleId)).toEqual([null]);
  });

  it('takes the value of the document when it is chosen, as it was corrected', () => {
    const { decision, shown } = look(RENEWAL, (draft) => ({
      ...draft,
      takes: { renewalDate: 'document' },
      values: { renewalDate: '2028-03-12', vehicle: null },
      without: { reminders: ['Ask for a quote/2028-02-01'], connections: ['sam'], company: true },
    }));
    expect(shown.reminders[0]).toEqual({
      ruleId: 'renewal',
      title: 'Policy renewal',
      due: '2028-03-12',
    });
    expect(decision).toMatchObject({
      place: { to: 'page', pageId: 'volvo', slot: 'policy' },
      name: 'Car policy 2027.pdf',
      docType: 'insurance.policy',
      summary: 'A year of cover.',
      keywords: ['car'],
      fields: [{ key: 'renewalDate', value: '2028-03-12' }],
      reminders: [{ ruleId: 'renewal', due: '2028-03-12' }],
      connections: [],
      company: null,
      leave: null,
    });
    expect(decision?.fields).toHaveLength(1);
  });

  it('leaves the value of the record alone when that is chosen', () => {
    const { decision } = look(RENEWAL, (d) => ({ ...d, takes: { renewalDate: 'record' } }));
    expect(decision?.fields.map(({ key }) => key)).toEqual(['vehicle']);
    expect(decision?.company).toBe('Harbour Mutual');
  });

  it('writes nothing for a value that was corrected to what the record has', () => {
    const { decision } = look(RENEWAL, (draft) => ({
      ...draft,
      takes: { renewalDate: 'document' },
      values: { renewalDate: '2027-03-11' },
    }));
    expect(decision?.fields.map(({ key }) => key)).toEqual(['vehicle']);
  });

  it('adds what the person types besides', () => {
    const { decision, shown } = look(RENEWAL, (draft) => ({
      ...draft,
      takes: { renewalDate: 'record' },
      added: ['policyNumber', 'vehicle'],
      values: { policyNumber: 'HM-1' },
    }));
    expect(keys(shown.others)).not.toContain('policyNumber');
    expect(decision?.fields).toContainEqual(
      expect.objectContaining({ key: 'policyNumber', value: 'HM-1', page: null }),
    );
    expect(decision?.fields).toHaveLength(2);
  });

  it('makes a new record with a name', () => {
    const fresh = suggestion({ ...RENEWAL, pageId: null, pages: [] });
    const { decision, shown } = look(fresh);
    expect(shown.newTitle).toBe('Car');
    expect(decision?.place).toEqual({
      create: { type: 'insurance.vehicle', title: 'Car' },
      slot: 'policy',
    });
    expect(look(fresh, (draft) => ({ ...draft, newTitle: ' ' })).decision).toBeNull();
  });

  it('goes by the folder that the person chooses', () => {
    const { decision } = look(RENEWAL, (draft) => ({
      ...draft,
      takes: { renewalDate: 'record' },
      inside: {},
    }));
    expect(decision?.place).toEqual({ to: 'page', pageId: 'volvo' });
  });
});

describe('without one clear answer', () => {
  it('waits for the choice among types', () => {
    const unsure = suggestion({
      ...RENEWAL,
      pageId: null,
      pages: [],
      types: [
        { id: 'insurance.policy', score: 0.6 },
        { id: 'family.pet', score: 0.5 },
      ],
    });
    const { decision, draft } = look(unsure);
    expect(draft).toMatchObject({ docType: null, target: null, title: 'scan' });
    expect(decision).toBeNull();
    expect(withType(draft, 'insurance.policy', unsure)).toMatchObject({
      docType: 'insurance.policy',
      type: 'insurance.vehicle',
      target: NEW,
    });
    // The other candidate is a kind of record.
    expect(withType(draft, 'family.pet', unsure)).toMatchObject({
      docType: null,
      type: 'family.pet',
      target: NEW,
    });
  });

  it('waits for the choice among records', () => {
    const { draft } = look(suggestion({ ...RENEWAL, pageId: null }));
    expect(draft.target).toBeNull();
  });

  it('can be filled in by hand from nothing', () => {
    const { decision, draft, shown } = look(undefined);
    expect(draft).toMatchObject({ docType: null, target: null, title: 'scan', summary: '' });
    expect(shown).toMatchObject({ rows: [], reminders: [], connections: [] });
    expect(decision).toBeNull();
    const byHand = look(undefined, (d) => ({
      ...withType(d, 'insurance.policy', undefined),
      newTitle: 'House',
    }));
    expect(byHand.decision?.place).toMatchObject({ create: { title: 'House' }, slot: 'policy' });
    expect(typesFor(null, null)).toEqual([]);
    expect(typesFor('insurance.policy', 'insurance.vehicle')[0]).toBe('insurance.vehicle');
  });
});

it('takes what a filed document gave to one record along to another', async () => {
  const id = fileNamed('scan.pdf').id;
  const first = look(RENEWAL, (d) => ({ ...d, takes: { renewalDate: 'document' } })).decision;
  if (first) await accept(v, id, first);
  const name = 'Car policy 2027.pdf';
  const { decision, draft } = look(
    RENEWAL,
    (d) => ({ ...d, target: NEW, type: 'insurance.vehicle' }),
    name,
  );
  expect(draft).toMatchObject({ title: 'Car policy 2027', docType: 'insurance.policy' });
  expect(decision).toMatchObject({ leave: 'volvo' });
  await editExtraction(v, id, () => {});
  if (decision) await accept(v, id, decision);
  const volvo = v.model.pages.value.get('volvo');
  expect(Object.keys(live(volvo?.doc.fields ?? {}))).toEqual(['insurer']);
  expect(fileNamed(name).pageId).not.toBe('volvo');
});
