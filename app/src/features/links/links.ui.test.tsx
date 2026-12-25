import { signal } from '@preact/signals';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { addFile, memoryVault } from '../../../test/memoryVault.ts';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import { AppContext } from '../../app.ts';
import { deferred } from '../../core/testing.ts';
import { GoogleError } from '../../google/http.ts';
import * as links from '../../sharing/links.ts';
import type { MadeLink } from '../../sharing/links.ts';
import { closeDialogs, DialogHost, openDialog } from '../../shell/dialogs.tsx';
import { ToastHost } from '../../shell/toasts.tsx';
import type { ShareLink } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import { createPage } from '../../vault/ops/pages.ts';
import Links from './Links.tsx';

vi.mock('../../sharing/links.ts', async (original) => ({
  ...(await original<typeof links>()),
  createLink: vi.fn(),
  endLink: vi.fn(),
  linksOf: vi.fn(() => []),
}));

const createLink = vi.mocked(links.createLink);
const endLink = vi.mocked(links.endLink);
const HOUR = 3_600_000;
const PASSPHRASE = 'K7QM-2XVD-9RTB-4HNC-W3ZE';

let v: Awaited<ReturnType<typeof memoryVault>>;
let copied: string[];
beforeEach(async () => {
  vi.clearAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  copied = [];
  vi.spyOn(navigator.clipboard, 'writeText').mockImplementation(async (text) => {
    copied.push(text);
  });
  v = await memoryVault();
});
afterEach(closeDialogs);

const button = (name: string) => page.getByRole('button', { name, exact: true });
const dialog = (name: string) => page.getByRole('dialog', { name });
const at = (hours: number) => new Date(v.app.clock.now() + hours * HOUR).toISOString();

const linkTo = (o: Partial<ShareLink> = {}): ShareLink => ({
  sourceFileId: 'gone',
  name: 'Will.pdf',
  copyFileId: 'copy',
  permissionId: 'p1',
  url: 'https://drive.google.com/file/d/copy/view',
  recipient: null,
  passphrase: false,
  createdAt: at(-2),
  createdBy: 'ann',
  expiresAt: at(24),
  enforcedBy: 'app',
  status: 'active',
  ...o,
});

const made = (o: Partial<ShareLink> = {}, more: Partial<MadeLink> = {}): MadeLink => ({
  id: 'l1',
  link: linkTo(o),
  passphrase: null,
  emailFailed: false,
  ...more,
});

function show(node = <></>) {
  const app = { ...v.app, vault: signal<OpenVault | null>(v) };
  return mount(
    <AppContext.Provider value={app}>
      {node}
      <DialogHost />
      <ToastHost />
    </AppContext.Provider>,
  );
}

async function create(type = 'legal.will', size?: string) {
  const id = await createPage(v, { type, title: 'Papers' });
  const fileId = await addFile(v, id, 'Will.pdf');
  const file = v.model.files.value.get(fileId);
  if (!file) throw new Error('There is no such file');
  file.item.size = size ?? '1000';
  show();
  void openDialog(() => import('./CreateDialog.tsx'), { vault: v, file });
  await expect.element(dialog('Share link')).toBeVisible();
  return fileId;
}

describe('making a link', () => {
  it('asks for the address of one person first', async () => {
    const fileId = await create();
    await expect.element(page.getByRole('radio', { name: /One person/ })).toBeChecked();
    await expectAccessible();
    await button('Make link').click();
    await expect.element(page.getByText(/Enter an email address/)).toBeVisible();
    await expect.element(page.getByLabelText('Their email address')).toHaveFocus();
    expect(createLink).not.toHaveBeenCalled();

    createLink.mockResolvedValue(made({ recipient: 'bob@example.com', enforcedBy: 'drive' }));
    await page.getByLabelText('Their email address').fill(' bob@example.com ');
    await expect.element(page.getByText(/Enter an email address/)).not.toBeInTheDocument();
    await page.getByLabelText('How long').selectOptions('1 day');
    await button('Make link').click();
    await expect.element(dialog('Your link is ready')).toBeVisible();
    const [, wanted] = createLink.mock.calls[0] ?? [];
    expect(wanted).toMatchObject({
      fileId,
      recipient: 'bob@example.com',
      lasts: 'day',
      locked: false,
    });
    expect(wanted?.message(at(24))).toMatch(/^I am sharing a document with you\.\n\nIt can be/);
    await expect.element(page.getByText(/bob@example.com can open .* Google ends/)).toHaveFocus();
    await expectAccessible();
    await button('Copy link').click();
    expect(copied).toEqual(['https://drive.google.com/file/d/copy/view']);
    await button('Done').click();
    await expect.element(dialog('Your link is ready')).not.toBeInTheDocument();
  });

  it('shows the passphrase once and warns before it is gone', async () => {
    await create();
    createLink.mockResolvedValue(made({ passphrase: true }, { passphrase: PASSPHRASE }));
    await page.getByRole('radio', { name: /Anyone with the link/ }).click();
    await expect.element(page.getByLabelText('Their email address')).not.toBeInTheDocument();
    await page.getByRole('checkbox', { name: 'Lock with a passphrase' }).click();
    await button('Make link').click();
    await expect.element(page.getByText(PASSPHRASE)).toBeVisible();
    expect(createLink.mock.calls[0]?.[1]).toMatchObject({ recipient: null, locked: true });
    await expectAccessible();

    const mail = page.getByRole('link', { name: 'Write an email' }).element();
    const url = decodeURIComponent(mail.getAttribute('href') ?? '');
    expect(url).toMatch(/^mailto:\?subject=/);
    expect(url).toContain('https://drive.google.com/file/d/copy/view');
    expect(url).toContain('/unlock/');
    expect(url).not.toContain(PASSPHRASE);
    expect(url).not.toContain('Will');

    await button('Done').click();
    const warning = dialog('Close without copying the passphrase?');
    await warning.getByRole('button', { name: 'Cancel' }).click();
    await expect.element(page.getByText(PASSPHRASE)).toBeVisible();
    await button('Copy passphrase').click();
    expect(copied).toEqual([PASSPHRASE]);
    await button('Done').click();
    await expect.element(page.getByText(PASSPHRASE)).not.toBeInTheDocument();
  });

  it('insists on a passphrase for a document of Passwords', async () => {
    await create('passwords.code');
    const lock = page.getByRole('checkbox', { name: 'Lock with a passphrase' });
    await expect.element(lock).toBeChecked();
    await expect.element(lock).toBeDisabled();
    await expect.element(page.getByText(/This document needs a passphrase/)).toBeVisible();
  });

  it('offers no passphrase for what is too large', async () => {
    await create('legal.will', String(51 * 1024 ** 2));
    const lock = page.getByRole('checkbox', { name: 'Lock with a passphrase' });
    await expect.element(lock).toBeDisabled();
    await expect.element(page.getByText(/files of up to 50 MB/)).toBeVisible();
  });

  it.each([
    ['somebody with access', new links.LinkRefused('has-access'), /bob@example.com can open this/],
    [
      'an address that Google refuses',
      new GoogleError('invalid', 400, 'invalidSharingRequest'),
      /Google did not allow this/,
    ],
    ['a lost connection', new GoogleError('offline', 0, 'network'), /connection/],
    ['anything else', new Error('no'), /could not make the link/],
  ])('says why there is none: %s', async (_, error, text) => {
    await create();
    createLink.mockRejectedValue(error);
    await page.getByLabelText('Their email address').fill('bob@example.com');
    await button('Make link').click();
    await expect.element(page.getByRole('alert').getByText(text)).toBeVisible();
  });

  it('says that the rules of an organisation forbid a public link', async () => {
    await create();
    createLink.mockRejectedValue(new GoogleError('invalid', 400, 'invalidSharingRequest'));
    await page.getByRole('radio', { name: /Anyone with the link/ }).click();
    await button('Make link').click();
    await expect.element(page.getByRole('alert').getByText(/Share with one person/)).toBeVisible();
  });

  it('says when nobody was told', async () => {
    await create();
    const failed = made({ recipient: 'bob@old.example' }, { emailFailed: true });
    createLink.mockResolvedValue(failed);
    await page.getByLabelText('Their email address').fill('bob@old.example');
    await button('Make link').click();
    await expect.element(page.getByText(/could not send its email/)).toBeVisible();
  });

  it('shows how far it is, and ends a link that nobody waited for', async () => {
    await create();
    const { promise, resolve } = deferred<MadeLink>();
    createLink.mockImplementation((_, __, onStep) => {
      onStep?.('upload', 0.5);
      return promise;
    });
    await page.getByLabelText('Their email address').fill('bob@example.com');
    await button('Make link').click();
    await expect.element(page.getByRole('progressbar')).toHaveAttribute('value', '0.5');
    await expectAccessible();
    await button('Cancel').click();
    resolve(made());
    await vi.waitFor(() => expect(endLink).toHaveBeenCalledWith(v, 'l1'));
  });
});

describe('the list', () => {
  const list = (...all: ShareLink[]) => {
    vi.mocked(links.linksOf).mockReturnValue(all.map((link, i) => [`l${i}`, link]));
    return show(<Links />);
  };
  const titles = () =>
    page
      .getByRole('listitem')
      .elements()
      .map((row) => row.querySelector('h2')?.textContent);

  it('says how to make the first one', async () => {
    list(linkTo({ status: 'ended' }));
    await expect.element(page.getByText('No active links')).toBeVisible();
    await expectAccessible();
  });

  it('puts what needs somebody first, and says who ends what', async () => {
    const waiting = { status: 'pendingDelete' } as const;
    list(
      linkTo({ name: 'Left.pdf', createdBy: 'ben', ...waiting }),
      linkTo({ name: 'Open.pdf', recipient: 'bob@example.com', enforcedBy: 'drive' }),
      linkTo({ name: 'Over.pdf', expiresAt: at(-1), passphrase: true }),
      linkTo({ name: 'New.pdf', permissionId: '', createdAt: at(0), ...waiting }),
      linkTo({ name: 'Broken.pdf', permissionId: '', ...waiting }),
    );
    await expect.element(page.getByText('Overdue')).toBeVisible();
    expect(titles()).toEqual(['Over.pdf', 'Broken.pdf', 'New.pdf', 'Open.pdf', 'Left.pdf']);
    const row = (name: string) => page.getByRole('listitem').filter({ hasText: name });
    await expect.element(row('Over.pdf').getByText(/can still be opened/)).toBeVisible();
    await expect.element(row('Over.pdf').getByText('Passphrase')).toBeVisible();
    await expect.element(row('Open.pdf').getByText(/Google ends the access/)).toBeVisible();
    await expect
      .element(row('Left.pdf').getByText(/when a former member next opens/))
      .toBeVisible();
    const actions = (name: string) => row(name).getByRole('button').elements().length;
    const all = ['Open.pdf', 'Over.pdf', 'Broken.pdf', 'New.pdf', 'Left.pdf'];
    expect(all.map(actions)).toEqual([2, 1, 1, 0, 0]);
    await expectAccessible();
  });

  it('turns red while somebody looks at it', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const now = v.app.clock.now();
      list(linkTo({ expiresAt: at(1) }));
      await expect.element(page.getByText('Active', { exact: true })).toBeVisible();
      vi.spyOn(v.app.clock, 'now').mockReturnValue(now + HOUR);
      await vi.waitFor(() => {
        vi.advanceTimersByTime(30_000);
        expect(page.getByText('Overdue').elements()).toHaveLength(1);
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('ends a link once that is confirmed', async () => {
    list(linkTo());
    await button('End now: Will.pdf').click();
    await expectAccessible();
    await dialog('End this link?').getByRole('button', { name: 'Cancel' }).click();
    expect(endLink).not.toHaveBeenCalled();
    await button('End now: Will.pdf').click();
    await dialog('End this link?').getByRole('button', { name: 'End now' }).click();
    await expect.element(page.getByText('The link has ended.')).toBeVisible();
    expect(endLink).toHaveBeenCalledWith(v, 'l0');
  });

  it('says why a copy that is out of reach cannot be ended here', async () => {
    list(linkTo({ createdBy: 'ben' }));
    endLink.mockRejectedValueOnce(new GoogleError('no-access', 404, 'notFound'));
    await button('End now: Will.pdf').click();
    await dialog('End this link?').getByRole('button', { name: 'End now' }).click();
    await expect.element(page.getByText(/has no access to this copy/)).toBeVisible();
  });
});
