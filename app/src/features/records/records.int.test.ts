import type { FakeUser } from '@deedbox/fake-google';
import { pageType, registry } from '@deedbox/registry';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { testFieldLock } from '../../../test/fieldLock.ts';
import { seedVault } from '../../../test/seed.ts';
import type { SeedRole } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import type { World } from '../../../test/world.ts';
import { LockedFields } from '../../core/errors.ts';
import { actionsFor, panelsFor } from '../../features.ts';
import { live } from '../../sync/registers.ts';
import { fieldLock } from '../../vault/fieldLock.ts';
import type { ActivityEvent } from '../../vault/formats.ts';
import type { ValuePath } from '../../vault/history.ts';
import { missingDocuments } from '../../vault/missing.ts';
import type { Page } from '../../vault/model.ts';
import { openVault } from '../../vault/open.ts';
import type { OpenVault } from '../../vault/open.ts';
import { archivePage, changeType, editPage, reorderPages } from '../../vault/ops/pages.ts';
import { inOrder } from '../../vault/order.ts';
import { activity } from './activity.ts';
import {
  detailsOf,
  highlights,
  homeless,
  isOtherCategory,
  misfitOf,
  shownAs,
  uploadAddress,
} from './details.ts';
import { createDrafts } from './drafts.ts';
import { rearranged } from './list.ts';
import { docTypeName, memberName, titleOf, valueName } from './names.ts';
import { seesCategory } from '../../vault/rights.ts';
import { canReorder, openCategories } from './rights.ts';

const MINUTE = 60_000;
const CAR = 'car';

let w: World;
let ann: FakeUser;
beforeEach(() => {
  w = world();
  ann = w.person('ann', { name: 'Ann' });
});
afterEach(() => {
  fieldLock.value = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function open(as?: SeedRole): Promise<OpenVault> {
  const ref = await seedVault(
    w.google,
    ann,
    {
      name: 'Home',
      pages: [
        {
          type: 'insurance.vehicle',
          title: 'Car',
          id: CAR,
          fields: {
            insurer: 'Acme',
            policyNumber: 'P-1',
            vehicle: 'Hatchback',
            premium: { amount: '900', currency: 'GBP' },
            renewalDate: '2027-09-14',
          },
          files: [{ name: 'Card.pdf', docType: 'insurance.card' }],
        },
        { type: 'insurance.home', title: 'House', id: 'house' },
      ],
    },
    as && { as },
  );
  const v = await openVault(await w.app(ann), ref);
  await w.clock.advance(2 * MINUTE);
  return v;
}
const page = (v: OpenVault, id = CAR) => v.model.pages.value.get(id) as Page;

describe('what each role is offered', () => {
  const offered = (v: OpenVault) => ({
    actions: actionsFor('page', { vault: v, page: page(v) }).map(({ id }) => id),
    panels: panelsFor('page.section', { vault: v, page: page(v) }).map(({ id }) => id),
    creates: openCategories(v, ['insurance', 'family']),
    reorders: canReorder(v),
    sees: registry.categories.filter(({ id }) => seesCategory(v, id)).map(({ id }) => id),
  });
  const everything = ['rename', 'change-type', 'history', 'archive', 'delete'];
  const own = (ids: string[], known: string[]) => ids.filter((id) => known.includes(id));

  it('everything to a full member', async () => {
    const { actions, panels, creates, reorders, sees } = offered(await open('full'));
    expect(own(actions, everything)).toEqual(everything);
    expect(own(panels, ['details', 'suggested', 'notes'])).toEqual([
      'details',
      'suggested',
      'notes',
    ]);
    expect(creates).toEqual(['insurance', 'family']);
    expect(reorders).toBe(true);
    expect(sees).toHaveLength(registry.categories.length);
  });

  it('only a look to a partial member who may view', async () => {
    const v = await open('partial-view');
    const { actions, panels, creates, reorders, sees } = offered(v);
    expect(own(actions, everything)).toEqual([]);
    expect(own(panels, ['details', 'suggested', 'notes'])).toEqual(['details', 'notes']);
    expect(creates).toEqual([]);
    expect(reorders).toBe(false);
    expect(sees).toEqual(['insurance']);
    await expect(editPage(v, CAR, (e) => e.notes('x'))).rejects.toMatchObject({
      kind: 'no-access',
    });
  });

  it('the record, but not the category, to a partial member who may edit', async () => {
    const v = await open('partial-edit');
    const { actions, panels, creates, reorders, sees } = offered(v);
    expect(own(actions, everything)).toEqual(everything);
    expect(own(panels, ['details', 'suggested', 'notes'])).toHaveLength(3);
    expect(creates).toEqual([]);
    expect(reorders).toBe(false);
    expect(sees).toEqual(['insurance']);
    await editPage(v, CAR, (e) => e.field('insurer', 'Other'));
    expect(page(v).doc.fields['insurer']?.v).toBe('Other');
  });

  it('Restore in place of Archive once it is archived', async () => {
    const v = await open();
    await archivePage(v, CAR, true);
    const ids = offered(v).actions;
    expect(ids).toContain('unarchive');
    expect(ids).not.toContain('archive');
  });
});

describe('details', () => {
  it('keeps every value when the type changes, and says beforehand which have no field', async () => {
    const v = await open();
    const values = (p: Page) => {
      const { declared, other } = detailsOf(p);
      return Object.fromEntries(
        [...declared, ...other].flatMap(({ def, read }) =>
          read.state === 'value' ? [[def.key, read.v]] : [],
        ),
      );
    };
    const before = values(page(v));
    const person = pageType('family.person');
    const travel = pageType('insurance.travel');
    if (!person || !travel) throw new Error('types expected');
    expect(homeless(page(v), travel).map(({ key }) => key)).toEqual(['vehicle', 'renewalDate']);
    expect(homeless(page(v), person)).toHaveLength(5);
    expect([isOtherCategory(page(v), travel), isOtherCategory(page(v), person)]).toEqual([
      false,
      true,
    ]);
    await changeType(v, CAR, 'family.person');
    expect(values(page(v))).toEqual(before);
    expect(detailsOf(page(v)).other).toHaveLength(5);
    await changeType(v, CAR, 'insurance.vehicle');
    expect(detailsOf(page(v)).other).toEqual([]);
    expect(values(page(v))).toEqual(before);
  });

  it('points at a value that its field cannot hold', async () => {
    const v = await open();
    const [insurer] = detailsOf(page(v)).declared;
    if (!insurer) throw new Error('a detail expected');
    expect(misfitOf(insurer)).toBeNull();
    const date = { ...insurer, def: { ...insurer.def, kind: 'date' as const } };
    expect(misfitOf(date)).toBe('Acme');
    expect(misfitOf({ ...date, read: { state: 'empty' } })).toBeNull();
  });

  it('shows two facts in lists, and nothing sensitive', async () => {
    const v = await open();
    vi.stubGlobal('navigator', { languages: ['en-GB'] });
    expect(highlights(page(v))).toEqual(['Acme', '14 Sept 2027']);
    expect(highlights(page(v, 'house'))).toEqual([]);
    const ref = { fileId: page(v).recordId };
    await v.docs.edit(ref, (e) => e.set(['fields', 'insurer'], 'Secret', { sensitive: true }));
    expect(highlights(page(v))).toEqual(['14 Sept 2027']);
  });

  it('shows a value of any time as its field does', async () => {
    const v = await open();
    const show = (path: ValuePath, value: string, extra?: object) =>
      shownAs({ path, register: { v: value, t: '', by: '', ...extra } }, value, page(v));
    expect(show(['type'], 'insurance.home')[1]).toBe('Home insurance');
    expect(show(['notes'], 'x')[0].kind).toBe('multiline');
    expect(show(['fields', 'policyNumber'], 'P')[0]).toMatchObject({ sensitive: true });
    expect(show(['fields', 'renewalDate'], 'soon')[0].kind).toBe('text');
    expect(show(['fields', 'breed'], 'Beagle')[0]).toMatchObject({ label: 'Breed' });
    expect(show(['fields', 'passportNumber'], 'X')[0]).toMatchObject({ sensitive: true });
    for (const key of ['insurer', 'breed', 'gateCode']) {
      const path: ValuePath = ['fields', key];
      expect(show(path, 'X')[0].sensitive).toBeUndefined();
      expect(show(path, 'X', { sensitive: true })[0]).toMatchObject({ sensitive: true });
    }
  });
});

describe('suggested documents', () => {
  it('are those the record does not have, with the address to add them', async () => {
    const v = await open();
    expect(missingDocuments(v, page(v)).map(({ id }) => id)).toEqual(['insurance.policy']);
    expect(docTypeName('insurance.policy')).toBe('Policy document');
    const query = (address: string) => {
      const [path, text] = address.split('?');
      return [path, Object.fromEntries(new URLSearchParams(text))];
    };
    expect(query(uploadAddress(v, page(v), 'insurance.policy'))).toEqual([
      '/add',
      { page: CAR, slot: 'policy', docType: 'insurance.policy' },
    ]);
    expect(query(uploadAddress(v, page(v), 'insurance.card'))).toEqual([
      '/add',
      { page: CAR, docType: 'insurance.card' },
    ]);
    const { createFolder, uploadTo } = await import('../../vault/ops/files.ts');
    const folder = await createFolder(v, CAR, 'Policy Document', { slot: 'policy' });
    expect(query(uploadAddress(v, page(v), 'insurance.policy'))[1]).toMatchObject({ folder });
    // As with the plus sign beside the folder, which names no type.
    const dest = { to: 'page', pageId: CAR, folderId: folder } as const;
    await uploadTo(v, dest, new File(['x'], 'x.pdf'), { source: 'upload' });
    expect(missingDocuments(v, page(v))).toEqual([]);
  });
});

it('a move gives every record of the category a number, and all people see it', async () => {
  const v = await open();
  const all = () => inOrder(v.model.pages.value.values(), v.model.vault.value?.order);
  expect(all().map(({ id }) => id)).toEqual([CAR, 'house']);
  const next = rearranged(
    all().map(({ id }) => id),
    ['house', CAR],
  );
  await reorderPages(v, 'insurance', next);
  expect(all().map(({ id }) => id)).toEqual(['house', CAR]);
  const order = live(v.model.vault.value?.order ?? {});
  expect(Object.fromEntries(Object.entries(order).map(([id, { v: at }]) => [id, at]))).toEqual({
    house: 0,
    [CAR]: 1,
  });
});

describe('drafts', () => {
  const field = (v: OpenVault, key: string) => page(v).doc.fields[key]?.v;

  it('saves after a pause, once for everything that was typed', async () => {
    const v = await open();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const drafts = createDrafts(v, CAR);
    drafts.put(['fields', 'insurer'], 'Oth');
    vi.advanceTimersByTime(1500);
    drafts.put(['fields', 'insurer'], 'Other');
    drafts.put(['notes'], 'Call them');
    vi.advanceTimersByTime(1500);
    expect(field(v, 'insurer')).toBe('Acme');
    expect(drafts.values.value.size).toBe(2);
    vi.advanceTimersByTime(500);
    vi.useRealTimers();
    await drafts.flush();
    expect(field(v, 'insurer')).toBe('Other');
    expect(page(v).doc.notes.v).toBe('Call them');
    expect(drafts.values.value.size).toBe(0);
  });

  it('keeps what is typed while it saves', async () => {
    const v = await open();
    const drafts = createDrafts(v, CAR);
    drafts.put(['fields', 'insurer'], 'One');
    const saving = drafts.flush();
    await Promise.resolve();
    drafts.put(['fields', 'insurer'], 'Two');
    await saving;
    expect([...drafts.values.value.values()]).toEqual(['Two']);
    await drafts.flush();
    expect(field(v, 'insurer')).toBe('Two');
  });

  it('undoes a round of editing, but nothing that was changed after it', async () => {
    const v = await open();
    const drafts = createDrafts(v, CAR);
    drafts.put(['fields', 'insurer'], 'One');
    await drafts.flush();
    drafts.put(['fields', 'insurer'], 'Two');
    drafts.put(['fields', 'vehicle'], null);
    drafts.put(['fields', 'plate'], 'AB12 CDE');
    drafts.put(['fields', 'policyNumber'], 'P-1');
    drafts.put(['notes'], 'New');
    const changes = await drafts.finish();
    expect(changes?.count).toBe(4);
    await editPage(v, CAR, (e) => e.field('plate', 'XY99 ZZZ'));
    await changes?.undo();
    expect([field(v, 'insurer'), field(v, 'vehicle')]).toEqual(['Acme', 'Hatchback']);
    expect(field(v, 'plate')).toBe('XY99 ZZZ');
    expect(page(v).doc.notes.v ?? '').toBe('');
    expect(await drafts.finish()).toBeNull();
  });

  it('brings back what its field cannot hold', async () => {
    const v = await open();
    const ref = { fileId: page(v).recordId };
    await v.docs.edit(ref, (e) => e.set(['fields', 'renewalDate'], 'next spring'));
    const drafts = createDrafts(v, CAR);
    drafts.put(['fields', 'renewalDate'], '2027-04-01');
    const changes = await drafts.finish();
    await changes?.undo();
    expect(field(v, 'renewalDate')).toBe('next spring');
  });

  it('keeps what could not be saved, says why, and saves it later', async () => {
    const v = await open();
    const [vaultDoc] = v.model.items('vaultdoc');
    await v.docs.edit({ fileId: vaultDoc?.id ?? '' }, (e) => e.set(['locks'], { v: 1 }));
    const drafts = createDrafts(v, CAR);
    drafts.put(['fields', 'policyNumber'], 'P-2');
    await drafts.flush();
    expect(drafts.error.value).toBeInstanceOf(LockedFields);
    expect(drafts.values.value.size).toBe(1);
    fieldLock.value = testFieldLock();
    await drafts.flush();
    expect(drafts.error.value).toBeNull();
    expect(drafts.values.value.size).toBe(0);
  });
});

describe('names', () => {
  it('of values, records and people', async () => {
    const v = await open('full');
    expect(valueName(['title'], page(v))).toBe('Name');
    expect(valueName(['notes'], page(v))).toBe('Notes');
    expect(valueName(['fields', 'plate'], page(v))).toBe('Registration plate');
    expect(titleOf({ title: '' })).toBe('Unnamed record');
    expect(memberName(v, v.me)).toBe('You');
    expect(memberName(v, w.person('owner').permissionId)).toMatch(/Olive|owner/i);
    expect(memberName(v, 'nobody')).toBe('Another person');
  });

  it('of what happened to a record', async () => {
    const v = await open();
    const tell = (type: string, e: Partial<ActivityEvent> = {}) =>
      activity[type]?.({ id: '1', t: '', by: v.me, type, page: CAR, ...e }, v);
    expect(tell('page.create')).toBe('created “Car”');
    expect(tell('page.create', { title: 'Old name' })).toBe('created “Old name”');
    expect(tell('page.trash', { page: 'gone' })).toBe('moved a record to the trash');
    const keys = ['title', 'policyNumber', 'accounts', 'accountNumbers'];
    expect(tell('page.update', { data: { keys } })).toBe(
      'updated name, Policy number, accounts of “Car”',
    );
    const data = { from: 'insurance.home', to: 'family.pet' };
    expect(tell('page.type', { data })).toContain('from Home insurance to Pet');
    expect(tell('page.move', { data })).toContain('from Insurance to Family');
    expect(tell('page.archive')).toBe('archived “Car”');
    expect(tell('page.restore')).toBe('restored “Car”');
  });
});
