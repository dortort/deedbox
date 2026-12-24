import { beforeEach, describe, expect, it } from 'vitest';
import type { FakeUser } from '@deedbox/fake-google';
import { seedVault } from '../../../test/seed.ts';
import type { SeedRole } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import type { World } from '../../../test/world.ts';
import type { ActionTargets } from '../../feature.ts';
import { parseCards } from '../../vcard/parse.ts';
import type { VaultRef } from '../../vault/open.ts';
import { createVault } from '../../vault/open.ts';
import type { OpenVault } from '../../vault/open.ts';
import { connect } from '../../vault/ops/connections.ts';
import { trashFolder, uploadTo } from '../../vault/ops/files.ts';
import { createPage, editPage } from '../../vault/ops/pages.ts';
import { convert } from './convert.ts';
import { vCardFile } from './exportCard.ts';
import feature from './feature.ts';
import { addFolders, declineFolders, missingFolders, offersFolders } from './folders.ts';
import { contactOf, draftsOf, importDrafts } from './importCards.ts';
import { addMarriage } from './marriage.ts';

let w: World;
let ann: FakeUser;
let ref: VaultRef;
let v: OpenVault;

beforeEach(async () => {
  w = world();
  ann = w.person('ann');
  ref = await createVault(await w.app(ann), { name: 'Home' });
  v = await w.open(ann, ref);
});

const saved = () => w.clock.advance(120_000);
const pageIn = (at: OpenVault, id: string) => {
  const page = at.model.pages.value.get(id);
  if (!page) throw new Error('no page');
  return page;
};
const titles = (at = v) => [...at.model.pages.value.values()].map(({ title }) => title).toSorted();
const cards = (...bodies: string[]) =>
  parseCards(
    new TextEncoder().encode(
      bodies.map((body) => `BEGIN:VCARD\nVERSION:3.0\n${body}\nEND:VCARD\n`).join(''),
    ),
  ).cards;
const run = (at: OpenVault, drafts: ReturnType<typeof draftsOf>, onDone = (_: string) => {}) =>
  importDrafts(at, drafts, { signal: new AbortController().signal, onDone });
/** The actions a record offers, by ID. */
const actions = (at: OpenVault, id: string) => {
  const target: ActionTargets['page'] = { vault: at, page: pageIn(at, id) };
  return (feature.actions ?? []).flatMap((action) =>
    action.target === 'page' && (action.when?.(target) ?? true) ? [action.id] : [],
  );
};

describe('converting', () => {
  it('there and back keeps fields, files, folders and connections', async () => {
    const id = await createPage(v, {
      type: 'contacts.person',
      title: 'Dana Lee',
      fields: { phone: '555 0100', website: 'https://dana.example', aliases: ['Dee'] },
    });
    const other = await createPage(v, { type: 'contacts.company', title: 'Acme' });
    await editPage(v, id, (e) => e.notes('Met in Leeds'));
    await connect(v, id, other, { label: 'Company' });
    const file = new File(['a photo'], 'Card.pdf');
    const fileId = await uploadTo(v, { to: 'page', pageId: id }, file, { source: 'upload' });
    await saved();
    const before = pageIn(v, id).doc;
    expect(actions(v, id)).toEqual(['people.to-family', 'people.export']);

    await convert(v, id, 'family');
    await saved();
    expect(w.tree('Home/Family/Dana Lee')).toEqual([
      'Home/Family/Dana Lee',
      'Home/Family/Dana Lee/Card.pdf',
      'Home/Family/Dana Lee/page.json',
    ]);
    expect(pageIn(v, id).type?.id).toBe('family.person');
    expect(v.model.files.value.get(fileId)?.pageId).toBe(id);
    expect(actions(v, id)).toEqual(['people.to-contacts', 'people.marriage', 'people.export']);

    await convert(v, id, 'contacts');
    await saved();
    expect(pageIn(v, id).doc).toMatchObject({
      fields: before.fields,
      files: before.files,
      connections: before.connections,
      notes: before.notes,
      type: { v: 'contacts.person' },
    });
    expect(w.tree('Home/Family')).toEqual(['Home/Family']);
    expect(pageIn(v, other).doc.connections[id]?.v).toMatchObject({ label: 'Company' });
  });
});

describe('importing', () => {
  const TWO = [
    'FN:Dana Lee\nTEL:555 0100\nTEL:555 0199\nEMAIL:dana@example.com\nNOTE:Plumber',
    'FN:Acme\nORG:Acme\nURL:https://acme.example\nTITLE:Reception',
  ] as const;

  it('makes a record of each card, with what does not fit in the notes', async () => {
    const seen: string[] = [];
    const drafts = draftsOf(v, cards(...TWO));
    expect(await run(v, drafts, (id) => seen.push(id))).toEqual([]);
    await saved();
    const [dana = '', acme = ''] = drafts.map(({ id }) => id);
    expect(seen.toSorted()).toEqual([dana, acme].toSorted());
    expect(pageIn(v, dana).type?.id).toBe('contacts.person');
    expect(pageIn(v, dana).doc.fields['phone']?.v).toBe('555 0100');
    expect(pageIn(v, dana).doc.notes.v).toBe('Plumber\n\nPhone: 555 0199');
    expect(pageIn(v, acme).type?.id).toBe('contacts.company');
    expect(pageIn(v, acme).doc.notes.v).toBe('Job title: Reception');
    expect(w.tree('Home/Contacts')).toContain('Home/Contacts/Dana Lee/page.json');
  });

  it('writes a second address as one line', () => {
    const [card] = cards(
      'FN:Dana\nADR:;;1 Mill Lane;Leeds;;LS1 1AA;United Kingdom\nADR:;;2 Rue A;Paris;;;France',
    );
    expect(card && contactOf(card)).toEqual({
      type: 'contacts.person',
      fields: {
        address: {
          lines: ['1 Mill Lane'],
          city: 'Leeds',
          region: '',
          postcode: 'LS1 1AA',
          country: 'GB',
        },
      },
      notes: 'Address: 2 Rue A, Paris, France',
    });
  });

  it('keeps a birthday without its year in the notes', () => {
    const [card] = cards('FN:Dana\nBDAY;X-APPLE-OMIT-YEAR=1604:1604-05-20');
    expect(card && contactOf(card)).toEqual({
      type: 'contacts.person',
      fields: {},
      notes: 'Birthday: May 20',
    });
  });

  it('finds what is known already, in the household and in the same file', async () => {
    await createPage(v, {
      type: 'family.person',
      title: 'Dana',
      fields: { email: 'dana@example.com' },
    });
    await createPage(v, { type: 'family.pet', title: 'Acme' });
    const drafts = draftsOf(v, cards(...TWO, TWO[1]));
    expect(drafts.map(({ match }) => match)).toEqual([
      { name: 'Dana', reason: 'email', isLikely: true },
      null,
      { name: 'Acme', reason: 'name', isLikely: true },
    ]);
  });

  it('goes on after a failure without making anybody twice', async () => {
    const drafts = draftsOf(v, cards(...TWO, 'FN:Zoe'));
    const connection = w.dying(5, true);
    connection.state.armed = false;
    const broken = await w.open(ann, ref, connection);
    connection.state.armed = true;
    const done = new Set<string>();
    const problems = await run(broken, drafts, (id) => done.add(id));
    expect(problems.length).toBeGreaterThan(0);
    connection.state.armed = connection.state.dead = false;
    const left = drafts.filter(({ id }) => !done.has(id));
    expect(await run(broken, left)).toEqual([]);
    await saved();
    await v.feed.poll();
    expect(titles()).toEqual(['Acme', 'Dana Lee', 'Zoe']);
    expect(w.tree('Home/Contacts').filter((path) => path.endsWith('page.json'))).toHaveLength(3);
  });

  it('stops when it is told to', async () => {
    const stop = new AbortController();
    const drafts = draftsOf(v, cards(...'ABCDEFGH'.split('').map((name) => `FN:${name}`)));
    const problems = await importDrafts(v, drafts, {
      signal: stop.signal,
      onDone: () => stop.abort(),
    });
    expect(problems).toEqual([]);
    expect(titles().length).toBeLessThan(8);
  });
});

it('a marriage is connected to both, and is made once however often it is tried', async () => {
  const [a, b] = await Promise.all(
    ['Ann', 'Bo'].map((title) => createPage(v, { type: 'family.person', title })),
  );
  const spouses = [pageIn(v, a ?? ''), pageIn(v, b ?? '')] as const;
  const input = { id: 'm1', spouses, kind: 'marriage', date: '2020-05-01' };
  await addMarriage(v, input);
  await addMarriage(v, input);
  await saved();
  expect(titles()).toEqual(['Ann', 'Ann and Bo', 'Bo']);
  const { doc } = pageIn(v, 'm1');
  expect(doc.fields['spouses']?.v).toEqual(['Ann', 'Bo']);
  expect(doc.fields['marriageDate']?.v).toBe('2020-05-01');
  expect(pageIn(v, a ?? '').doc.connections['m1']?.v).toEqual({ auto: false, label: 'Spouse' });
  expect(pageIn(v, b ?? '').doc.connections['m1']?.v).toEqual({ auto: false, label: 'Spouse' });
});

describe('folders for documents', () => {
  it('are offered on a new person and made once', async () => {
    const id = await createPage(v, { type: 'family.person', title: 'Ann' });
    const contact = await createPage(v, { type: 'contacts.person', title: 'Bo' });
    expect([offersFolders(v, pageIn(v, id)), offersFolders(v, pageIn(v, contact))]).toEqual([
      true,
      false,
    ]);
    await addFolders(v, id);
    await addFolders(v, id);
    await saved();
    expect(w.tree('Home/Family/Ann').map((path) => path.slice(16))).toEqual([
      '',
      'Education',
      'Health',
      'Identity',
      'Life records',
      'page.json',
    ]);
    const [first = ''] = v.model.folders.value.keys();
    await trashFolder(v, first);
    expect(missingFolders(v, pageIn(v, id))).toHaveLength(1);
    expect(offersFolders(v, pageIn(v, id))).toBe(false);
  });

  it('are offered by every type that suggests some', async () => {
    const own = ['family.pet', 'business.company', 'property.real-estate', 'taxes.year'];
    for (const type of [...own, 'employment.employer']) {
      const id = await createPage(v, { type, title: 'New' });
      expect(offersFolders(v, pageIn(v, id))).toBe(true);
      await addFolders(v, id);
      expect(missingFolders(v, pageIn(v, id))).toEqual([]);
      expect(offersFolders(v, pageIn(v, id))).toBe(false);
    }
  });

  it('can be turned down', async () => {
    const id = await createPage(v, { type: 'family.person', title: 'Ann' });
    await declineFolders(v, id);
    expect(offersFolders(v, pageIn(v, id))).toBe(false);
  });
});

it('a contact is exported under a name that is safe for a file', async () => {
  const id = await createPage(v, {
    type: 'contacts.company',
    title: 'A/B: Ltd',
    fields: { phone: '555 0100' },
  });
  const file = vCardFile(pageIn(v, id));
  expect(file.name).toBe('A B  Ltd.vcf');
  expect(cards((await file.text()).split('\r\n').slice(2, -2).join('\n'))[0]).toMatchObject({
    isCompany: true,
    name: 'A/B: Ltd',
    phones: ['555 0100'],
  });
});

describe('as a member', () => {
  const spec = {
    name: 'Home',
    pages: [
      { id: 'sam', type: 'family.person', title: 'Sam' },
      { id: 'kim', type: 'contacts.person', title: 'Kim' },
    ],
  };
  const openAs = async (as: SeedRole) => {
    w = world();
    const bob = w.person('bob');
    const at = await w.open(bob, await seedVault(w.google, bob, spec, { as }));
    await w.clock.advance(5000);
    return at;
  };

  it('full can do everything', async () => {
    const at = await openAs('full');
    expect(actions(at, 'sam')).toEqual(['people.to-contacts', 'people.marriage', 'people.export']);
    await convert(at, 'kim', 'family');
    await addFolders(at, 'sam');
    expect(await run(at, draftsOf(at, cards('FN:Zoe')))).toEqual([]);
    await saved();
    expect(w.tree('Home/Family')).toContain('Home/Family/Kim/page.json');
    expect(titles(at)).toEqual(['Kim', 'Sam', 'Zoe']);
  });

  it('partial-edit can add folders, but not move a record or add one', async () => {
    const at = await openAs('partial-edit');
    expect(actions(at, 'sam')).toEqual(['people.export']);
    expect(offersFolders(at, pageIn(at, 'sam'))).toBe(true);
    await addFolders(at, 'sam');
    await saved();
    expect(w.tree('Home/Family/Sam')).toContain('Home/Family/Sam/Identity');
    const before = w.tree();
    await expect(convert(at, 'kim', 'family')).rejects.toMatchObject({ kind: 'no-access' });
    expect(await run(at, draftsOf(at, cards('FN:Zoe')))).toHaveLength(1);
    expect(w.tree()).toEqual(before);
  });

  it('partial-view can only export', async () => {
    const at = await openAs('partial-view');
    expect(actions(at, 'sam')).toEqual(['people.export']);
    expect(offersFolders(at, pageIn(at, 'sam'))).toBe(false);
    await expect(convert(at, 'sam', 'contacts')).rejects.toMatchObject({ kind: 'no-access' });
  });
});
