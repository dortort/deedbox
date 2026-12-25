import { signal } from '@preact/signals';
import type { Signal } from '@preact/signals';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import { AppContext } from '../../app.ts';
import type { UploadItem } from '../../uploads/queue.ts';
import { filesVault } from '../../vault/ops/files.testing.ts';
import type * as Client from './client.ts';
import type { Extension } from './client.ts';
import feature from './feature.ts';
import Intake from './Intake.tsx';
import { scripted } from './scripted.testing.ts';
import type { Scripted } from './scripted.testing.ts';
import SettingsPanel from './SettingsPanel.tsx';
import { isOffered } from './store.ts';

interface Fakes {
  extension?: Extension;
  uploads?: unknown;
  enqueue: Mock<(v: unknown, dest: unknown, files: File[]) => Promise<string[]>>;
}
const fakes = vi.hoisted<Fakes>(() => ({ enqueue: vi.fn() }));
vi.mock('./client.ts', async (original) => {
  const real = await original<typeof Client>();
  const connect: typeof Client.connect = (id, runtime) =>
    runtime || !fakes.extension ? real.connect(id, runtime) : fakes.extension;
  return { ...real, connect };
});
vi.mock('../../uploads/queue.ts', async () => {
  const signals = await import('@preact/signals');
  fakes.uploads = signals.signal([]);
  return { queue: fakes.uploads, enqueue: fakes.enqueue };
});
vi.mock('../../vault/ops/files.ts', () => ({ findDuplicate: async () => null }));

const uploads = () => fakes.uploads as Signal<Partial<UploadItem>[]>;
const PAGES = [
  { id: 'house', type: 'insurance.home', title: 'Home insurance' },
  { id: 'car', type: 'insurance.vehicle', title: 'Car', can: { canEdit: false } },
];
const pdf = (name: string) => new File(['content'], name, { type: 'application/pdf' });

let stop: (() => void) | undefined;
let held: Scripted;
beforeEach(() => {
  held = scripted(pdf('Policy.pdf'), pdf('Scan.pdf'));
  fakes.extension = held.extension;
  fakes.enqueue.mockReset();
  fakes.enqueue.mockImplementation(async (_v, _dest, files) =>
    files.map(({ name }) => `id-${name}`),
  );
  uploads().value = [];
});
afterEach(() => stop?.());

function setup(o: Parameters<typeof filesVault>[0] = {}, screen = <Intake />) {
  const home = filesVault({ pages: PAGES, ...o });
  const auth = { ...home.app.auth, token: async () => 'token' };
  const locks = { run: async (_name: string, fn: () => unknown) => fn() };
  const app = { ...home.app, auth, locks, config: { extensionId: 'abc' } };
  const v = { ...home.v, app, feed: { ...home.v.feed, poll: async () => {} } };
  app.vault = signal(v) as never;
  stop = feature.start?.(app as never);
  mount(<AppContext.Provider value={app as never}>{screen}</AppContext.Provider>);
  return v;
}

const button = (name: string) => page.getByRole('button', { name });
const main = page.getByRole('main');

it('adds everything to the Inbox at once, and links to it', async () => {
  setup();
  await expect.element(main).toMatchTextContent(/2 of 2 added/);
  await expect.element(page.getByRole('link', { name: 'Policy.pdf' })).toBeVisible();
  await expect
    .element(page.getByRole('link', { name: 'Go to the Inbox' }))
    .toHaveAttribute('href', '#/inbox');
  expect(fakes.enqueue.mock.calls.map(([, dest]) => dest)).toEqual([
    { to: 'inbox' },
    { to: 'inbox' },
  ]);
  expect(held.held.size).toBe(0);
  await expectAccessible();
});

it('takes what was captured since, when somebody comes back to the tab', async () => {
  setup();
  await expect.element(main).toMatchTextContent(/2 of 2 added/);
  held.held.set('Bill.pdf', pdf('Bill.pdf'));
  document.dispatchEvent(new Event('visibilitychange'));
  await expect.element(main).toMatchTextContent(/3 of 3 added/);
});

it('says when an upload has failed, and keeps the focus on the button that tries again', async () => {
  let finish = (_ids: string[]) => {};
  fakes.enqueue.mockImplementation(async (_v, _dest, [file]) => {
    const key = uploads().value.length + 1;
    uploads().value = [...uploads().value, { key, status: 'uploading' }];
    if (file?.name !== 'Policy.pdf') return ['id'];
    return new Promise((resolve) => (finish = resolve));
  });
  setup();
  const row = page.getByRole('listitem').filter({ hasText: 'Policy.pdf' });
  await expect.element(row).toMatchTextContent(/Uploading to Google Drive/);
  uploads().value = uploads().value.map((item) => ({ ...item, status: 'failed' }));
  await expect.element(row).toMatchTextContent(/Not uploaded yet/);
  finish([]);
  await expect.element(row).toMatchTextContent(/Stopped. It is still in the extension./);
  await expectAccessible();

  fakes.enqueue.mockResolvedValue(['id-again']);
  await userEvent.click(button('Look again'));
  await expect.element(main).toMatchTextContent(/2 of 2 added/);
  expect(document.activeElement).toBe(button('Look again').element());
});

it('explains itself without the extension, and finds one that is turned on later', async () => {
  const none: Extension = { ...held.extension, list: async () => null };
  fakes.extension = none;
  setup();
  await expect.element(main).toMatchTextContent(/The extension did not answer/);
  await expectAccessible();
  none.list = () => held.extension.list();
  await userEvent.click(button('Look again'));
  await expect.element(main).toMatchTextContent(/2 of 2 added/);
});

it('says so when nothing waits', async () => {
  held.held.clear();
  setup();
  await expect.element(main).toMatchTextContent(/Nothing is waiting/);
  await expectAccessible();
});

describe('somebody who sees a part of the household', () => {
  it('chooses one of the records they can edit first', async () => {
    setup({ role: 'partial' });
    const choice = page.getByRole('combobox', { name: 'Choose a record' });
    await expect.element(choice).toBeVisible();
    await expect.element(main).toMatchTextContent(/0 of 2 added/);
    await expect.element(main).not.toMatchTextContent(/Inbox/);
    expect(fakes.enqueue).not.toHaveBeenCalled();
    await expectAccessible();
    await userEvent.click(choice);
    expect(page.getByRole('option').elements()).toHaveLength(1);
    await userEvent.click(page.getByRole('option', { name: 'Home insurance' }));
    await expect.element(main).toMatchTextContent(/2 of 2 added/);
    expect(fakes.enqueue.mock.calls[0]?.[1]).toEqual({ to: 'page', pageId: 'house' });
    await expect
      .element(page.getByRole('link', { name: 'Go to the record' }))
      .toHaveAttribute('href', '#/p/house');
    expect(document.activeElement).not.toBe(document.body);
  });

  it('adds nothing as a viewer', async () => {
    setup({ role: 'partial', pages: PAGES.slice(1) });
    await expect.element(main).toMatchTextContent(/has not shared a record with you/);
    expect(page.getByRole('combobox').elements()).toHaveLength(0);
    expect(fakes.enqueue).not.toHaveBeenCalled();
    expect(held.held.size).toBe(2);
    await expectAccessible();
  });
});

describe('the section in Settings', () => {
  it('tells how many wait, or that nothing does', async () => {
    setup({}, <SettingsPanel />);
    await expect
      .element(page.getByRole('link', { name: 'Add 2 waiting items' }))
      .toHaveAttribute('href', '#/extension');
    await expectAccessible();
  });

  it('leads to the store without one', async () => {
    fakes.extension = { ...held.extension, list: async () => null };
    setup({}, <SettingsPanel />);
    await expect
      .element(page.getByRole('link', { name: 'Get the extension' }))
      .toHaveAttribute('href', 'https://chromewebstore.google.com/detail/abc');
    await expectAccessible();
  });

  it('shows only where the published extension works', () => {
    const chrome = (mobile: boolean) => ({ userAgentData: { mobile } }) as unknown as Navigator;
    const here = 'https://deedbox.dortort.dev';
    expect(isOffered(chrome(false), here)).toBe(true);
    expect(isOffered(chrome(true), here)).toBe(false);
    expect(isOffered({} as Navigator, here)).toBe(false);
    expect(isOffered(chrome(false), 'https://records.example.com')).toBe(false);
    expect(isOffered(chrome(false))).toBe(false);
  });
});
