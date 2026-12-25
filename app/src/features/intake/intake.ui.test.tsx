import { signal } from '@preact/signals';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { memoryVault } from '../../../test/memoryVault.ts';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import { AppContext } from '../../app.ts';
import type { App } from '../../app.ts';
import { GoogleError } from '../../google/http.ts';
import { ToastHost } from '../../shell/toasts.tsx';
import type { Draft } from '../../store/cache.ts';
import * as queue from '../../uploads/queue.ts';
import type { OpenVault } from '../../vault/open.ts';
import * as files from '../../vault/ops/files.ts';
import { createPage } from '../../vault/ops/pages.ts';
import DriveSource from './DriveSource.tsx';
import * as drive from './imports.ts';
import Shared from './Shared.tsx';
import SharedBanner from './SharedBanner.tsx';
import { forgetShares, takeIn } from './shares.ts';

vi.mock('../../uploads/queue.ts', { spy: true });
vi.mock('../../vault/ops/files.ts', { spy: true });

type Memory = Awaited<ReturnType<typeof memoryVault>>;
const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true });
const box = (name: string) => page.getByRole('checkbox', { name });
const pdf = (name: string) => new File([name], name, { type: 'application/pdf' });

let v: Memory;
let drafts: Draft[];
const shared = (id: string, parts: File[]): Draft => ({
  id,
  kind: 'shared',
  createdAt: new Date(v.app.clock.now()).toISOString(),
  meta: { names: parts.map(({ name }) => name) },
  parts,
});

beforeEach(async () => {
  v = await memoryVault();
  drafts = [shared('a', [pdf('Policy.pdf'), pdf('Copy.pdf'), new File(['x'], 'setup.exe')])];
  Object.assign(v.app, {
    cache: {
      ...v.app.cache,
      adoptIncoming: async () => {},
      drafts: async () => drafts,
      dropDraft: async (id: string) => void (drafts = drafts.filter((one) => one.id !== id)),
    },
  });
});
afterEach(() => {
  forgetShares();
  drive.forgetImports();
  vi.restoreAllMocks();
  location.hash = '';
});

function show(shareId = 'a', vault: OpenVault = v): void {
  const app = { ...v.app, vault: signal(vault) } as unknown as App;
  mount(
    <AppContext.Provider value={app}>
      <Shared params={{ shareId }} />
      <ToastHost />
    </AppContext.Provider>,
  );
}

it('asks before it adds what another app has shared', async () => {
  const known = { id: 'known' } as Awaited<ReturnType<typeof files.findDuplicate>>;
  vi.mocked(files.findDuplicate).mockImplementation(async (_, { name }) =>
    name === 'Copy.pdf' ? known : null,
  );
  const enqueue = vi.mocked(queue.enqueue).mockResolvedValue(['made']);
  show();
  await expect.element(box('Policy.pdf')).toBeChecked();
  await expect.element(box('Copy.pdf')).not.toBeChecked();
  await expect.element(page.getByText('The same file is already in your household.')).toBeVisible();
  await expect.element(page.getByText(/does not take this kind/)).toBeVisible();
  await expectAccessible();
  await userEvent.click(box('Policy.pdf'));
  await expect.element(button('Add 0 files')).toBeDisabled();
  await userEvent.click(box('Copy.pdf'));
  await userEvent.click(button('Add 1 file'));
  await expect.element(page.getByText('Added 1 file to the Inbox')).toBeVisible();
  const [, dest, sent, o] = enqueue.mock.lastCall ?? [];
  expect(dest).toEqual({ to: 'inbox' });
  expect(sent?.map(({ name }) => name)).toEqual(['Copy.pdf']);
  expect(o?.source).toBe('share');
  expect(drafts).toEqual([]);
  expect(location.hash).toBe('#/inbox');
});

it('adds nothing when the person did not share it', async () => {
  show();
  await userEvent.click(button('Do not add them'));
  await expect.element(page.getByText('There are no files here any more')).toBeVisible();
  expect(drafts).toEqual([]);
  expect(queue.enqueue).not.toHaveBeenCalled();
});

it('lets somebody who edits a record choose it', async () => {
  await createPage(v, { id: 'home', type: 'insurance.home', title: 'Home insurance' });
  vi.mocked(files.findDuplicate).mockResolvedValue(null);
  const enqueue = vi.mocked(queue.enqueue).mockResolvedValue(['one', 'two']);
  show('a', { ...v, role: 'partial' });
  await expect.element(button('Add 2 files')).toBeDisabled();
  await userEvent.click(page.getByRole('combobox', { name: 'Choose a record' }));
  await userEvent.click(page.getByRole('option', { name: 'Home insurance' }));
  await expectAccessible();
  await userEvent.click(button('Add 2 files'));
  await expect.element(page.getByText('Added 2 files to Home insurance')).toBeVisible();
  expect(enqueue.mock.lastCall?.[1]).toEqual({ to: 'page', pageId: 'home' });
  expect(location.hash).toBe('#/p/home');
});

it('tells a reader that there is no place for the files', async () => {
  await createPage(v, { id: 'home', type: 'insurance.home', title: 'Home insurance' });
  await v.docs.flush();
  v.makeReadOnly();
  show('a', { ...v, role: 'partial' });
  await expect.element(page.getByText(/not shared a record with you/)).toBeVisible();
  await expect.element(button(/^Add/)).not.toBeInTheDocument();
  await expect.element(button('Do not add them')).toBeVisible();
  await expectAccessible();
});

it('waits for a connection', async () => {
  show('a', { ...v, editable: signal(false) });
  await expect.element(page.getByText(/They wait here for a day/)).toBeVisible();
  await expect.element(button('Add 2 files')).toBeDisabled();
});

it.each([
  ['too-large', 'That is too much to share at once'],
  ['failed', 'Deedbox could not keep the files'],
  ['empty', 'There are no files here any more'],
  ['unknown', 'There are no files here any more'],
  ['__proto__', 'There are no files here any more'],
  ['toString', 'There are no files here any more'],
])('says why there is nothing: %s', async (id, title) => {
  show(id);
  await expect.element(page.getByRole('heading', { name: title })).toBeVisible();
  await expect.element(page.getByRole('link', { name: 'Add files another way' })).toBeVisible();
  await expectAccessible();
});

it('says when the files cannot be opened', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  Object.assign(v.app.cache, { drafts: () => Promise.reject(new Error('damaged')) });
  show();
  await expect
    .element(page.getByRole('heading', { name: 'The files could not be opened' }))
    .toBeVisible();
});

it('leads back to files that were left waiting', async () => {
  await takeIn(v.app);
  mount(<SharedBanner />);
  await expect.element(page.getByText('3 files from another app wait to be added.')).toBeVisible();
  await expectAccessible();
  await userEvent.click(button('Review'));
  expect(location.hash).toBe('#/inbox/shared/a');
});

it('shows what became of each file from Google Drive, and tries again', async () => {
  const source = (id: string, name: string, mimeType = 'application/pdf') => ({
    ...v.model.item('vault-doc'),
    id,
    name,
    mimeType,
    size: '10',
  });
  const found: Record<string, object> = {
    a: source('a', 'Policy.pdf'),
    b: source('b', 'Notes.txt', 'text/plain'),
    c: source('c', 'Roof.pdf'),
    'vault-doc': source('vault-doc', 'Known.pdf'),
  };
  const pick = vi.fn(async () => Object.keys(found));
  Object.assign(v.app, { picker: { pick } });
  Object.assign(v.app.drive, { get: async (id: string) => found[id], ids: async () => ['copy'] });
  Object.assign(v.feed, { poll: async () => {} });
  vi.spyOn(v.model.files, 'peek').mockReturnValue(
    new Map([['vault-doc', { id: 'vault-doc', item: found['vault-doc'] }]]) as never,
  );
  const copyTo = vi
    .mocked(files.copyTo)
    .mockResolvedValueOnce('copy-a')
    .mockRejectedValueOnce(new GoogleError('offline', 0, 'network'))
    .mockResolvedValue('copy-c');
  mount(<DriveSource vault={v} dest={{ to: 'inbox' }} onDone={() => {}} />);
  await expectAccessible();
  await userEvent.click(button('Choose files in Google Drive'));
  const status = page.getByRole('status');
  await expect
    .element(status)
    .toHaveTextContent(
      '1 file copied from Google Drive. 1 file is already in your household. 2 files were not copied.',
    );
  const link = page.getByRole('link', { name: 'Policy.pdf' });
  await expect.element(link).toHaveAttribute('href', '#/f/copy-a');
  await expect.element(page.getByText('The connection was lost.')).toBeVisible();
  await expectAccessible();

  await userEvent.click(button('Try to copy Roof.pdf again'));
  await expect.element(page.getByRole('link', { name: 'Roof.pdf' })).toBeVisible();
  await expect.element(button('Choose files in Google Drive')).toHaveFocus();
  await userEvent.click(button('Copy Known.pdf again'));
  await expect
    .element(status)
    .toHaveTextContent('3 files copied from Google Drive. 1 file was not copied.');
  expect(copyTo).toHaveBeenCalledTimes(4);
});

it('does not offer Google Drive without a connection', async () => {
  const offline = { ...v, editable: signal(false) };
  mount(<DriveSource vault={offline} dest={{ to: 'inbox' }} onDone={() => {}} />);
  await expect.element(button('Choose files in Google Drive')).toBeDisabled();
});
