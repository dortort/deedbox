import { signal } from '@preact/signals';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { MAX_FILE_BYTES } from '@deedbox/registry/validators.ts';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import { AppContext } from '../../app.ts';
import { panelsFor } from '../../features.ts';
import { closeDialogs, DialogHost } from '../../shell/dialogs.tsx';
import { navigate, route, startRouter } from '../../shell/router.ts';
import { ToastHost } from '../../shell/toasts.tsx';
import { cancel, enqueue, retry } from '../../uploads/queue.ts';
import type * as Queue from '../../uploads/queue.ts';
import type { UploadItem } from '../../uploads/queue.ts';
import type { VaultFile } from '../../vault/model.ts';
import { filesVault } from '../../vault/ops/files.testing.ts';
import { addFiles } from './add.ts';
import Add from './Add.tsx';
import feature from './feature.ts';
import { filters } from './filters.ts';
import Tray from './Tray.tsx';

interface Fakes {
  same: Map<string, unknown>;
  items?: unknown;
}
const fakes = vi.hoisted<Fakes>(() => ({ same: new Map() }));
vi.mock('../../uploads/queue.ts', async (original) => {
  const signals = await import('@preact/signals');
  const { isActive } = await original<typeof Queue>();
  fakes.items = signals.signal([]);
  return {
    isActive,
    queue: fakes.items,
    cancel: vi.fn(),
    clearDone: vi.fn(),
    clearQueue: vi.fn(),
    retry: vi.fn(),
    enqueue: vi.fn(async (_v: unknown, _dest: unknown, files: File[]) =>
      files.map(({ name }) => `id-${name}`),
    ),
  };
});
vi.mock('../../vault/ops/files.ts', () => ({
  findDuplicate: async (_v: unknown, { name }: File) => fakes.same.get(name) ?? null,
}));

const items = () => fakes.items as ReturnType<typeof signal<UploadItem[]>>;
const NO = { canEdit: false, canTrash: false };
const PAGES = [
  { id: 'home', type: 'insurance.home', title: 'Home insurance' },
  { id: 'car', type: 'insurance.vehicle', title: 'Car', can: NO },
];

let stop: (() => void)[] = [];
beforeEach(() => {
  history.replaceState(null, '', '#/add');
  stop = [startRouter(feature.routes ?? [])];
  vi.clearAllMocks();
  fakes.same.clear();
  items().value = [];
});
afterEach(() => {
  closeDialogs();
  for (const undo of stop) undo();
});

function setup(o: Parameters<typeof filesVault>[0] = {}) {
  const home = filesVault({
    pages: PAGES,
    files: [{ id: 'old', dest: { to: 'page', pageId: 'home' } }],
    ...o,
  });
  const Screen = () => {
    const { path, query } = route.value;
    return path === '/add' ? <Add query={query} /> : <h1>Another screen</h1>;
  };
  stop.push(feature.start?.(home.app) ?? (() => {}));
  mount(
    <AppContext.Provider value={home.app}>
      <Tray />
      <Screen />
      <DialogHost />
      <ToastHost />
    </AppContext.Provider>,
  );
  const old = home.v.model.files.value.get('old') as VaultFile;
  return { ...home, old };
}

const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true });
/** For what the messages of earlier tests lie over, in a window without the frame of the app. */
const press = async (name: string) => {
  button(name).element().focus();
  await userEvent.keyboard('{Enter}');
};
const pdf = (name: string) => new File([name], name, { type: 'application/pdf' });
const chooseFiles = (...files: File[]) =>
  userEvent.upload(page.getByLabelText('Choose files'), files);
const sent = () =>
  vi.mocked(enqueue).mock.calls.map(([, dest, files]) => [dest, files.map(({ name }) => name)]);

function drag(type: string, files: File[] = [], on: EventTarget = document.body): DragEvent {
  const dataTransfer = new DataTransfer();
  for (const file of files) dataTransfer.items.add(file);
  const event = new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer });
  on.dispatchEvent(event);
  return event;
}

describe('choosing files', () => {
  it('adds them to the Inbox, and leads to a single one', async () => {
    setup();
    await expect.element(page.getByText('Files you add here go to the Inbox.')).toBeVisible();
    await expect.element(page.getByText(/up to 5 GB each/)).toBeVisible();
    await expectAccessible();
    await chooseFiles(pdf('a.pdf'));
    await expect.element(page.getByText('Added 1 file to the Inbox')).toBeVisible();
    expect(sent()).toEqual([[{ to: 'inbox' }, ['a.pdf']]]);
    await userEvent.click(button('Open'));
    expect(route.value.path).toBe('/f/id-a.pdf');
  });

  it('adds them where the address says, with the type it names', async () => {
    setup();
    navigate('/add?page=home&slot=policy&docType=insurance.policy');
    await expect.element(page.getByText(/go to Home insurance, in Policy Document/)).toBeVisible();
    await chooseFiles(pdf('a.pdf'), pdf('b.pdf'));
    await expect.poll(sent).toHaveLength(1);
    const [, dest, , options] = vi.mocked(enqueue).mock.calls[0] ?? [];
    expect(dest).toEqual({ to: 'page', pageId: 'home', slot: 'policy' });
    expect(options).toMatchObject({ source: 'upload', docType: 'insurance.policy' });
  });

  it('explains what it refuses, and adds the rest', async () => {
    setup();
    drag('drop', [new File(['x'], 'setup.exe'), pdf('good.pdf')]);
    const dialog = page.getByRole('dialog');
    await expect.element(dialog).toMatchTextContent(/setup\.exe.*This kind of file/);
    await expectAccessible();
    await userEvent.click(button('OK'));
    await expect.poll(sent).toEqual([[{ to: 'inbox' }, ['good.pdf']]]);
  });

  it('refuses a file that is too large', async () => {
    const { v } = setup();
    const file = pdf('huge.pdf');
    Object.defineProperty(file, 'size', { value: MAX_FILE_BYTES + 1 });
    void addFiles(v, { to: 'inbox' }, [{ file, folder: '' }], null);
    const dialog = page.getByRole('dialog');
    await expect.element(dialog).toMatchTextContent(/huge\.pdf.*Larger than 5 GB/);
  });

  it('asks a partial member for a record', async () => {
    setup({ role: 'partial' });
    await expect.element(page.getByText(/Choose the record these files belong to/)).toBeVisible();
    await userEvent.click(page.getByRole('combobox', { name: 'Choose a record' }));
    expect(
      page
        .getByRole('option')
        .elements()
        .map((o) => o.textContent),
    ).toEqual(['Home insurance']);
    await userEvent.click(page.getByRole('option', { name: 'Home insurance' }));
    await expect.element(page.getByLabelText('Choose files')).toBeInTheDocument();
    expect(route.value.query.get('page')).toBe('home');
  });

  it('is not offered where the person may only look', async () => {
    setup({ role: 'partial', pages: PAGES.slice(1), files: [] });
    await expect.element(page.getByText(/has not shared a record with you/)).toBeVisible();
    navigate('/add?page=car');
    await expect.element(page.getByText(/not add files to it/)).toBeVisible();
    expect(page.getByLabelText('Choose files').query()).toBeNull();
  });

  it('waits for a connection', async () => {
    const { v } = setup();
    (v.editable as unknown as { value: boolean }).value = false;
    await expect.element(page.getByText(/need a connection to Google/)).toBeVisible();
    expect(page.getByLabelText('Choose files').query()).toBeNull();
  });
});

describe('files the household has already', () => {
  it.each([
    ['Skip', [], '/add'],
    ['Keep both', [[{ to: 'inbox' }, ['same.pdf']]], '/add'],
    ['Go to existing', [], '/f/old'],
  ])('%s', async (choice, uploads, path) => {
    const { old } = setup();
    fakes.same.set('same.pdf', old);
    await chooseFiles(pdf('same.pdf'));
    const dialog = page.getByRole('dialog', { name: 'Already in your household' });
    await expect.element(dialog).toMatchTextContent(/already in Home insurance/);
    await expectAccessible();
    expect(sent()).toEqual([]);
    await userEvent.click(button(choice));
    await expect.element(dialog).not.toBeInTheDocument();
    expect(sent()).toEqual(uploads);
    expect(route.value.path).toBe(path);
  });

  it('asks once about several, and starts the others at once', async () => {
    const { old } = setup();
    for (const name of ['a.pdf', 'b.pdf', 'c.pdf']) fakes.same.set(name, old);
    await chooseFiles(pdf('a.pdf'), pdf('b.pdf'), pdf('c.pdf'), pdf('new.pdf'));
    await expect.element(button('Skip all')).toBeVisible();
    expect(sent()).toEqual([[{ to: 'inbox' }, ['new.pdf']]]);
    await expectAccessible();
    await userEvent.click(button('Tick all'));
    await userEvent.click(page.getByRole('checkbox', { name: 'b.pdf' }));
    await userEvent.click(button('Keep 2 twice'));
    await expect.poll(sent).toHaveLength(2);
    expect(sent()[1]).toEqual([{ to: 'inbox' }, ['a.pdf', 'c.pdf']]);
  });
});

describe('dropping', () => {
  it('shows where files would go, until they leave', async () => {
    setup();
    navigate('/p/home');
    const event = drag('dragover', [pdf('a.pdf')]);
    expect(event.defaultPrevented).toBe(true);
    await expect.element(page.getByText('Drop to add to Home insurance')).toBeVisible();
    await expect.element(page.getByText('Drop to add to')).not.toBeInTheDocument();
    expect(sent()).toEqual([]);
  });

  it('adds to the record on the screen', async () => {
    setup();
    navigate('/p/home');
    drag('drop', [pdf('a.pdf')]);
    await expect.poll(sent).toEqual([[{ to: 'page', pageId: 'home' }, ['a.pdf']]]);
  });

  it('says which files could not be read, and adds the others', async () => {
    setup();
    const entry = (name: string) => ({
      name,
      isFile: true,
      file: (resolve: (file: File) => void, reject: (error: Error) => void) =>
        name === 'gone.pdf' ? reject(new DOMException('', 'NotFoundError')) : resolve(pdf(name)),
    });
    vi.spyOn(DataTransferItem.prototype, 'webkitGetAsEntry').mockImplementation(function (
      this: DataTransferItem,
    ) {
      return entry(this.getAsFile()?.name ?? '') as unknown as FileSystemEntry;
    });
    drag('drop', [pdf('gone.pdf'), pdf('good.pdf')]);
    vi.restoreAllMocks();
    const dialog = page.getByRole('dialog', { name: 'These files were not added' });
    await expect.element(dialog).toMatchTextContent(/gone\.pdf.*could not be read/);
    await expectAccessible();
    await userEvent.click(button('OK'));
    await expect.poll(sent).toEqual([[{ to: 'inbox' }, ['good.pdf']]]);
  });

  it.each(['/p/car', '/f/old', '/settings'])('does nothing on %s', async (path) => {
    setup();
    navigate(path);
    // The browser must not open the file instead of the app.
    expect(drag('dragover', [pdf('a.pdf')]).defaultPrevented).toBe(true);
    expect(drag('drop', [pdf('a.pdf')]).defaultPrevented).toBe(true);
    await expect.element(page.getByText('Drop to add to')).not.toBeInTheDocument();
    expect(sent()).toEqual([]);
  });

  it('leaves text, other drop zones and open dialogs alone', async () => {
    const { v } = setup();
    expect(drag('dragover').defaultPrevented).toBe(false);
    const zone = document.body.appendChild(document.createElement('div'));
    zone.addEventListener('drop', (event) => event.preventDefault());
    drag('drop', [pdf('a.pdf')], zone);
    zone.remove();
    void addFiles(v, { to: 'inbox' }, [{ file: new File([], 'x.exe'), folder: '' }], null);
    await expect.element(page.getByRole('dialog')).toBeVisible();
    drag('drop', [pdf('b.pdf')]);
    await userEvent.click(button('OK'));
    expect(sent()).toEqual([]);
  });
});

describe('files on their way', () => {
  const item = (key: number, more: Partial<UploadItem>): UploadItem => ({
    key,
    vaultId: 'vault',
    dest: { to: 'inbox' },
    name: `${key}.pdf`,
    size: 1024,
    sent: 0,
    status: 'waiting',
    problem: null,
    fileId: null,
    ...more,
  });

  it('show on every screen, one by one if asked', async () => {
    setup();
    navigate('/settings');
    const shows = () => panelsFor('banner', { vault: null }, [feature]).length;
    expect(shows()).toBe(0);
    items().value = [
      item(1, { status: 'uploading', sent: 512 }),
      item(2, {}),
      item(3, { status: 'failed', problem: 'quota' }),
      item(4, { status: 'done', sent: 1024, fileId: 'old' }),
    ];
    expect(shows()).toBe(1);
    await expect.element(page.getByLabelText('Adding 2 files')).toHaveAttribute('value', '1536');
    await press('Show each file');
    await expect.element(page.getByText('512 bytes of 1 kB')).toBeVisible();
    await expect.element(page.getByText('Your Google Drive is full.')).toBeVisible();
    await expect.element(page.getByRole('link', { name: '4.pdf' })).toBeVisible();
    await expectAccessible();
    await press('Stop adding 1.pdf');
    await press('Try adding 3.pdf again');
    await press('Give up on 3.pdf');
    expect(vi.mocked(cancel).mock.calls).toEqual([[1], [3]]);
    expect(vi.mocked(retry).mock.calls).toEqual([[3]]);
    navigate('/add');
    expect(page.getByText('512 bytes of 1 kB').elements()).toHaveLength(1);
  });

  it.each([
    [item(1, { status: 'paused' }), 'Paused until you reconnect to Google'],
    [item(1, { status: 'failed', problem: 'offline' }), '1 file was not added'],
  ])('say what holds them up', async (found, text) => {
    setup();
    navigate('/settings');
    items().value = [found];
    await expect.element(page.getByText(text)).toBeVisible();
    await expectAccessible();
  });

  it('keep the page from being closed by accident', () => {
    setup();
    const closing = () => {
      const event = new Event('beforeunload', { cancelable: true });
      dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(closing()).toBe(false);
    items().value = [item(1, { status: 'uploading' })];
    expect(closing()).toBe(true);
    items().value = [item(1, { status: 'done' })];
    expect(closing()).toBe(false);
  });
});

it('another household starts without the filters of the last one', () => {
  const { app } = setup();
  filters.value = { ...filters.value, uploader: 'bob' };
  app.vault.value = null;
  expect(filters.value.uploader).toBe('');
});
