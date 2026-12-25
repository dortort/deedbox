import type { FakeUser } from '@deedbox/fake-google';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { testFieldLock } from '../../test/fieldLock.ts';
import { seedVault } from '../../test/seed.ts';
import type { SeedRole, VaultSpec } from '../../test/seed.ts';
import { world } from '../../test/world.ts';
import type { World } from '../../test/world.ts';
import { settle } from '../core/testing.ts';
import type { DocText, Suggestion } from '../pipeline/types.ts';
import { suggestLocal } from '../suggest/local.ts';
import { bare } from '../suggest/secrets.ts';
import { live } from '../sync/registers.ts';
import { fieldLock, openSealed, readAccountNumber } from '../vault/fieldLock.ts';
import type { ActivityEvent } from '../vault/formats.ts';
import type { VaultFile } from '../vault/model.ts';
import type { OpenVault, VaultRef } from '../vault/open.ts';
import {
  accountsOf,
  billsFolderOf,
  ensureBillsFolder,
  filesIn,
  moveBills,
  removeAccount,
  saveAccount,
} from '../vault/ops/accounts.ts';
import { trashFolder, uploadTo } from '../vault/ops/files.ts';
import { editPage } from '../vault/ops/pages.ts';
import { accept, finishAccepts } from './accept.ts';
import { joinAccounts } from './account.ts';
import { editExtraction, extractionOf } from './extraction.ts';
import { buildPlan, clearDecision } from './plan.ts';
import type { AccountDecision, Decision } from './plan.ts';
import { decisionOf, NEW, NONE, shownFor, startDraft } from './review.ts';
import type { Draft } from './review.ts';
import { decision, field, suggestion } from './testing.ts';

const SLOW = 120_000;
const never = new AbortController().signal;
const NUMBER = '99 1234 5678';

const HOUSEHOLD: VaultSpec = {
  name: 'Rivers',
  pages: [
    { type: 'contacts.company', title: 'Kent Energy', id: 'kent' },
    { type: 'contacts.company', title: 'Other Energy', id: 'other' },
  ],
  inbox: [{ name: 'may.pdf' }, { name: 'june.pdf' }],
};

let w: World;
let sam: FakeUser;
let ref: VaultRef;
let v: OpenVault;

async function start(spec: VaultSpec = HOUSEHOLD): Promise<void> {
  w = world();
  sam = w.person('sam');
  ref = await seedVault(w.google, sam, spec);
  v = await w.open(sam, ref);
  await w.clock.advance(1000);
}
beforeEach(() => start());
afterEach(() => {
  fieldLock.value = null;
});

const fileNamed = (name: string, at = v): VaultFile => {
  const file = [...at.model.files.value.values()].find(({ item }) => item.name.startsWith(name));
  if (!file) throw new Error(`no file ${name}`);
  return file;
};
const pageOf = (id = 'kent', at = v) => {
  const page = at.model.pages.value.get(id);
  if (!page) throw new Error(`no record ${id}`);
  return page;
};
type Input = Parameters<typeof saveAccount>[3];
/** An account that has been there for a while. */
async function known(id: string, input: Partial<Input> = {}, at = v): Promise<void> {
  await saveAccount(at, 'kent', id, { name: 'Mill Lane', serviceType: '', notes: '', ...input });
  await at.docs.flush();
  await w.clock.advance(1000);
}
/** One that a bill has made, with the bill in its folder. */
async function madeFrom(name: string, id: string, input: Partial<Input> = {}, at = v) {
  const fileId = fileNamed(name, at).id;
  const { number = NUMBER, ...entry } = { name: id, serviceType: 'Electricity', ...input };
  await editPage(at, 'kent', (e) => {
    e.account(id, { notes: '', folderId: null, ...entry, from: fileId });
    e.accountNumber(id, number || null);
  });
  await ensureBillsFolder(at, 'kent', id);
  await moveBills(at, 'kent', id, [fileId]);
  await w.clock.advance(120_000);
}
/** What the record of a company shows: each account with its number and its bills. */
const shownOn = (id = 'kent', at = v) =>
  accountsOf(pageOf(id, at)).map((account) => {
    const folder = billsFolderOf(at, id, account);
    const read = readAccountNumber(pageOf(id, at), account.id);
    return {
      name: account.name,
      service: account.serviceType,
      number: read.state === 'value' ? read.v : read.state,
      bills: (folder ? filesIn(at, folder.id) : []).map(({ item }) => item.name).toSorted(),
    };
  });

const bill = (number: string | null = NUMBER, service: string | null = 'Electricity') =>
  decision({
    place: { to: 'page', pageId: 'kent' },
    docType: 'contacts.bill',
    account: {
      id: null,
      name: service ?? 'Kent Energy',
      serviceType: service ?? '',
      number: number === null ? null : field('accountNumber', number, { sensitive: true }),
      isApart: false,
    },
  });
const ofBill = (part: Partial<AccountDecision>, said = bill()): Decision => ({
  ...said,
  account: said.account && { ...said.account, ...part },
});
const file = (name: string, said: Decision, at = v) =>
  accept(at, fileNamed(name, at).id, { ...said, name });

const text = (words: string): DocText => ({
  pages: [{ n: 1, text: words, from: 'text' }],
  truncated: false,
});
const BILL = `Kent Energy
Electricity bill
Statement date 12 May 2027
Account number 99 1234 5678
Amount due 48.20`;
const titled = ({ institution, pageType }: Suggestion) => institution ?? pageType ?? '';

/** As the review does it, with what this device reads. */
async function review(
  name: string,
  words = BILL,
  change: (draft: Draft) => Draft = (draft) => draft,
) {
  const waiting = fileNamed(name);
  const s = await suggestLocal(v, text(words), name);
  const draft = change(startDraft(v, waiting, s, titled));
  const shown = shownFor(v, draft, s, s.fields, titled);
  return { s, shown, decision: decisionOf(waiting, draft, shown, s) };
}
async function accepted(...given: Parameters<typeof review>): Promise<string | null> {
  const { decision: said } = await review(...given);
  if (!said) throw new Error('nothing is decided');
  return accept(v, fileNamed(given[0]).id, { ...said, name: given[0] });
}

describe('a bill', () => {
  it('makes the account that it names, and goes into its folder', async () => {
    const { shown } = await review('may.pdf');
    expect(shown.account).toMatchObject({ choice: NEW, name: 'Electricity' });
    expect(await accepted('may.pdf')).toBe('kent');
    expect(shownOn()).toEqual([
      { name: 'Electricity', service: 'Electricity', number: NUMBER, bills: ['may.pdf'] },
    ]);
    expect(pageOf().doc.accountNumbers[accountsOf(pageOf())[0]?.id ?? '']?.sensitive).toBe(true);
    await w.clock.advance(120_000);
    expect(w.tree('Rivers/Contacts/Kent Energy')).toEqual([
      'Rivers/Contacts/Kent Energy',
      'Rivers/Contacts/Kent Energy/Electricity',
      'Rivers/Contacts/Kent Energy/Electricity/may.pdf',
      'Rivers/Contacts/Kent Energy/page.json',
    ]);
  });

  it('joins the account that has its number, and gives it the service it lacks', async () => {
    await known('mill', {
      name: 'Mill Lane',
      serviceType: '',
      notes: 'Paperless',
      number: '9912345678',
    });
    const { shown } = await review('may.pdf');
    expect(shown.account).toMatchObject({ choice: 'mill', keeps: null });
    expect(shown.account?.same.map(({ key }) => key)).toEqual(['accountNumber']);
    await accepted('may.pdf');
    await accepted('june.pdf');
    expect(shownOn()).toEqual([
      {
        name: 'Mill Lane',
        service: 'Electricity',
        number: '9912345678',
        bills: ['june.pdf', 'may.pdf'],
      },
    ]);
    expect(accountsOf(pageOf())[0]?.notes).toBe('Paperless');
  });

  it('gives its number to the account for the same service', async () => {
    await known('power', { name: 'Power', serviceType: 'electricity', notes: '' });
    await accepted('may.pdf');
    expect(shownOn()).toEqual([
      { name: 'Power', service: 'electricity', number: NUMBER, bills: ['may.pdf'] },
    ]);
  });

  it('makes a second account for another number, with a name of its own', async () => {
    await accepted('may.pdf');
    await accepted('june.pdf', BILL.replace(NUMBER, '55 0101'));
    expect(shownOn().map(({ name, number, bills }) => [name, number, bills])).toEqual([
      ['Electricity', NUMBER, ['may.pdf']],
      ['Electricity (2)', '55 0101', ['june.pdf']],
    ]);
  });

  it('is loose on the record when nobody wants an account, or it says nothing of one', async () => {
    await accepted('may.pdf', BILL, (draft) => ({ ...draft, account: NONE }));
    const { shown, s } = await review('june.pdf', 'Kent Energy\nInvoice\nAmount due 48.20');
    expect(s.docType).toBe('contacts.bill');
    expect(shown.account).toBeNull();
    await accepted('june.pdf', 'Kent Energy\nInvoice\nAmount due 48.20');
    expect(shownOn()).toEqual([]);
    expect(fileNamed('may.pdf')).toMatchObject({ pageId: 'kent', folderId: null });
    expect(fileNamed('june.pdf')).toMatchObject({ pageId: 'kent', folderId: null });
  });

  it('gets what the person corrects, and one more account when they want one', async () => {
    await accepted('may.pdf');
    const { shown } = await review('june.pdf', BILL, (draft) => ({ ...draft, account: NEW }));
    expect(shown.account).toMatchObject({ isApart: true, name: 'Electricity (2)' });
    await accepted('june.pdf', BILL, (draft) => ({
      ...draft,
      account: NEW,
      accountName: 'The cabin',
      values: { accountNumber: '99 1234 5679', serviceType: 'Heating' },
    }));
    expect(shownOn()).toEqual([
      { name: 'Electricity', service: 'Electricity', number: NUMBER, bills: ['may.pdf'] },
      { name: 'The cabin', service: 'Heating', number: '99 1234 5679', bills: ['june.pdf'] },
    ]);
  });

  it.each([
    ['clears its number', BILL.replace(NUMBER, '55 0101'), { accountNumber: null }],
    ['corrects its service', BILL.replace('Electricity', 'Water'), { serviceType: 'Electricity' }],
  ])('makes the new account that was named when the person %s', async (_, words, values) => {
    await accepted('may.pdf');
    // Read as it was, it fits no account that is there.
    const said = words.includes('Water') ? words.replace(/Account.*\n/, '') : words;
    expect((await review('june.pdf', said)).shown.account?.isApart).toBe(false);
    await accepted('june.pdf', said, (d) => ({ ...d, accountName: 'The cabin', values }));
    expect(shownOn().map(({ name, bills }) => [name, bills])).toEqual([
      ['Electricity', ['may.pdf']],
      ['The cabin', ['june.pdf']],
    ]);
  });

  it('keeps what it is for, with or without an account, and never its number', async () => {
    const extracted = (name: string) => fileNamed(name).entry?.extracted;
    await accepted('may.pdf');
    expect(extracted('may.pdf')).toEqual({ serviceType: 'Electricity' });
    // The account has the service already.
    await accepted('june.pdf');
    expect(extracted('june.pdf')).toEqual({ serviceType: 'Electricity' });
    await editExtraction(v, fileNamed('june.pdf').id, () => {});
    await accepted('june.pdf', BILL.replace('Electricity', 'Gas'), (d) => ({
      ...d,
      account: NONE,
    }));
    expect(extracted('june.pdf')).toEqual({ serviceType: 'Gas' });
    expect(pageOf().doc.fields).toEqual({});
  });

  it('leaves another number of the account alone', async () => {
    await known('mill', { name: 'Mill Lane', serviceType: 'Power', notes: '', number: '1' });
    const choose = (draft: Draft) => ({ ...draft, account: 'mill' });
    expect((await review('may.pdf', BILL, choose)).shown.account?.keeps).toBe('differs');
    await accepted('may.pdf', BILL, choose);
    expect(shownOn()).toEqual([
      { name: 'Mill Lane', service: 'Power', number: '1', bills: ['may.pdf'] },
    ]);
  });

  it('waits for a choice between two accounts for its service', async () => {
    for (const id of ['mill', 'cabin']) {
      await known(id, { name: id, serviceType: 'Electricity', notes: '' });
    }
    const { decision: open, shown } = await review('may.pdf');
    expect(shown.account?.choice).toBeNull();
    expect(open).toBeNull();
    const chosen = await review('may.pdf', BILL, (draft) => ({ ...draft, account: 'cabin' }));
    expect(chosen.decision?.account).toMatchObject({ id: 'cabin', number: { value: NUMBER } });
    // A name is needed too.
    const nameless = { account: NEW, accountName: ' ' };
    expect((await review('may.pdf', BILL, (d) => ({ ...d, ...nameless }))).decision).toBeNull();
  });
});

it('a bill of a company that is new makes the record, once, with the account', async () => {
  const words = BILL.replace('Kent Energy', 'Octopus Energy');
  const id = await accepted('may.pdf', words);
  expect(pageOf(id ?? '').title).toBe('Octopus Energy');
  expect(await accepted('june.pdf', words)).toBe(id);
  await w.clock.advance(1000);
  expect(shownOn(id ?? '')).toEqual([
    {
      name: 'Electricity',
      service: 'Electricity',
      number: NUMBER,
      bills: ['june.pdf', 'may.pdf'],
    },
  ]);
  const titles = [...v.model.pages.value.values()].map(({ title }) => title);
  expect(titles.toSorted()).toEqual(['Kent Energy', 'Octopus Energy', 'Other Energy']);
  expect(pageOf(id ?? '').doc.connections).toEqual({});
});

describe('filing many as suggested', () => {
  const read = async (name: string, words: string) => {
    const { id } = fileNamed(name);
    const said = await suggestLocal(v, text(words), name);
    await editExtraction(v, id, (e) => {
      e.set(['suggestion'], said as never);
      e.set(['status'], 'ready');
    });
    return clearDecision(v, fileNamed(name), extractionOf(v, id), titled);
  };

  it('makes an account and fills it', async () => {
    for (const name of ['may.pdf', 'june.pdf']) {
      const clear = await read(name, BILL);
      expect(clear?.account?.id === null).toBe(name === 'may.pdf');
      if (clear) await file(name, clear);
    }
    expect(shownOn()).toEqual([
      {
        name: 'Electricity',
        service: 'Electricity',
        number: NUMBER,
        bills: ['june.pdf', 'may.pdf'],
      },
    ]);
  });

  it('leaves to a person which account it is, and whether one word makes one', async () => {
    expect(await read('may.pdf', BILL.replace(/Account.*\n/, ''))).toBeNull();
    for (const id of ['mill', 'cabin']) {
      await known(id, { name: id, serviceType: 'Electricity', notes: '' });
    }
    expect(await read('may.pdf', BILL)).toBeNull();
  });
});

describe('a bill that is read again', () => {
  const again = async (words = BILL) => {
    await editExtraction(v, fileNamed('may.pdf').id, () => {});
    return review('may.pdf', words);
  };

  it('stays in its account, also when its number was read in another way', async () => {
    await accepted('may.pdf');
    for (const words of [BILL, BILL.replace(NUMBER, '99 1234 5673')]) {
      const { decision: said, shown } = await again(words);
      expect(shown.account?.choice).toBe(accountsOf(pageOf())[0]?.id);
      if (said) await file('may.pdf', said);
      expect(shownOn()).toEqual([
        { name: 'Electricity', service: 'Electricity', number: NUMBER, bills: ['may.pdf'] },
      ]);
    }
  });

  it('takes its account along to the company it is really from', async () => {
    await accepted('may.pdf');
    await editExtraction(v, fileNamed('may.pdf').id, () => {});
    await accepted('may.pdf', BILL, (draft) => ({ ...draft, target: 'other', inside: null }));
    expect(shownOn()).toEqual([]);
    expect(readAccountNumber(pageOf(), Object.keys(pageOf().doc.accounts)[0] ?? '')).toEqual({
      state: 'empty',
    });
    expect(shownOn('other')).toMatchObject([{ number: NUMBER, bills: ['may.pdf'] }]);
  });

  it('stays on the record itself where a person has put it, until they choose', async () => {
    await accepted('may.pdf', BILL, (draft) => ({ ...draft, account: NONE }));
    const { decision: said, shown } = await again();
    expect(shown.account?.choice).toBe(NONE);
    if (said) await file('may.pdf', said);
    expect(shownOn()).toEqual([]);
    expect(fileNamed('may.pdf')).toMatchObject({ pageId: 'kent', folderId: null });
    // On another record nobody has put it anywhere yet.
    await editExtraction(v, fileNamed('may.pdf').id, () => {});
    const other = await review('may.pdf', BILL, (draft) => ({ ...draft, target: 'other' }));
    expect(other.shown.account?.choice).toBe(NEW);
  });

  it('takes along also an account that somebody wanted beside another', async () => {
    await accepted('may.pdf');
    await accepted('june.pdf', BILL, (draft) => ({ ...draft, account: NEW }));
    await editExtraction(v, fileNamed('june.pdf').id, () => {});
    await accepted('june.pdf', BILL, (draft) => ({ ...draft, target: 'other', inside: null }));
    expect(shownOn()).toMatchObject([{ name: 'Electricity', bills: ['may.pdf'] }]);
    expect(shownOn('other')).toMatchObject([{ number: NUMBER, bills: ['june.pdf'] }]);
  });

  it('leaves an account behind that has other bills', async () => {
    await accepted('may.pdf');
    await accepted('june.pdf');
    await editExtraction(v, fileNamed('may.pdf').id, () => {});
    await accepted('may.pdf', BILL, (draft) => ({ ...draft, target: 'other', inside: null }));
    expect(shownOn()).toMatchObject([{ number: NUMBER, bills: ['june.pdf'] }]);
  });
});

describe('two devices', () => {
  const ONE = [
    {
      name: 'Electricity',
      service: 'Electricity',
      number: bare(NUMBER),
      bills: ['june.pdf', 'may.pdf'],
    },
  ];

  /** Holds the nth of the requests that count, until it is released. */
  const gate = (n: number, counts: (r: Request) => boolean) => {
    const state = { count: 0, isArmed: false, isReached: false };
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const before = async (r: Request) => {
      if (!state.isArmed || !counts(r) || (state.count += 1) !== n) return;
      state.isReached = true;
      await held;
    };
    return { state, release, before };
  };
  const track = (work: Promise<unknown>) => {
    const state = { isDone: false, work };
    void work.finally(() => (state.isDone = true)).catch(() => {});
    return state;
  };
  const until = async (isOver: () => boolean) => {
    for (let i = 0; i < 400 && !isOver(); i += 1)
      await (i < 200 ? settle(1) : w.clock.advance(100));
  };

  // The first is about to write its account when the second starts, which gets to any point before
  // the first goes on.
  it.each([
    ['with the number', bill(), bill('99-1234-5678')],
    ['of which one has no number', bill(), bill(null)],
  ])(
    'that file two bills of one new account at once leave one: %s',
    async (_, mine, theirs) => {
      let n = 0;
      let isWhole = false;
      while (!isWhole) {
        n += 1;
        await start();
        const { recordId } = pageOf();
        const first = gate(1, ({ method, url }) => method === 'PATCH' && url.includes(recordId));
        const second = gate(n, ({ url }) => url.includes('/drive/v3/'));
        const one = await w.open(sam, ref, { before: first.before });
        const two = await w.open(sam, ref, { before: second.before });
        first.state.isArmed = true;
        second.state.isArmed = true;

        const a = track(file('may.pdf', mine, one));
        await until(() => first.state.isReached);
        expect(first.state.isReached).toBe(true);
        const b = track(file('june.pdf', theirs, two));
        await until(() => second.state.isReached || b.isDone);
        isWhole = b.isDone;
        first.release();
        await until(() => a.isDone);
        second.release();
        await w.clock.advance(60_000);
        await Promise.all([a.work, b.work]);
        await w.clock.advance(120_000);

        const late = await w.open(sam, ref);
        await late.feed.rebuild();
        // What the job does on the devices that are open.
        await joinAccounts(late, never);
        const shown = shownOn('kent', late).map((account) => ({
          ...account,
          number: bare(account.number),
        }));
        expect(shown, `request ${n}`).toEqual(ONE);
      }
      expect(n).toBeGreaterThan(15);
    },
    SLOW,
  );

  it(
    'lose no bill that is on its way to the account that goes',
    async () => {
      let n = 0;
      let isWhole = false;
      while (!isWhole) {
        await start();
        const { recordId } = pageOf();
        const [first, joining] = [
          gate(1, ({ method, url }) => method === 'PATCH' && url.includes(recordId)),
          gate(n + 1, ({ url }) => url.includes('/drive/v3/')),
        ];
        const moving = gate(1, ({ url }) => url.includes('addParents'));
        const one = await w.open(sam, ref, { before: first.before });
        const two = await w.open(sam, ref, { before: moving.before });
        first.state.isArmed = true;
        moving.state.isArmed = true;
        const a = track(file('may.pdf', bill(), one));
        await until(() => first.state.isReached);
        const b = track(file('june.pdf', bill(), two));
        await until(() => moving.state.isReached);
        first.release();
        await until(() => a.isDone);

        // The write of the first took the account of the second away, until it is made good.
        await w.clock.advance(120_000);

        const third = await w.open(sam, ref, { before: joining.before });
        const [low, high] = accountsOf(pageOf('kent', third)).toSorted((x, y) =>
          x.id < y.id ? -1 : 1,
        );
        const isMoving = high?.from === fileNamed('june.pdf', third).id;
        if (low && isMoving) {
          n += 1;
          joining.state.isArmed = true;
        }
        const job = track(joinAccounts(third, never));
        await until(() => joining.state.isReached || job.isDone);
        isWhole = isMoving && job.isDone;
        moving.release();
        await until(() => b.isDone);
        joining.release();
        await w.clock.advance(60_000);
        await Promise.all([a.work, b.work, job.work]);
        await w.clock.advance(120_000);
        const late = await w.open(sam, ref);
        await late.feed.rebuild();
        expect(shownOn('kent', late), `request ${n}`).toMatchObject([
          { bills: ['june.pdf', 'may.pdf'] },
        ]);
      }
      expect(n).toBeGreaterThan(5);
    },
    SLOW,
  );

  it('keep an account that somebody made by hand meanwhile', async () => {
    const other = await w.open(sam, ref);
    await known('mill', { number: NUMBER }, other);
    await file('may.pdf', bill());
    expect(shownOn()).toEqual([
      { name: 'Mill Lane', service: 'Electricity', number: NUMBER, bills: ['may.pdf'] },
    ]);
  });

  it('do not join what somebody wants apart', async () => {
    await file('may.pdf', bill());
    await file('june.pdf', ofBill({ isApart: true, name: 'The cabin' }));
    await joinAccounts(v, never);
    expect(shownOn()).toMatchObject([
      { name: 'Electricity', number: NUMBER, bills: ['may.pdf'] },
      { name: 'The cabin', number: NUMBER, bills: ['june.pdf'] },
    ]);
  });

  it('do not join what somebody has edited', async () => {
    await madeFrom('may.pdf', 'a');
    await madeFrom('june.pdf', 'b');
    await saveAccount(v, 'kent', 'b', { name: 'b', serviceType: 'Electricity', notes: 'Mine' });
    await joinAccounts(v, never);
    expect(shownOn()).toMatchObject([
      { name: 'a', bills: ['may.pdf'] },
      { name: 'b', bills: ['june.pdf'] },
    ]);
  });

  it('keep the service that only one of the accounts had', async () => {
    await madeFrom('may.pdf', 'a', { serviceType: '' });
    await madeFrom('june.pdf', 'b');
    await joinAccounts(v, never);
    expect(shownOn()).toEqual([
      { name: 'a', service: 'Electricity', number: NUMBER, bills: ['june.pdf', 'may.pdf'] },
    ]);
  });
});

it('is finished once, wherever filing stopped', { timeout: SLOW }, async () => {
  const run = { n: 0, isWhole: false };
  while (!run.isWhole) {
    run.n += 1;
    await start();
    const { state, ...dying } = w.dying(run.n, true);
    state.armed = false;
    const device = await w.open(sam, ref, dying);
    const { id } = fileNamed('may.pdf', device);
    state.armed = true;
    void file('may.pdf', bill(), device).then(
      () => (run.isWhole = !state.dead),
      () => {},
    );
    while (!state.dead && !run.isWhole) await settle(1);
    device.feed.stop();

    const stored = [...w.google.files.values()].find(({ name }) => name === `${id}.json`);
    const isDecided = new TextDecoder().decode(stored?.content).includes('"accepted"');
    v = await w.open(sam, ref);
    if (isDecided) await finishAccepts(v, never);
    else await file('may.pdf', bill());
    await v.docs.flush();
    const other = await w.open(sam, ref);
    await other.feed.rebuild();
    expect(shownOn('kent', other), `after request ${run.n}`).toMatchObject([
      { name: 'Electricity', number: NUMBER, bills: ['may.pdf'] },
    ]);
    expect(w.tree('Rivers/Contacts/Kent Energy')).toHaveLength(4);
  }
  expect(run.n).toBeGreaterThan(15);
});

describe('an account that somebody removed or changed since it was decided', () => {
  const decide = async (said: Decision) => {
    const fileId = fileNamed('may.pdf').id;
    const extractionId = await editExtraction(v, fileId, () => {});
    const plan = await buildPlan(v, { fileId, extractionId }, { ...said, name: 'may.pdf' });
    await editExtraction(v, fileId, (e) => e.set(['accepted'], plan as never));
    await w.clock.advance(1000);
    return plan;
  };

  it('stays away', async () => {
    await known('mill', { name: 'Mill Lane', serviceType: 'Electricity', notes: '' });
    await decide(ofBill({ id: 'mill', number: null }));
    await removeAccount(v, 'kent', 'mill');
    await finishAccepts(v, never);
    expect(shownOn()).toEqual([]);
    expect(fileNamed('may.pdf')).toMatchObject({ pageId: 'kent', folderId: null });
  });

  it('gives way to another one with the number', async () => {
    await known('mill', { name: 'Mill', serviceType: '', notes: '' });
    await decide(ofBill({ id: 'mill' }));
    await removeAccount(v, 'kent', 'mill');
    await known('new', { name: 'New', serviceType: '', notes: '', number: NUMBER });
    await finishAccepts(v, never);
    expect(shownOn()).toMatchObject([{ name: 'New', bills: ['may.pdf'] }]);
  });

  it('stays away also when the bill had made it before filing stopped', async () => {
    const { account } = await decide(bill());
    await known(account?.id ?? '');
    await removeAccount(v, 'kent', account?.id ?? '');
    await finishAccepts(v, never);
    expect(shownOn()).toEqual([]);
    expect(fileNamed('may.pdf')).toMatchObject({ pageId: 'kent', folderId: null });
  });

  it('gets no number back that somebody has cleared since', async () => {
    await known('mill', { serviceType: 'Electricity', number: '1' });
    await decide(ofBill({ id: 'mill' }));
    await saveAccount(v, 'kent', 'mill', { name: 'Mill', serviceType: '', notes: '', number: '' });
    await finishAccepts(v, never);
    expect(shownOn()).toMatchObject([{ service: '', number: 'empty', bills: ['may.pdf'] }]);
  });
});

/** Everything on Drive, and what is still on its way there. */
async function allText(): Promise<string> {
  const stored = [...w.google.files.values()].map(({ content }) =>
    new TextDecoder().decode(content),
  );
  const names = [...w.google.files.values()].map(({ name }) => name);
  return [...stored, ...names, JSON.stringify(await v.app.cache.events(v.id))].join('\n');
}

it('the activity says that accounts have changed, and no number', async () => {
  await accepted('may.pdf');
  const events = (await v.app.cache.events(v.id)) as ActivityEvent[];
  await w.clock.advance(120_000);
  const lines = (await allText())
    .split('\n')
    .filter((line) => line.includes('"type":"inbox.accept"'));
  expect(lines).toHaveLength(1);
  const all = [...events.map((event) => JSON.stringify(event)), ...lines];
  expect(all.some((line) => line.includes('"accountNumbers"'))).toBe(true);
  expect(all.filter((line) => line.includes('1234'))).toEqual([]);
  // Nor does what is searched and shown openly about the document.
  expect(JSON.stringify(live(pageOf().doc.files))).not.toContain('1234');
});

describe('with locked fields', () => {
  const lock = async () => {
    const [vaultDoc] = v.model.items('vaultdoc');
    await v.docs.edit({ fileId: vaultDoc?.id ?? '' }, (e) => e.set(['locks'], { v: 1, kid: 'k1' }));
  };

  it('the number is sealed in the plan and in the account', async () => {
    await lock();
    fieldLock.value = testFieldLock();
    await accepted('may.pdf');
    await w.clock.advance(120_000);
    expect(await allText()).not.toContain(NUMBER);
    await openSealed(pageOf());
    expect(shownOn()).toMatchObject([{ number: NUMBER, bills: ['may.pdf'] }]);
    await accepted('june.pdf');
    expect(shownOn()).toMatchObject([{ number: NUMBER, bills: ['june.pdf', 'may.pdf'] }]);
  });

  it('accounts are not joined by a device that cannot compare their numbers', async () => {
    await lock();
    fieldLock.value = testFieldLock();
    await madeFrom('may.pdf', 'a', { number: '' });
    await madeFrom('june.pdf', 'b');
    fieldLock.value = null;
    await joinAccounts(v, never);
    expect(shownOn().map(({ name }) => name)).toEqual(['a', 'b']);
    fieldLock.value = testFieldLock();
    await joinAccounts(v, never);
    expect(shownOn()).toMatchObject([{ number: NUMBER, bills: ['june.pdf', 'may.pdf'] }]);
  });

  it('a device that cannot read the number leaves the choice to the person', async () => {
    await lock();
    fieldLock.value = testFieldLock();
    await accepted('may.pdf');
    fieldLock.value = null;
    const { decision: said, shown } = await review('june.pdf');
    expect(shown.account).toMatchObject({ choice: null });
    expect(said).toBeNull();
    // Found, but sealed for this device.
    const e = { k: 'k1', n: '1', c: 'x' };
    const s = suggestion({
      docType: 'contacts.bill',
      pageType: 'contacts.company',
      fields: [field('accountNumber', null, { sensitive: true, quote: null, e })],
    });
    const waiting = fileNamed('june.pdf');
    const draft = { ...startDraft(v, waiting, s, titled), target: 'kent' };
    const sealed = shownFor(v, draft, s, s.fields, titled);
    expect(sealed.sealed.map(({ key }) => key)).toEqual(['accountNumber']);
    expect(sealed.account?.choice).toBeNull();
    const id = accountsOf(pageOf())[0]?.id ?? '';
    const chosen = shownFor(v, { ...draft, account: id }, s, s.fields, titled);
    const without = decisionOf(waiting, { ...draft, account: id }, chosen, s);
    expect(without?.account).toEqual({
      id,
      name: expect.any(String),
      serviceType: '',
      number: null,
      isApart: false,
    });
    if (without) await file('june.pdf', without);
    expect(shownOn()).toMatchObject([{ number: 'locked', bills: ['june.pdf', 'may.pdf'] }]);
  });
});

describe('as a member', () => {
  const openAs = async (as: SeedRole) => {
    w = world();
    const bob = w.person('bob');
    const shared = await seedVault(w.google, bob, HOUSEHOLD, { as });
    return { bob, shared, at: await w.open(bob, shared) };
  };

  it('with full access files bills by account', async () => {
    const { at } = await openAs('full');
    await file('may.pdf', bill(), at);
    expect(shownOn('kent', at)).toMatchObject([{ number: NUMBER, bills: ['may.pdf'] }]);
  });

  it.each(['partial-edit', 'partial-view'] as const)(
    '%s sees the account that an owner has filed a bill into, and files none',
    async (as) => {
      const { at, bob, shared } = await openAs(as);
      const owner = await w.open(w.google.user('owner@example.com'), { ...shared, role: 'owner' });
      const { id } = fileNamed('may.pdf', owner);
      expect(at.model.files.value.has(id)).toBe(false);
      const before = w.tree();
      expect(await accept(at, id, bill())).toBeNull();
      expect(w.tree()).toEqual(before);
      await file('may.pdf', bill(), owner);
      await w.clock.advance(120_000);
      await w.pickAll(bob);
      await at.feed.rebuild();
      expect(shownOn('kent', at)).toMatchObject([{ number: NUMBER, bills: ['may.pdf'] }]);
      expect(pageOf('kent', at).can.canEdit).toBe(as === 'partial-edit');
    },
  );

  const withOwner = async (as: SeedRole) => {
    const { shared, ...member } = await openAs(as);
    const owner = await w.open(w.google.user('owner@example.com'), { ...shared, role: 'owner' });
    const pick = async () => {
      await w.pickAll(member.bob);
      await member.at.feed.rebuild();
    };
    /** Everything is on Drive, and every device has seen what it can. */
    const sync = async () => {
      await w.clock.advance(120_000);
      for (const one of [owner, member.at]) await one.feed.rebuild();
    };
    return { ...member, owner, pick, sync };
  };

  it.each(['full', 'partial-edit', 'partial-view'] as const)(
    '%s joins accounts only with all of their bills in view, and with the right to',
    async (as) => {
      const { at, owner, pick, sync } = await withOwner(as);
      await madeFrom('may.pdf', 'a', {}, owner);
      await madeFrom('june.pdf', 'b', {}, owner);
      await sync();
      const two = shownOn('kent', owner);
      expect(two).toHaveLength(2);
      expect(shownOn('kent', at)).toMatchObject([{ bills: [] }, { bills: [] }]);
      await joinAccounts(at, never);
      await sync();
      expect(shownOn('kent', owner)).toEqual(two);

      await pick();
      await joinAccounts(at, never);
      await sync();
      const one = [{ name: 'a', bills: ['june.pdf', 'may.pdf'] }];
      expect(shownOn('kent', owner)).toMatchObject(as === 'partial-view' ? two : one);
    },
  );

  it('puts a bill on the record when the folder of its account is out of reach', async () => {
    const { at, owner, pick, sync } = await withOwner('full');
    await file('may.pdf', bill(), owner);
    await sync();
    const [account] = accountsOf(pageOf('kent', at));
    await file('june.pdf', bill(), at);
    // Nor does an edit take the account away from its bills.
    if (!account) throw new Error('no account');
    const { id, name, serviceType } = account;
    await saveAccount(at, 'kent', id, { name, serviceType, notes: 'Paperless' });
    await sync();
    await pick();
    expect(accountsOf(pageOf('kent', at))).toMatchObject([
      { folderId: account.folderId, notes: 'Paperless' },
    ]);
    for (const one of [owner, at]) {
      expect(shownOn('kent', one)).toMatchObject([{ number: NUMBER, bills: ['may.pdf'] }]);
    }
    expect(fileNamed('june.pdf', at)).toMatchObject({ pageId: 'kent', folderId: null });
    expect(w.tree('Rivers/Contacts/Kent Energy')).toHaveLength(5);
  });

  it('makes a new folder for an account whose folder somebody has deleted for good', async () => {
    const { at, sync } = await withOwner('full');
    await file('may.pdf', bill(), at);
    const [account] = accountsOf(pageOf('kent', at));
    await trashFolder(at, account?.folderId ?? '');
    await at.app.drive.delete(account?.folderId ?? '');
    await sync();
    await file('june.pdf', bill(), at);
    expect(shownOn('kent', at)).toMatchObject([{ bills: ['june.pdf'] }]);
  });

  it('leaves an account behind that has a bill of somebody else', async () => {
    const { at, owner, sync } = await withOwner('full');
    await file('may.pdf', bill(), at);
    await w.clock.advance(120_000);
    await w.pickAll(w.google.user('owner@example.com'));
    await owner.feed.rebuild();
    const folderId = accountsOf(pageOf('kent', owner))[0]?.folderId ?? '';
    const july = new File(['july'], 'july.pdf');
    await uploadTo(owner, { to: 'page', pageId: 'kent', folderId }, july, { source: 'upload' });
    await sync();
    expect(shownOn('kent', at)).toMatchObject([{ bills: ['may.pdf'] }]);
    await editExtraction(at, fileNamed('may.pdf', at).id, () => {});
    const place = { to: 'page', pageId: 'other' } as const;
    await file('may.pdf', { ...bill(), place, leave: 'kent' }, at);
    await sync();
    expect(shownOn('kent', owner)).toMatchObject([{ number: NUMBER, bills: ['july.pdf'] }]);
  });
});
