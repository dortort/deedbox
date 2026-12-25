import { signal } from '@preact/signals';
import { afterEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import * as manifests from '../../sharing/manifests.ts';
import { closeDialogs, DialogHost } from '../../shell/dialogs.tsx';
import { HouseholdsContext } from '../../shell/households.ts';
import type { Households } from '../../shell/households.ts';
import { ToastHost } from '../../shell/toasts.tsx';
import type { OpenVault } from '../../vault/open.ts';
import GrantsBanner from './GrantsBanner.tsx';

vi.mock('../../sharing/manifests.ts', { spy: true });
afterEach(closeDialogs);

function show(role = 'partial') {
  const ids = signal(['a', 'b']);
  vi.mocked(manifests.missingGrants).mockReturnValue(ids);
  vi.mocked(manifests.listedIn).mockReturnValue([
    ['folder', { kind: 'page', pageId: 'will' }],
    ['a', { kind: 'file', pageId: 'will' }],
    ['b', { kind: 'file', pageId: 'pat' }],
  ]);
  const grant = vi.mocked(manifests.requestGrants).mockImplementation(async (_, asked) => {
    ids.value = [];
    return { granted: asked, missing: [] };
  });
  const pick = vi.fn(async () => ['a']);
  const ingest = vi.fn(async (picked: string[]) => ({ found: picked, missing: [] }));
  const open = vi.fn(async () => {});
  const request = vi.fn(async () => {});
  const vault = {
    id: 'home',
    driveId: null,
    role: 'partial',
    app: { jobs: signal({ request }), picker: { pick } },
    feed: { ingest },
    model: {
      pages: signal(new Map([['will', { title: 'Last will' }]])),
      item: () => ({ name: 'Moss household' }),
      items: () => [{ capabilities: { canEdit: true } }],
      system: () => signal({ role: { v: role } }),
    },
  } as unknown as OpenVault;
  mount(
    <HouseholdsContext.Provider value={{ open } as unknown as Households}>
      <GrantsBanner vault={vault} />
      <h1>Home</h1>
      <DialogHost />
      <ToastHost />
    </HouseholdsContext.Provider>,
  );
  return { grant, pick, ingest, open, request };
}
const button = (name: string) => page.getByRole('button', { name, exact: true });

it('asks for everything with one button and goes away', async () => {
  const { grant, open, request } = show();
  await expect.element(page.getByText('2 items need access.')).toBeVisible();
  await expectAccessible();
  await userEvent.click(button('Give access'));
  await expect.element(page.getByText('Deedbox can open 2 more items now.')).toBeVisible();
  expect(grant.mock.lastCall?.[1]).toEqual(['a', 'b']);
  await expect.element(button('Give access')).not.toBeInTheDocument();
  await expect.element(page.getByRole('heading', { name: 'Home' })).toHaveFocus();
  expect(open).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledWith('links-expiry');
});

it('says so when nothing was picked, and what else there is', async () => {
  const { grant } = show();
  grant.mockResolvedValueOnce({ granted: [], missing: ['a', 'b'] });
  await userEvent.click(button('Give access'));
  await expect.element(page.getByText(/^Nothing was chosen/)).toMatchTextContent(/“Other ways”/);
  await expectAccessible();
  await userEvent.click(button('Give access'));
  await expect.element(page.getByText(/^Nothing was chosen/)).not.toBeInTheDocument();
});

it('stays when it fails', async () => {
  const { grant } = show();
  grant.mockRejectedValueOnce(new Error('offline'));
  await userEvent.click(button('Give access'));
  await expect.element(page.getByText(/^Deedbox could not get access/)).toBeVisible();
  await expect.element(button('Give access')).toBeEnabled();
});

it('opens the household again for a full member who had only a part of it', async () => {
  const { open } = show('full');
  await userEvent.click(button('Give access'));
  const ref = { id: 'home', name: 'Moss household', driveId: null, role: 'full' };
  await expect.poll(() => open.mock.calls).toEqual([[ref]]);
});

it('offers the folder instead', async () => {
  const { pick, ingest } = show();
  await userEvent.click(button('Other ways'));
  await expect.element(page.getByRole('link', { name: 'Last will' })).toBeVisible();
  await expectAccessible();
  await userEvent.click(button('Look through the folder instead'));
  await expect.poll(() => ingest.mock.calls).toEqual([[['a']]]);
  expect(pick).toHaveBeenCalledWith({ kind: 'browse', parent: 'folder' });
  await expect.element(page.getByText('Deedbox can open 1 more item now.')).toBeVisible();
});
