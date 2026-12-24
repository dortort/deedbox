import { signal } from '@preact/signals';
import { categoryOf, pageType } from '@deedbox/registry';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import { AppContext } from '../../app.ts';
import type { App } from '../../app.ts';
import { deferred } from '../../core/testing.ts';
import type { CommandDef } from '../../feature.ts';
import { closeDialogs, confirm, DialogHost } from '../../shell/dialogs.tsx';
import { navigate, route, startRouter } from '../../shell/router.ts';
import type { OpenVault } from '../../vault/open.ts';
import { bindShortcut, shortcutLabel } from './palette.ts';
import SearchScreen from './SearchScreen.tsx';

const registered = vi.hoisted(() => ({ commands: [] as CommandDef[] }));
vi.mock('../../features.ts', () => ({ features: [registered] }));

const now = (day: number) => `2027-01-0${day}T00:00:00.000Z`;

function pageOf(id: string, title: string, type: string, archived = false) {
  const doc = { title: { v: title }, notes: { v: null }, archived: { v: archived } };
  const rest = { fields: {}, accounts: {} };
  const category = categoryOf(type)?.id;
  return [id, { id, title, category, type: pageType(type), doc: { ...doc, ...rest } }] as const;
}

function fileOf(id: string, name: string, pageId: string | null) {
  const status = pageId === null ? 'inbox' : 'filed';
  return [id, { id, item: { id, name }, entry: null, pageId, status }] as const;
}

type Listing = () => AsyncIterable<{ id: string }>;

function setup(o: { people?: number; list?: Listing; recents?: Record<string, object> } = {}) {
  const people = Array.from({ length: o.people ?? 0 }, (_, i) =>
    pageOf(`person-${i}`, `Person ${i}`, 'family.person'),
  );
  const model = {
    pages: signal(
      new Map<string, unknown>([
        pageOf('home', 'Home insurance', 'insurance.home'),
        pageOf('old', 'Old home insurance', 'insurance.home', true),
        ...people,
      ]),
    ),
    files: signal(
      new Map([
        fileOf('policy', 'Home policy.pdf', 'home'),
        fileOf('letter', 'Letter.pdf', null),
        fileOf('deeds', 'Deeds.pdf', 'home'),
      ]),
    ),
  };
  const list = vi.fn<Listing>(
    o.list ??
      async function* found() {
        yield* [{ id: 'policy' }, { id: 'letter' }, { id: 'not-visible' }];
      },
  );
  const auth = { state: signal({ status: 'active' }) };
  const prefs = signal({ recents: o.recents ?? {} });
  const app = {
    auth,
    drive: { list },
    private: { doc: () => ({ value: prefs }) },
  } as unknown as App;
  const vault = {
    id: 'v1',
    app,
    model,
    role: 'owner',
    driveId: null,
    feed: { status: signal('idle') },
  } as unknown as OpenVault;
  Object.assign(app, { vault: signal<OpenVault | null>(vault) });
  return { app, auth, list, model };
}

let undo: (() => void)[] = [];
beforeEach(() => {
  history.replaceState(null, '', '#/');
  undo = [startRouter([])];
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  closeDialogs();
  for (const stop of undo) stop();
  registered.commands = [];
  vi.restoreAllMocks();
});

const field = page.getByRole('combobox', { name: 'Search records and files' });
const option = (name: string | RegExp) => page.getByRole('option', { name });
const optionsIn = (group: string) =>
  page
    .getByRole('group', { name: group })
    .getByRole('option')
    .elements()
    .map((element) => element.textContent);

describe('the palette', () => {
  const show = (app: App) => {
    mount(
      <AppContext.Provider value={app}>
        <button type="button">Elsewhere</button>
        <DialogHost />
      </AppContext.Provider>,
    );
    undo.push(bindShortcut(app));
  };
  const press = () => userEvent.keyboard('{Control>}k{/Control}');

  it('opens on the keys, lists by group and goes to what is chosen', async () => {
    show(setup().app);
    await press();
    await expect.element(field).toHaveFocus();
    await expect.element(page.getByText(/What you open shows here/)).toBeVisible();
    await expectAccessible();
    await userEvent.keyboard('home');
    await expect.element(option(/^Home insurance/)).toHaveAttribute('aria-selected', 'true');
    expect(optionsIn('Records')).toEqual([
      'Home insuranceInsurance · Home insurance',
      'Old home insuranceInsurance · Home insuranceArchived',
    ]);
    expect(optionsIn('Files')[0]).toBe('Home policy.pdfHome insurance');
    await expectAccessible();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowUp}');
    await expect.element(option(/^Old home/)).toHaveAttribute('aria-selected', 'true');
    await expect
      .element(field)
      .toHaveAttribute('aria-activedescendant', 'search-field-records-old');
    await userEvent.keyboard('{Enter}');
    expect(route.value.path).toBe('/p/old');
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
  });

  it('gives the focus back when it is closed', async () => {
    show(setup().app);
    const elsewhere = page.getByRole('button', { name: 'Elsewhere' });
    (elsewhere.element() as HTMLElement).focus();
    await press();
    await press();
    expect(page.getByRole('dialog').elements()).toHaveLength(1);
    await userEvent.keyboard('{Escape}');
    await expect.element(elsewhere).toHaveFocus();
    await press();
    await expect.element(field).toHaveFocus();
  });

  it('stays away from other dialogs, other keys and a closed household', async () => {
    const { app } = setup();
    show(app);
    void confirm({ title: 'Sure?', confirm: 'Yes' });
    await expect.element(page.getByRole('dialog', { name: 'Sure?' })).toBeVisible();
    await press();
    closeDialogs();
    await userEvent.keyboard('{Control>}{Shift>}k{/Shift}{/Control}k');
    app.vault.value = null;
    await press();
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
  });

  it('lists what was opened last, and runs the actions of features', async () => {
    const run = vi.fn();
    registered.commands = [
      { id: 'scan', title: () => 'Scan a document', keywords: 'camera', run },
      {
        id: 'ask',
        title: (query) => `Ask: ${query}`,
        when: (query) => query.endsWith('?'),
        run,
      },
    ];
    const recents = {
      home: { v: { vaultId: 'v1', kind: 'page' }, t: now(1), by: 'sam' },
      letter: { v: { vaultId: 'v1', kind: 'file' }, t: now(2), by: 'sam' },
    };
    show(setup({ recents }).app);
    await press();
    await expect.element(option(/^Letter/)).toHaveAttribute('aria-selected', 'true');
    expect(optionsIn('Recent')).toEqual([
      'Letter.pdfIn the Inbox',
      'Home insuranceInsurance · Home insurance',
    ]);
    expect(optionsIn('Actions')).toEqual(['Scan a document']);
    await userEvent.keyboard('cam');
    expect(optionsIn('Actions')).toEqual(['Scan a document']);
    await userEvent.fill(field, 'who pays?');
    expect(optionsIn('Actions')).toEqual(['Ask: who pays?']);
    await userEvent.click(option('Ask: who pays?'));
    await expect.poll(() => run.mock.calls).toEqual([['who pays?']]);
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
  });

  it('leads to the whole list when there is more', async () => {
    show(setup({ people: 7 }).app);
    await press();
    await userEvent.fill(field, 'person');
    expect(optionsIn('Records')).toHaveLength(6);
    await userEvent.click(option('See all 7 records'));
    expect(route.value.path).toBe('/search');
    expect(route.value.query.get('q')).toBe('person');
  });
});

describe('the search screen', () => {
  function Screen() {
    return <SearchScreen query={route.value.query} />;
  }
  const show = (app: App, query = '') => {
    navigate(query ? `/search?q=${query}` : '/search');
    mount(
      <AppContext.Provider value={app}>
        <Screen />
      </AppContext.Provider>,
    );
    undo.push(bindShortcut(app));
  };

  it('keeps the query in the address, and the keys lead to its field', async () => {
    const { app, model } = setup({ people: 60 });
    show(app, 'policy');
    await expect.element(option(/^Home policy/)).toBeVisible();
    await expect.element(field).not.toHaveFocus();
    await userEvent.keyboard('{Control>}k{/Control}');
    await expect.element(field).toHaveFocus();
    expect(page.getByRole('dialog').elements()).toHaveLength(0);
    await userEvent.fill(field, 'person');
    expect(route.value.query.get('q')).toBe('person');
    expect(optionsIn('Records')).toHaveLength(51);
    await expect.element(option(/Type more/)).toHaveAttribute('aria-disabled', 'true');
    model.pages.value = new Map([pageOf('new', 'Person new', 'family.person')]);
    await expect.poll(() => optionsIn('Records')).toHaveLength(1);
    await userEvent.fill(field, 'zzz');
    await expect.element(page.getByText('No records or files match “zzz”.')).toBeVisible();
    await expectAccessible();
  });

  it('looks inside documents, and shows only what is not listed yet', async () => {
    const { app, list } = setup();
    show(app, 'policy');
    await userEvent.click(option('Search inside documents for “policy”'));
    await expect.element(option(/^Letter/)).toBeVisible();
    expect(optionsIn('Inside documents')).toEqual(['Letter.pdfIn the Inbox']);
    expect(optionsIn('Files')).toEqual(['Home policy.pdfHome insurance']);
    expect(list).toHaveBeenCalledOnce();
    await expectAccessible();
  });

  it('drops the answer to a question that has changed, and asks for no more of it', async () => {
    const gate = deferred();
    const log: string[] = [];
    const { app } = setup({
      list: async function* late() {
        try {
          log.push('first page');
          await gate.promise;
          yield { id: 'letter' };
          log.push('second page');
        } finally {
          log.push('ended');
        }
      },
    });
    show(app, 'policy');
    await userEvent.click(option(/^Search inside/));
    await expect.element(option('Searching inside documents…')).toBeVisible();
    await expect.poll(() => log).toEqual(['first page']);
    await userEvent.fill(field, 'deeds');
    await expect.element(option('Search inside documents for “deeds”')).toBeVisible();
    // The request ends in an effect, which Preact runs after the frame.
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 50)));
    gate.resolve();
    await expect.poll(() => log).toEqual(['first page', 'ended']);
    await expect.element(option(/^Letter/)).not.toBeInTheDocument();
    await userEvent.fill(field, 'policy');
    await expect.element(option('Search inside documents for “policy”')).toBeVisible();
  });

  it('says when nothing more was found, and lets the person try again after a failure', async () => {
    let isDown = true;
    const { app, auth } = setup({
      list: async function* unreliable() {
        if (isDown) throw new Error('offline');
        yield* [];
      },
    });
    show(app, 'policy');
    await userEvent.click(option(/^Search inside/));
    await expect.element(option(/could not be searched/)).toBeVisible();
    isDown = false;
    await userEvent.click(option(/could not be searched/));
    await expect.element(option('No other document contains “policy”')).toBeVisible();
    auth.state.value = { status: 'expired' };
    await userEvent.fill(field, 'home');
    await expect
      .element(page.getByRole('group', { name: 'Inside documents' }))
      .not.toBeInTheDocument();
  });

  it('names the keys of the system', () => {
    expect(shortcutLabel('MacIntel')).toBe('⌘K');
    expect(shortcutLabel('Win32')).toBe('Ctrl+K');
  });
});
