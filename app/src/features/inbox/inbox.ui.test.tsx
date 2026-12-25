import { signal } from '@preact/signals';
import type { ComponentChild } from 'preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import { fakeProvider } from '../../ai/testing/fakeProvider.ts';
import { activeProvider } from '../../ai/types.ts';
import { AppContext } from '../../app.ts';
import { accept } from '../../inbox/accept.ts';
import type { Extraction } from '../../inbox/extraction.ts';
import { dropExtractions } from '../../inbox/extraction.ts';
import { readAgain } from '../../inbox/read.ts';
import { LEFT_OUT } from '../../inbox/plan.ts';
import { replaceScan } from '../../inbox/replace.ts';
import { field, suggestion } from '../../inbox/testing.ts';
import type { Suggestion } from '../../pipeline/types.ts';
import { closeDialogs, DialogHost, openDialog } from '../../shell/dialogs.tsx';
import { route, startRouter } from '../../shell/router.ts';
import { ToastHost } from '../../shell/toasts.tsx';
import { LockedFields } from '../../core/errors.ts';
import { fieldLock, requestUnlock } from '../../vault/fieldLock.ts';
import type { FieldLock } from '../../vault/fieldLock.ts';
import type { ExtractionDoc } from '../../vault/formats.ts';
import { findDuplicateOf, moveFile, trashFile } from '../../vault/ops/files.ts';
import { filesVault } from '../../vault/ops/files.testing.ts';
import feature from './feature.ts';
import Inbox from './Inbox.tsx';
import Review from './Review.tsx';
import SettingsPanel from './SettingsPanel.tsx';

const found = await vi.hoisted(async () => {
  const { signal: signalOf } = await import('@preact/signals');
  return signalOf(new Map<string, unknown>());
});

vi.mock('../../inbox/accept.ts', async (original) => ({
  ...(await original<object>()),
  accept: vi.fn(async () => 'volvo'),
}));
vi.mock('../../inbox/read.ts', () => ({ readAgain: vi.fn(async () => {}) }));
vi.mock('../../inbox/replace.ts', () => ({ replaceScan: vi.fn(async () => {}) }));
vi.mock('../../inbox/extraction.ts', async (original) => ({
  ...(await original<object>()),
  dropExtractions: vi.fn(async () => {}),
  extractionOf: (_: unknown, id: string) => found.value.get(id),
  extractionsOf: () => found.value,
}));
vi.mock('../../vault/ops/files.ts', () => ({
  findDuplicateOf: vi.fn(() => null),
  moveFile: vi.fn(async () => {}),
  trashFile: vi.fn(async () => {}),
}));

const T = '2027-01-05T00:00:00.000Z';
const register = <V,>(v: V, t = T) => ({ v, t, by: 'ann' });

function read(
  id: string,
  said: Partial<Suggestion> | null,
  o: { status?: 'reading' | 'ready' | 'failed'; error?: string; at?: string } = {},
): void {
  const doc = {
    status: register(o.status ?? 'ready'),
    ...(said && { suggestion: register(suggestion(said), o.at) }),
    ...(o.error && { error: register(o.error) }),
  } as Partial<ExtractionDoc>;
  found.value = new Map([...found.value, [id, { id: `x-${id}`, doc } satisfies Extraction]]);
}

const CAR: Partial<Suggestion> = {
  docType: 'insurance.policy',
  pageType: 'insurance.vehicle',
  types: [{ id: 'insurance.policy', score: 1 }],
  title: 'Car policy 2027',
  fields: [
    field('policyNumber', 'HM-7731902', { sensitive: true }),
    field('renewalDate', '2028-03-11', { warning: 'ambiguous-date', quote: '11/03/2028' }),
  ],
  connections: ['sam'],
  institution: 'Harbour Mutual',
};

function household() {
  return filesVault({
    pages: [
      { id: 'sam', type: 'family.person', title: 'Sam Rivers' },
      {
        id: 'volvo',
        type: 'insurance.vehicle',
        title: 'Volvo V60',
        folders: [{ id: 'claims', name: 'Claims' }],
      },
      { id: 'fiat', type: 'insurance.vehicle', title: 'Fiat Panda' },
    ],
    files: [
      { id: 'policy', name: 'Policy.pdf' },
      { id: 'photo', name: 'IMG_2041.jpg' },
      { id: 'bill', name: 'Bill.pdf' },
      { id: 'filed', name: 'Filed.pdf', dest: { to: 'page', pageId: 'volvo' } },
    ],
  });
}

let stopRouter = () => {};
beforeEach(() => {
  history.replaceState(null, '', '#/inbox');
  stopRouter = startRouter(feature.routes ?? []);
  found.value = new Map();
  vi.clearAllMocks();
  vi.mocked(findDuplicateOf).mockReturnValue(null);
  vi.mocked(trashFile).mockResolvedValue();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  fieldLock.value = null;
  requestUnlock.value = null;
  closeDialogs();
  stopRouter();
});

function show({ app }: ReturnType<typeof household>, screen: ComponentChild) {
  const jobs = signal({ request: vi.fn(async () => {}) });
  Object.assign(app, { jobs });
  mount(
    <AppContext.Provider value={app}>
      {screen}
      <DialogHost />
      <ToastHost />
    </AppContext.Provider>,
  );
  return jobs.value.request;
}
const review = (id: string) => show(household(), <Review params={{ fileId: id }} />);
const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true });
const pick = async (label: string, option: string) => {
  // By keyboard, because the footer that stays in view may be over the place to click.
  await userEvent.fill(page.getByRole('combobox', { name: label }), option);
  await userEvent.keyboard('{Enter}');
};

describe('the list', () => {
  it('says for each item what it is and where it belongs', async () => {
    read('policy', CAR);
    read('photo', { types: [] });
    read('bill', null, { status: 'reading' });
    show(household(), <Inbox />);
    await expect
      .element(
        page.getByText('Policy document for a new record, “Vehicle insurance, Harbour Mutual”'),
      )
      .toBeVisible();
    await expect.element(page.getByText('No suggestion')).toBeVisible();
    await expect.element(page.getByText('Reading…')).toBeVisible();
    // A date to check keeps the policy from being filed with one click.
    await expect.element(button('File Policy.pdf as suggested')).not.toBeInTheDocument();
    await expectAccessible();
  });

  it('says which documents could not be read, whatever their name suggests', async () => {
    const guess = { types: [{ id: 'passwords.recovery', score: 0.4 }] };
    read('policy', guess, { status: 'failed', error: 'password' });
    read('photo', { types: [] }, { status: 'failed', error: 'broken' });
    read('bill', { types: [] }, { status: 'failed', error: 'unavailable' });
    show(household(), <Inbox />);
    const row = (name: string) => page.getByRole('listitem').filter({ hasText: name });
    await expect.element(row('Policy.pdf').getByText('Protected with a password')).toBeVisible();
    await expect.element(row('IMG_2041.jpg').getByText('Could not be read')).toBeVisible();
    await expect
      .element(row('Bill.pdf').getByText('Not read yet, check your connection'))
      .toBeVisible();
    await expectAccessible();
  });

  it('files the clear ones of a selection', async () => {
    read('policy', { ...CAR, fields: [] });
    show(household(), <Inbox />);
    await userEvent.click(page.getByRole('checkbox', { name: 'Select all' }));
    await expect.element(page.getByText('3 selected')).toBeVisible();
    await expectAccessible();
    await userEvent.click(button('File 1 as suggested'));
    await expect.poll(() => vi.mocked(accept).mock.calls.length).toBe(1);
    expect(vi.mocked(accept).mock.calls[0]?.slice(1)).toMatchObject([
      'policy',
      {
        place: { create: { type: 'insurance.vehicle' }, slot: 'policy' },
        company: 'Harbour Mutual',
      },
    ]);
    // The button is gone.
    await expect.element(page.getByRole('checkbox', { name: 'Select all' })).toHaveFocus();
  });

  it('leaves the focus on what is there to do once the last one is gone', async () => {
    const at = household();
    const files = signal(at.v.model.files.value);
    Object.assign(at.v, { model: { ...at.v.model, files } });
    vi.mocked(trashFile).mockImplementation(async (_, fileId) => {
      files.value = new Map([...files.value].filter(([id]) => id !== fileId));
    });
    show(at, <Inbox />);
    await userEvent.click(page.getByRole('checkbox', { name: 'Select all' }));
    await userEvent.click(button('Delete'));
    await userEvent.click(page.getByRole('dialog').getByRole('button', { name: 'Delete' }));
    await expect.element(page.getByText('3 documents deleted.')).toBeVisible();
    await expect.element(page.getByRole('link', { name: 'Add documents' })).toHaveFocus();
  });

  it('deletes and moves many, and says what did not work', async () => {
    show(household(), <Inbox />);
    await userEvent.click(page.getByRole('checkbox', { name: 'Select all' }));
    vi.mocked(trashFile).mockRejectedValueOnce(new Error('no'));
    await userEvent.click(button('Delete'));
    await userEvent.click(page.getByRole('dialog').getByRole('button', { name: 'Delete' }));
    await expect.element(page.getByText('2 documents deleted.')).toBeVisible();
    await expect
      .element(page.getByText('1 document could not be changed. Try again.'))
      .toBeVisible();
    expect(trashFile).toHaveBeenCalledTimes(3);

    await userEvent.click(page.getByRole('checkbox', { name: 'Select Bill.pdf' }));
    await userEvent.click(button('Move…'));
    await userEvent.click(page.getByRole('dialog').getByRole('button', { name: 'Move' }));
    await expect.element(page.getByText('Choose a record.')).toBeVisible();
    await pick('Move to', 'Volvo V60');
    await page.getByRole('combobox', { name: 'Folder' }).selectOptions('Claims');
    await expectAccessible();
    await userEvent.click(page.getByRole('dialog').getByRole('button', { name: 'Move' }));
    await expect.element(page.getByText('1 document moved to Volvo V60.')).toBeVisible();
    expect(vi.mocked(moveFile).mock.calls[0]?.slice(1)).toEqual([
      'bill',
      { to: 'page', pageId: 'volvo', folderId: 'claims' },
    ]);
  });

  it('offers to delete what is filed already', async () => {
    const at = household();
    vi.mocked(findDuplicateOf).mockImplementation((v, id) =>
      id === 'bill' ? (v.model.files.value.get('filed') ?? null) : null,
    );
    show(at, <Inbox />);
    await expect.element(page.getByText('Already filed in Volvo V60')).toBeVisible();
    await expect.element(page.getByRole('link', { name: 'File anyway: Bill.pdf' })).toBeVisible();
    await expectAccessible();
    await userEvent.click(button('Delete Bill.pdf'));
    await expect.element(page.getByText('1 document deleted.')).toBeVisible();
  });

  it('says what the Inbox is for when it is empty', async () => {
    show(filesVault({}), <Inbox />);
    await expect.element(page.getByText('Your Inbox is empty')).toBeVisible();
    await expectAccessible();
  });
});

describe('the review', () => {
  it('files with what was corrected, and without what is not wanted', async () => {
    read('policy', CAR);
    review('policy');
    await expect.element(page.getByRole('heading', { name: 'Policy.pdf' })).toBeVisible();
    await expect
      .element(page.getByRole('link', { name: 'Inbox', exact: true }))
      .toHaveAttribute('href', '#/inbox');
    await expect.element(page.getByText(/^This date can be read in two ways/)).toBeVisible();
    await expect.element(page.getByText('11/03/2028', { exact: false })).toBeVisible();
    await expectAccessible();
    await userEvent.fill(page.getByLabelText('Renewal date'), '2028-04-01');
    await expect
      .element(page.getByRole('checkbox', { name: 'Policy renewal on Apr 1, 2028' }))
      .toBeChecked();
    await userEvent.click(page.getByRole('checkbox', { name: 'Connect to Sam Rivers' }));
    await userEvent.click(button('File'));
    await expect.poll(() => vi.mocked(accept).mock.calls.length).toBe(1);
    expect(vi.mocked(accept).mock.calls[0]?.[2]).toMatchObject({
      name: 'Car policy 2027.pdf',
      fields: [{ key: 'policyNumber' }, { key: 'renewalDate', value: '2028-04-01' }],
      reminders: [{ ruleId: 'renewal', due: '2028-04-01' }],
      connections: [],
      company: 'Harbour Mutual',
    });
    await expect.poll(() => route.value.path).toBe('/inbox');
    await expect.element(page.getByText('Policy.pdf is in Volvo V60.')).toBeVisible();
  });

  it('moves the focus together with what it says, so that nothing typed after it goes astray', async () => {
    read('photo', { types: [] });
    review('photo');
    await expect.element(button('File')).toBeVisible();
    let focused: Element | null = null;
    const saying = new MutationObserver(() => {
      if (document.body.textContent.includes('Choose where this document belongs.')) {
        focused ??= document.activeElement;
      }
    });
    saying.observe(document.body, { childList: true, subtree: true });
    await userEvent.click(button('File'));
    await expect.poll(() => focused).not.toBeNull();
    saying.disconnect();
    expect(focused).toBe(page.getByRole('combobox', { name: 'Record' }).element());
    // The next attempt does the same, though nothing new is said.
    await userEvent.click(page.getByLabelText('Name of the document'));
    await userEvent.click(button('File'));
    await expect.element(page.getByRole('combobox', { name: 'Record' })).toHaveFocus();
  });

  it('asks what a document is when several types fit', async () => {
    read('photo', {
      docType: 'insurance.policy',
      pageType: 'insurance.vehicle',
      types: [
        { id: 'insurance.policy', score: 0.6 },
        { id: 'family.passport', score: 0.5 },
      ],
    });
    review('photo');
    await userEvent.click(button('File'));
    await expect.element(page.getByText('Choose where this document belongs.')).toBeVisible();
    await expect.element(page.getByText(/^Something is missing/)).toBeVisible();
    expect(accept).not.toHaveBeenCalled();
    await expectAccessible();
    await userEvent.click(page.getByRole('radio', { name: 'Passport' }));
    await userEvent.fill(page.getByLabelText('Name of the new record'), 'Kim Rivers');
    await userEvent.click(button('File'));
    await expect
      .poll(() => vi.mocked(accept).mock.calls[0]?.[2])
      .toMatchObject({
        docType: 'family.passport',
        place: { create: { type: 'family.person', title: 'Kim Rivers' } },
      });
  });

  it('lets a person file by hand what nobody recognizes', async () => {
    read('photo', { types: [] });
    review('photo');
    await expect.element(page.getByText(/^Deedbox does not recognize/)).toBeVisible();
    await pick('Document type', 'Policy document');
    await pick('Record', 'Volvo V60');
    await page.getByRole('combobox', { name: 'Folder' }).selectOptions('Claims');
    await pick('Add another detail', 'Renewal date');
    await userEvent.fill(page.getByLabelText('Renewal date'), '2028-04-01');
    await userEvent.click(button('File'));
    await expect
      .poll(() => vi.mocked(accept).mock.calls[0]?.[2])
      .toMatchObject({
        place: { to: 'page', pageId: 'volvo', folderId: 'claims' },
        fields: [{ key: 'renewalDate', value: '2028-04-01' }],
      });
  });

  it('need not be waited for', async () => {
    read('bill', null, { status: 'reading' });
    review('bill');
    await expect.element(page.getByText(/^Deedbox is reading/)).toBeVisible();
    await expectAccessible();
    await userEvent.click(button('File it by hand now'));
    await expect.element(page.getByLabelText('Name of the document')).toHaveValue('Bill');
  });

  it.each<[string, Parameters<typeof read>]>([
    [
      'the household locks its sensitive fields',
      [
        'policy',
        { ...CAR, fields: [field('policyNumber', null, { e: { k: 'k', n: 'n', c: 'c' } })] },
        { at: '2027-01-05T00:00:00.001Z' },
      ],
    ],
    ['another device reads it again', ['policy', CAR, { status: 'reading' }]],
  ])('keeps what somebody has typed when %s', async (_, change) => {
    read('policy', CAR);
    review('policy');
    const name = page.getByLabelText('Name of the document');
    await userEvent.fill(name, 'Our car');
    read(...change);
    // Long enough to open the fields and to draw the form anew.
    await new Promise((resolve) => setTimeout(resolve, 100));
    await expect.element(name).toHaveValue('Our car');
  });

  it('shows what was read last when nobody has typed anything', async () => {
    read('policy', CAR);
    review('policy');
    const name = page.getByLabelText('Name of the document');
    await expect.element(name).toHaveValue('Car policy 2027');
    read('policy', { ...CAR, title: 'Car policy 2028' }, { at: '2027-01-06T00:00:00.000Z' });
    await expect.element(name).toHaveValue('Car policy 2028');
  });

  it.each([
    ['password', 'This file is protected with a password'],
    ['unavailable', 'could not be loaded'],
    ['broken', 'This file is damaged'],
    ['refused', 'Google Drive does not hand this file out'],
    ['interrupted', 'Deedbox was closed each time it read this document'],
  ])('says why it could not read a file (%s), and reads it again', async (error, text) => {
    read('bill', { types: [] }, { status: 'failed', error });
    review('bill');
    await expect.element(page.getByText(text, { exact: false })).toBeVisible();
    await userEvent.click(button('Read again'));
    expect(vi.mocked(readAgain).mock.calls[0]?.[1]).toBe('bill');
  });

  it('says when the AI service did not help', async () => {
    read('policy', CAR, { error: 'ai:rate' });
    review('policy');
    await expect.element(page.getByText(/^The AI service could not read/)).toBeVisible();
  });

  describe('in a household that locks its sensitive details', () => {
    const SEALED = { k: 'k1', n: 'n', c: 'HM-7731902' };
    const key: FieldLock = {
      kid: 'k1',
      seal: async () => SEALED,
      open: async (_scope, _key, sealed) => ({ value: sealed.c, quote: null }),
    };
    const unlocked = async () => {
      fieldLock.value = key;
      return true;
    };
    const reviewLocked = () => {
      const at = household();
      Object.assign(at.v, { model: { ...at.v.model, locked: signal(true) } });
      show(at, <Review params={{ fileId: 'policy' }} />);
    };
    const withField = (...of: Parameters<typeof field>) => ({ ...CAR, fields: [field(...of)] });
    const number = page.getByLabelText('Policy number', { exact: true });
    const accepted = () => vi.mocked(accept).mock.calls.map(([, , decision]) => decision.fields);

    it('unlocks what was found, to check and file it', async () => {
      requestUnlock.value = unlocked;
      read('policy', withField('policyNumber', null, { sensitive: true, e: SEALED }));
      reviewLocked();
      await expect.element(page.getByText(/^Policy number: found in the document/)).toBeVisible();
      await expectAccessible();
      await userEvent.click(button('Unlock'));
      await userEvent.click(button('Show Policy number'));
      await expect.element(page.getByText('HM-7731902')).toBeVisible();
      await expect.element(page.getByText(/found in the document/)).not.toBeInTheDocument();
      await userEvent.click(button('File'));
      await expect
        .poll(accepted)
        .toMatchObject([[{ key: 'policyNumber', value: 'HM-7731902', sensitive: true }]]);
    });

    it('reads again what is sealed with a key that is gone', async () => {
      fieldLock.value = { ...key, open: () => Promise.reject(new Error('gone')) };
      read('policy', withField('policyNumber', null, { sensitive: true, e: SEALED }));
      reviewLocked();
      const banner = page.getByRole('status').filter({ hasText: 'a key that this device' });
      await userEvent.click(banner.getByRole('button', { name: 'Read again' }));
      expect(readAgain).toHaveBeenCalledTimes(1);
    });

    it('unlocks and then reads again what was left out', async () => {
      requestUnlock.value = unlocked;
      read('policy', withField('policyNumber', null, { sensitive: true, warning: LEFT_OUT }));
      reviewLocked();
      const banner = page.getByRole('status').filter({ hasText: 'Policy number: left out' });
      await expect.element(banner).toBeVisible();
      await expectAccessible();
      await userEvent.click(banner.getByRole('button', { name: 'Unlock' }));
      await userEvent.click(banner.getByRole('button', { name: 'Read again' }));
      expect(readAgain).toHaveBeenCalledTimes(1);
    });

    it('asks to unlock before it files what somebody typed, and keeps that otherwise', async () => {
      const unlock = vi.fn(async () => false);
      requestUnlock.value = unlock;
      read('policy', { ...CAR, fields: [] });
      reviewLocked();
      await pick('Add another detail', 'Policy number');
      await userEvent.fill(number, 'HM-1');
      await userEvent.click(button('File'));
      expect(unlock).toHaveBeenCalledTimes(1);
      await expect.element(button('File')).toBeEnabled();
      await expect.element(number).toHaveValue('HM-1');
      expect(accept).not.toHaveBeenCalled();

      // The key can go between the question and the writing.
      vi.mocked(accept).mockRejectedValueOnce(new LockedFields());
      unlock.mockImplementation(unlocked);
      await userEvent.click(button('File'));
      await expect
        .element(page.getByText('Unlock the locked details to file what you typed there.'))
        .toBeVisible();
      await expect.element(number).toHaveValue('HM-1');
      await userEvent.click(button('File'));
      await expect.poll(accepted).toHaveLength(2);
      expect(accepted()[1]).toMatchObject([{ key: 'policyNumber', value: 'HM-1' }]);
    });

    it('does not file what unlocking shows for the first time', async () => {
      requestUnlock.value = unlocked;
      read('policy', withField('policyNumber', null, { sensitive: true, e: SEALED }));
      reviewLocked();
      await pick('Add another detail', 'Policy number');
      await userEvent.fill(number, 'HM-1');
      await userEvent.click(button('File'));
      await expect.element(button('Page 1 for Policy number')).toBeVisible();
      expect(accept).not.toHaveBeenCalled();
      await expect.element(number).toHaveValue('HM-1');
      await userEvent.click(button('File'));
      await expect.poll(accepted).toMatchObject([[{ key: 'policyNumber', value: 'HM-1' }]]);
    });
  });

  it('leaves a filed document as it is when nothing is to change', async () => {
    read('filed', CAR);
    review('filed');
    await expect
      .element(page.getByRole('heading', { name: 'Read again: Filed.pdf' }))
      .toBeVisible();
    await expect.element(page.getByRole('combobox', { name: 'Record' })).toHaveValue('Volvo V60');
    await userEvent.click(button('Change nothing'));
    await expect.poll(() => vi.mocked(dropExtractions).mock.calls.length).toBe(1);
    expect(route.value.path).toBe('/f/filed');
  });

  it('gives a filed document to another record, with or without what it had filled in', async () => {
    read('filed', { ...CAR, connections: [] });
    const at = household();
    const volvo = at.v.model.pages.value.get('volvo');
    if (!volvo) throw new Error('no page');
    volvo.doc.fields = { renewalDate: { ...register('2028-03-11'), src: 'filed' } };
    show(at, <Review params={{ fileId: 'filed' }} />);
    const forget = page.getByRole('checkbox', {
      name: 'Take the details that came from this document out of Volvo V60',
    });
    const places = () =>
      vi.mocked(accept).mock.calls.map(([, , { leave, place }]) => ({ leave, place }));
    await expect.element(page.getByRole('combobox', { name: 'Record' })).toHaveValue('Volvo V60');
    await expect.element(forget).not.toBeInTheDocument();
    await pick('Record', 'Fiat Panda');
    await expect.element(forget).toBeChecked();
    await expectAccessible();
    await userEvent.click(button('Save'));
    await expect.poll(places).toMatchObject([{ leave: 'volvo', place: { pageId: 'fiat' } }]);

    await userEvent.click(forget);
    await expect.element(forget).not.toBeChecked();
    await userEvent.click(button('Save'));
    await expect.poll(places).toHaveLength(2);
    expect(places()[1]).toMatchObject({ leave: null, place: { pageId: 'fiat' } });

    await pick('Record', 'Volvo V60');
    await expect.element(forget).not.toBeInTheDocument();
  });

  it('does not offer to finish what this tab is filing', async () => {
    read('policy', { ...CAR, fields: [] });
    vi.mocked(accept).mockImplementationOnce(() => {
      found.value.set('policy', { id: 'x', doc: { accepted: register({}) } });
      return new Promise(() => {});
    });
    review('policy');
    await userEvent.click(button('File'));
    await expect.element(page.getByText('Being filed')).toBeVisible();
    await expect.element(button('Finish filing')).not.toBeInTheDocument();
  });

  it('finishes what somebody has accepted', async () => {
    found.value.set('policy', {
      id: 'x',
      doc: { accepted: register({ page: { id: 'volvo' } }) },
    });
    const request = review('policy');
    await userEvent.click(button('Finish filing'));
    expect(request).toHaveBeenCalledWith('inbox-accept');
  });

  it('says when the document is not here', async () => {
    review('nowhere');
    await expect
      .element(page.getByRole('heading', { name: 'This document is not in the Inbox' }))
      .toBeVisible();
    await expectAccessible();
  });
});

it('puts a new scan in the place of an old one', async () => {
  const at = household();
  show(at, null);
  const file = at.v.model.files.value.get('filed');
  if (!file) throw new Error('no file');
  void openDialog(() => import('./ReplaceDialog.tsx'), { vault: at.v, file });
  await userEvent.click(button('Replace'));
  await expect.element(page.getByText('Choose a file first.')).toBeVisible();
  const input = page.getByLabelText('Choose the new scan');
  await userEvent.upload(input, new File(['x'], 'run.exe'));
  await expect.element(page.getByText(/^Choose a PDF, a picture/)).toBeVisible();
  await userEvent.upload(input, new File(['%PDF'], 'Sharp.pdf', { type: 'application/pdf' }));
  await expect.element(page.getByText(/^Sharp.pdf, 4/)).toBeVisible();
  await expectAccessible();
  await userEvent.click(button('Replace'));
  await expect.poll(() => route.value.path).toBe('/inbox/filed');
  expect(vi.mocked(replaceScan).mock.calls[0]?.[2].name).toBe('Sharp.pdf');
});

it('leads to the camera for a new scan', async () => {
  const at = household();
  show(at, null);
  const file = at.v.model.files.value.get('filed');
  if (!file) throw new Error('no file');
  void openDialog(() => import('./ReplaceDialog.tsx'), { vault: at.v, file });
  await userEvent.click(button('Scan with the camera'));
  expect(route.value.path).toBe('/scan');
  expect(route.value.query.get('replace')).toBe('filed');
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
});

it('turns suggestions off in Settings', async () => {
  const at = household();
  show(at, <SettingsPanel />);
  const box = page.getByRole('checkbox', { name: /^Read new documents/ });
  await expect.element(box).toBeChecked();
  await userEvent.click(box);
  await expect.element(box).not.toBeChecked();
  expect(at.ui.get('inbox.suggestions')).toBe(false);
  await expectAccessible();
});

it('says in Settings that an AI service reads along, by the name of its section', async () => {
  activeProvider.value = fakeProvider([]);
  show(household(), <SettingsPanel />);
  await expect
    .element(page.getByText('as you chose under Reading documents with AI.', { exact: false }))
    .toBeVisible();
  activeProvider.value = null;
});
