import { signal } from '@preact/signals';
import { render } from 'preact';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { testFieldLock } from '../../../test/fieldLock.ts';
import { memoryVault } from '../../../test/memoryVault.ts';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import { AppContext } from '../../app.ts';
import { deferred } from '../../core/testing.ts';
import { GoogleError } from '../../google/http.ts';
import * as download from '../../preview/download.ts';
import { ToastHost } from '../../shell/toasts.tsx';
import * as building from '../../summary/build.ts';
import * as saving from '../../summary/save.ts';
import { hashOf, sourceOf } from '../../summary/state.ts';
import { fieldLock, requestUnlock } from '../../vault/fieldLock.ts';
import type { OpenVault } from '../../vault/open.ts';
import { createPage } from '../../vault/ops/pages.ts';
import { writeTags } from '../../vault/tags.ts';
import Summary from './Summary.tsx';

vi.mock('../../summary/build.ts', () => ({ buildSummary: vi.fn() }));
vi.mock('../../summary/save.ts', () => ({
  saveSummary: vi.fn(),
  SUMMARY_NAME: 'Family summary.pdf',
}));
vi.mock('../../preview/download.ts', () => ({ saveBlob: vi.fn() }));

let v: Awaited<ReturnType<typeof memoryVault>>;
beforeEach(async () => {
  vi.clearAllMocks();
  v = await memoryVault();
});
afterEach(() => {
  fieldLock.value = null;
  requestUnlock.value = null;
});

function open() {
  const app = { ...v.app, vault: signal<OpenVault | null>(v) };
  return mount(
    <AppContext.Provider value={app}>
      <Summary />
      <ToastHost />
    </AppContext.Provider>,
  );
}

const button = (name: string) => page.getByRole('button', { name, exact: true });

/** As if a device had just saved one. */
async function putSummary(): Promise<string> {
  const hash = await hashOf(sourceOf(v));
  const item = await v.app.drive.createText(
    {
      name: 'Family summary.pdf',
      mimeType: 'application/pdf',
      parents: [v.id],
      appProperties: writeTags({
        kind: 'file',
        vault: v.id,
        status: 'filed',
        src: 'summary',
        hash,
      }),
    },
    'pdf',
  );
  await v.feed.ingest([item]);
  return item.id;
}

it('saves the summary, says so, and tells when it is out of date', async () => {
  const made = deferred();
  vi.mocked(saving.saveSummary).mockImplementation(async (_, { onProgress }) => {
    onProgress?.(0.5);
    await made.promise;
    return putSummary();
  });
  const root = open();
  await expect.element(page.getByText(/^You have not saved a summary yet/)).toBeVisible();
  await expectAccessible(root);
  await button('Save to the vault').click();
  await expect.element(page.getByText('Writing the pages…')).toBeVisible();
  await expect.element(button('Save to the vault')).toHaveAttribute('aria-disabled', 'true');
  await expectAccessible(root);
  made.resolve();
  await expect.element(page.getByText('The summary is saved.')).toBeVisible();
  await expect.element(page.getByText('Up to date')).toBeVisible();
  await expect
    .element(page.getByRole('link', { name: 'Open the summary' }))
    .toHaveAttribute('href', expect.stringMatching(/#\/f\/made-/));
  await expect.element(page.getByRole('progressbar')).not.toBeInTheDocument();

  await createPage(v, { type: 'family.pet', title: 'Biscuit' });
  await expect.element(page.getByText('Out of date')).toBeVisible();
  await expect.element(page.getByText(/Your household has changed since then/)).toBeVisible();
  await expectAccessible(root);
});

it('downloads the summary, without the sensitive details if you want', async () => {
  const pdf = new Blob(['pdf']);
  vi.mocked(building.buildSummary).mockResolvedValue(pdf);
  open();
  const box = page.getByRole('checkbox', { name: 'Include sensitive details' });
  await expect.element(box).toBeChecked();
  await box.click();
  await button('Download').click();
  await expect
    .poll(() => vi.mocked(download.saveBlob).mock.calls)
    .toEqual([[pdf, 'Family summary.pdf']]);
  expect(vi.mocked(building.buildSummary).mock.calls[0]?.[1]).toMatchObject({ sensitive: false });
  expect(saving.saveSummary).not.toHaveBeenCalled();
});

it('can be stopped, and gives the focus back', async () => {
  const signals: AbortSignal[] = [];
  vi.mocked(building.buildSummary).mockImplementation((_, __, stop) => {
    signals.push(stop);
    return new Promise((_resolve, reject) => {
      stop.addEventListener('abort', () => reject(stop.reason));
    });
  });
  const root = open();
  await button('Download').click();
  await expect.element(page.getByText('Putting the summary together…')).toBeVisible();
  await button('Cancel').click();
  await expect.element(button('Download')).toHaveFocus();
  await expect.element(button('Cancel')).not.toBeInTheDocument();
  expect(root.querySelector('[role=alert]')).toBeNull();
  expect(download.saveBlob).not.toHaveBeenCalled();

  await button('Download').click();
  await expect.element(button('Cancel')).toBeVisible();
  render(null, root);
  await expect.poll(() => signals.map(({ aborted }) => aborted)).toEqual([true, true]);
});

it('says what went wrong', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.mocked(saving.saveSummary)
    .mockRejectedValueOnce(new Error('no'))
    .mockRejectedValueOnce(new GoogleError('offline', 0, ''))
    .mockRejectedValueOnce(new GoogleError('quota', 403, 'storageQuotaExceeded'));
  open();
  await button('Save to the vault').click();
  await expect
    .element(page.getByRole('alert').getByText(/^The summary was not saved/))
    .toBeVisible();
  await button('Save to the vault').click();
  await expect
    .element(page.getByRole('alert').getByText(/needs a connection to Google/))
    .toBeVisible();
  await button('Save to the vault').click();
  await expect
    .element(page.getByRole('alert').getByText(/^Your Google Drive is full/))
    .toBeVisible();
});

it('explains what is locked, and offers to unlock it', async () => {
  const [file] = v.model.items('vaultdoc');
  await v.docs.edit({ fileId: file?.id ?? '' }, (e) => e.set(['locks'], { v: 1 }));
  requestUnlock.value = async () => {
    fieldLock.value = testFieldLock();
    return true;
  };
  const root = open();
  await expect.element(page.getByText(/shows them as “Locked”/)).toBeVisible();
  await expect.element(page.getByText(/until you unlock them/)).toBeVisible();
  await expectAccessible(root);
  await button('Unlock').click();
  await expect.element(page.getByText(/A download shows them/)).toBeVisible();
  await page.getByRole('checkbox').click();
  await expect.element(page.getByText(/shows them as “Locked”/)).not.toBeInTheDocument();
});

it('only offers a download while the household can only be read', async () => {
  Object.assign(v, { editable: signal(false) });
  open();
  await expect.element(button('Download')).toBeVisible();
  await expect.element(button('Save to the vault')).not.toBeInTheDocument();
  await expect.element(page.getByText(/can only be read/)).toBeVisible();
});
