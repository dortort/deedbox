import { signal } from '@preact/signals';
import { afterEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import { AppContext } from '../../app.ts';
import type { App } from '../../app.ts';
import { readCopies } from '../../offline/copies.ts';
import type { Copy } from '../../offline/copies.ts';
import { OfflineMark } from '../../offline/OfflineMark.tsx';
import type { Cache } from '../../store/cache.ts';
import { Card } from '../../ui/Card.tsx';
import StoragePanel from './StoragePanel.tsx';

const copy = (fileId: string): Copy => ({
  fileId,
  vaultId: 'v',
  md5: fileId,
  size: 1.5 * 1024 ** 2,
  usedAt: '2027-01-01T00:00:00.000Z',
  critical: true,
});

const copies = signal<Copy[]>([]);
const cache = { blobs: async () => copies.value } as unknown as Cache;

function show(persisted: boolean, agrees = true) {
  vi.spyOn(navigator.storage, 'estimate').mockResolvedValue({ usage: 9 * 1024 ** 2, quota: 1e9 });
  vi.spyOn(navigator.storage, 'persisted').mockResolvedValue(persisted);
  const persist = vi.spyOn(navigator.storage, 'persist').mockResolvedValue(agrees);
  mount(
    <AppContext.Provider value={{ cache } as App}>
      <Card title="On this device">
        <StoragePanel />
      </Card>
      <OfflineMark fileId="passport" />
    </AppContext.Provider>,
  );
  return persist;
}

afterEach(() => vi.restoreAllMocks());

it('says how much is kept, and marks what can be read offline', async () => {
  copies.value = [];
  show(true);
  const panel = page.getByRole('region', { name: 'On this device' });
  await expect.element(panel).toMatchTextContent(/No documents are kept on this device yet\./);
  await expect.element(panel).toMatchTextContent(/has agreed/);
  expect(page.getByRole('button').elements()).toEqual([]);
  await expect.element(page.getByText('Available offline')).not.toBeInTheDocument();

  copies.value = [copy('passport'), copy('will')];
  await readCopies(cache);
  await expect
    .element(panel)
    .toMatchTextContent(/2 documents are kept on this device, 3 MB in total\. Deedbox uses 9 MB/);
  await expect.element(page.getByText('Available offline')).toBeVisible();
  await expectAccessible();
});

it('asks the browser to keep it, and says what it answered', async () => {
  const persist = show(false, false);
  await expect.element(page.getByRole('status')).toMatchTextContent(/may delete/);
  const button = page.getByRole('button', { name: 'Ask the browser to keep it' });
  await expectAccessible();
  await userEvent.click(button);
  await expect.element(page.getByRole('status')).toMatchTextContent(/did not agree/);
  persist.mockResolvedValue(true);
  await userEvent.click(button);
  await expect.element(page.getByRole('status')).toMatchTextContent(/has agreed/);
  await expect.element(button).not.toBeInTheDocument();
});
