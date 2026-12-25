import { signal } from '@preact/signals';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { memoryVault } from '../../../test/memoryVault.ts';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import type { Json } from '../../core/json.ts';
import type { TestClock } from '../../core/testing.ts';
import type { SlotProps } from '../../feature.ts';
import { panelsFor } from '../../features.ts';
import type { PdfDoc } from '../../pdf/doc.ts';
import { renderPdf } from '../../pdf/render.ts';
import { saveBlob } from '../../preview/download.ts';
import { printBlob } from '../../preview/print.ts';
import { closeDialogs, DialogHost } from '../../shell/dialogs.tsx';
import { ToastHost } from '../../shell/toasts.tsx';
import { fieldLock, isLocking, requestUnlock } from '../../vault/fieldLock.ts';
import { groupsOf, newCode } from '../../vault/fieldLockCode.ts';
import { newLocks } from '../../vault/fieldLockKeys.ts';
import type { Member } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import { createPage } from '../../vault/ops/pages.ts';
import { sealVault } from '../../vault/seal.ts';
import { writeTags } from '../../vault/tags.ts';
import feature from './feature.ts';
import NoticeBanner from './NoticeBanner.tsx';
import OfferCard from './OfferCard.tsx';
import Section from './Section.tsx';
import { overtaken, work } from './work.ts';

vi.mock('../../pdf/render.ts', () => ({ renderPdf: vi.fn() }));
vi.mock('../../preview/print.ts', () => ({ printBlob: vi.fn() }));
vi.mock('../../preview/download.ts', () => ({ saveBlob: vi.fn() }));
// The file history it cleans is only in the fake Google, where its own tests run.
vi.mock(import('../../vault/seal.ts'), async (original) => ({
  ...(await original()),
  sealVault: vi.fn(async () => {}),
}));

const FIRST = 'heron under the harbour roof';
const SECOND = 'lantern beside the old mill';

let v: Awaited<ReturnType<typeof memoryVault>>;
const cleanups: (() => void)[] = [];
beforeEach(async () => {
  v = await memoryVault();
  vi.mocked(renderPdf)
    .mockReset()
    .mockResolvedValue(new Blob(['sheet']));
  vi.mocked(printBlob).mockReset().mockResolvedValue(true);
  vi.mocked(saveBlob).mockReset();
  vi.mocked(sealVault).mockReset().mockResolvedValue();
});
afterEach(() => {
  closeDialogs();
  for (const clean of cleanups.splice(0)) clean();
  vi.restoreAllMocks();
});

const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true });
const field = (name: string) => page.getByLabelText(name, { exact: true });
const text = (value: string | RegExp) => page.getByText(value);
const advance = (ms: number) => (v.app.clock as TestClock).advance(ms);
const locks = () => v.model.vault.peek()?.locks?.v;

function Notices() {
  const shown = panelsFor('banner', { vault: v }, [feature]).length > 0;
  return shown ? <NoticeBanner vault={v} /> : null;
}

function start(over: Partial<OpenVault> = {}) {
  Object.assign(v, over);
  const stop = feature.start?.({ ...v.app, vault: signal<OpenVault | null>(v) });
  if (typeof stop === 'function') cleanups.push(stop);
  mount(
    <>
      <Notices />
      <h1>Settings</h1>
      <Section vault={v} />
      <DialogHost />
      <ToastHost />
    </>,
  );
}

/** As it is after a reload: turned on, and locked. */
async function turnedOn(over: { off?: true } = {}): Promise<string> {
  const code = await newCode();
  const config = await newLocks({ passphrase: FIRST, code }, null, '2027-01-01T00:00:00.000Z');
  const [file] = v.model.items('vaultdoc');
  await v.docs.edit({ fileId: file?.id ?? '' }, (e) => e.set(['locks'], { ...config, ...over }));
  // Google Drive has to confirm the key before it is used.
  await v.docs.flush();
  await advance(120_000);
  return code;
}

/**
 * Drive is asked a minute after the change has reached it. On a busy machine that is after a clock
 * that is put forward only once.
 */
const confirmed = () =>
  vi.waitFor(async () => {
    await advance(30_000);
    expect(text(/^Unlocked in this tab/).query()).not.toBeNull();
  }, 10_000);

const codeOnSheet = (): string => {
  const [doc] = vi.mocked(renderPdf).mock.lastCall as [PdfDoc, AbortSignal];
  const qr = doc.blocks.find(({ kind }) => kind === 'qr') as { value: string };
  return qr.value;
};

async function choose(passphrase: string, again = passphrase) {
  await field('New passphrase').fill(passphrase);
  await field('Passphrase again').fill(again);
}

async function checkSheet() {
  const label = page.getByLabelText(/^Group \d of the recovery code/);
  const id = label.element().id;
  const name = document.querySelector(`label[for="${id}"]`)?.textContent ?? '';
  await label.fill(groupsOf(codeOnSheet())[Number(/\d/.exec(name)?.[0]) - 1] ?? '');
}

async function unlockWith(passphrase: string) {
  await field('Passphrase').fill(passphrase);
  await page.getByRole('dialog').getByRole('button', { name: 'Unlock', exact: true }).click();
}

describe('setting up', () => {
  it('goes on only with a good passphrase, a sheet and proof that it can be read', async () => {
    start();
    await button('Set up').click();
    await expect.element(text(/already downloaded still have the details/)).toBeVisible();
    await button('Continue').click();
    await expect.element(text(/Tell it to them in person/)).toHaveFocus();

    await choose('maple under oak', 'maple under oaks');
    await button('Continue').click();
    await expect.element(text('The two are not the same.')).toBeVisible();
    await choose('heron heron heron');
    await expect.element(text(/It repeats itself/)).toBeVisible();
    await expectAccessible();
    await choose(FIRST);
    await button('Continue').click();

    await button('Continue').click();
    await expect.element(text('Print or download the sheet first.')).toBeVisible();
    vi.mocked(renderPdf).mockRejectedValueOnce(new Error('no fonts'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await button('Print the sheet').click();
    await expect.element(text('The sheet could not be made. Try again.')).toBeVisible();
    await button('Continue').click();
    await expect.element(button('Print the sheet')).toBeVisible();
    await button('Print the sheet').click();
    await vi.waitFor(() => expect(printBlob).toHaveBeenCalledOnce());
    // The code is only on the paper.
    for (const group of groupsOf(codeOnSheet()))
      expect(document.body.textContent).not.toContain(group);
    await vi.waitFor(async () => {
      await button('Continue').click();
      await expect.element(text(/^Take the sheet you have just/), { timeout: 100 }).toHaveFocus();
    });

    await page.getByLabelText(/^Group \d/).fill('UUUU');
    await button('Turn on').click();
    await expect.element(text(/^This is not group \d on the sheet/)).toBeVisible();
    expect(locks()).toBeUndefined();
    await checkSheet();
    await button('Turn on').click();
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
    expect(isLocking(v.model.vault.peek())).toBe(true);
    await expect.element(text(/^Checking with Google Drive/)).toBeVisible();
    expect(document.activeElement).not.toBe(document.body);

    await confirmed();
    await vi.waitFor(() => expect(sealVault).toHaveBeenCalled());
    await expect.element(text(/^Checking with Google Drive/)).not.toBeInTheDocument();
  });

  it('downloads the same sheet again after going back', async () => {
    start();
    await button('Set up').click();
    await button('Continue').click();
    await choose(FIRST);
    await button('Continue').click();
    await button('Download the sheet').click();
    await vi.waitFor(() =>
      expect(saveBlob).toHaveBeenCalledWith(expect.any(Blob), 'Deedbox recovery sheet.pdf'),
    );
    const code = codeOnSheet();
    await button('Back').click();
    await expect.element(field('New passphrase')).toHaveValue(FIRST);
    await button('Continue').click();
    await button('Download the sheet').click();
    await vi.waitFor(() => expect(renderPdf).toHaveBeenCalledTimes(2));
    expect(codeOnSheet()).toBe(code);
  });
});

describe('unlocking', () => {
  it('asks once, says what is wrong, and stays locked when somebody gives up', async () => {
    await turnedOn();
    start();
    await expect.element(text('Locked on this device')).toBeVisible();
    const first = requestUnlock.value?.();
    const second = requestUnlock.value?.();
    await expect.element(page.getByRole('dialog')).toBeVisible();
    expect(page.getByRole('dialog').elements()).toHaveLength(1);
    await expect.element(field('Passphrase')).toHaveFocus();
    await unlockWith(SECOND);
    await expect.element(text('This is not the passphrase.')).toBeVisible();
    await expectAccessible();
    await button('Cancel').click();
    await expect(first).resolves.toBe(false);
    await expect(second).resolves.toBe(false);
    expect(fieldLock.peek()).toBeNull();

    const third = requestUnlock.value?.();
    await unlockWith(FIRST);
    await expect(third).resolves.toBe(true);
    await expect(requestUnlock.value?.()).resolves.toBe(true);
    await button('Lock now').click();
    expect(fieldLock.peek()).toBeNull();
    await expect.element(text('Locked on this device')).toBeVisible();
    expect(document.activeElement).not.toBe(document.body);
  });

  it('opens with the sheet, and offers a new passphrase', async () => {
    const code = await turnedOn();
    start();
    await button('Unlock').click();
    await button('Use the recovery sheet').click();
    await expect.element(field('Recovery code')).toHaveFocus();
    const codeUnlock = page
      .getByRole('dialog')
      .getByRole('button', { name: 'Unlock', exact: true });
    await field('Recovery code').fill(await newCode());
    await codeUnlock.click();
    await expect.element(text(/This code is from another sheet/)).toBeVisible();
    const typo = code.startsWith('A') ? `B${code.slice(1)}` : `A${code.slice(1)}`;
    await field('Recovery code').fill(typo);
    await codeUnlock.click();
    await expect.element(text(/typing mistake/)).toBeVisible();
    await field('Recovery code').fill(code.toLowerCase());
    await codeUnlock.click();
    await expect.element(text(/Choose a new passphrase/)).toBeVisible();
    await choose(SECOND);
    await button('Save').click();
    await expect.element(text(/^Passphrase changed/)).toBeVisible();
    await button('Lock now').click();
    await button('Unlock').click();
    await unlockWith(SECOND);
    await expect.element(text(/^Unlocked in this tab/)).toBeVisible();
  });

  it('is not possible for somebody who only sees some records', async () => {
    await turnedOn();
    start({ role: 'partial' });
    expect(requestUnlock.value).toBeNull();
    const props = { vault: v } as unknown as SlotProps['settings.section'];
    expect(panelsFor('settings.section', props, [feature])).toEqual([]);
    expect(panelsFor('banner', { vault: v }, [feature])).toEqual([]);
    await expect.element(text('Locked fields')).not.toBeInTheDocument();
  });

  it('ends when another device has made a new key', async () => {
    await turnedOn();
    start();
    await button('Unlock').click();
    await unlockWith(FIRST);
    await expect.element(text(/^Unlocked in this tab/)).toBeVisible();
    await turnedOn();
    await expect.element(text('Locked on this device')).toBeVisible();
    expect(fieldLock.peek()).toBeNull();
  });
});

describe('changing', () => {
  it('a new passphrase needs the one of now', async () => {
    await turnedOn();
    start();
    await button('Change passphrase').click();
    await field('Passphrase of now').fill(SECOND);
    await choose('another heron at the old mill');
    await button('Save').click();
    await expect.element(text('This is not the passphrase.')).toBeVisible();
    await field('Passphrase of now').fill(FIRST);
    await button('Save').click();
    await expect.element(text(/^Passphrase changed/)).toBeVisible();
  });

  it('a new key comes with a new sheet', async () => {
    await turnedOn();
    const { kid } = locks() ?? {};
    start();
    await button('Make a new key').click();
    await field('Passphrase of now').fill(SECOND);
    await button('Continue').click();
    await expect.element(text('This is not the passphrase.')).toBeVisible();
    await field('Passphrase of now').fill(FIRST);
    await button('Continue').click();
    await choose(SECOND);
    await button('Continue').click();
    await button('Download the sheet').click();
    await vi.waitFor(() => expect(saveBlob).toHaveBeenCalled());
    await button('Continue').click();
    await expect.element(text(/^Take the sheet/)).toBeVisible();
    await checkSheet();
    await page.getByRole('dialog').getByRole('button', { name: 'Make a new key' }).click();
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
    expect(locks()?.kid).not.toBe(kid);
    expect(Object.keys(locks()?.previous ?? {})).toEqual([kid]);
  });

  it('turning off asks, and can be taken back', async () => {
    await turnedOn();
    start();
    await button('Turn off').click();
    await unlockWith(FIRST);
    const sure = page.getByRole('dialog', { name: 'Turn locked fields off?' });
    await expect.element(sure).toBeVisible();
    await sure.getByRole('button', { name: 'Cancel' }).click();
    expect(isLocking(v.model.vault.peek())).toBe(true);
    await button('Turn off').click();
    await sure.getByRole('button', { name: 'Turn off' }).click();
    await expect.element(text(/Your passphrase and your recovery sheet still work/)).toBeVisible();
    expect(isLocking(v.model.vault.peek())).toBe(false);
    await expect.element(button('Set up from the start')).toBeVisible();
    await button('Turn on again').click();
    await expect.element(text(/^Checking with Google Drive/)).toBeVisible();
    expect(isLocking(v.model.vault.peek())).toBe(true);
    await confirmed();
  });

  describe('setting up anew', () => {
    const isLost = page.getByLabelText(/^I have neither/);
    const anew = async () => {
      await choose(SECOND);
      await button('Continue').click();
      await button('Download the sheet').click();
      await vi.waitFor(() => expect(saveBlob).toHaveBeenCalled());
      await button('Continue').click();
      await expect.element(text(/^Take the sheet/)).toBeVisible();
      await checkSheet();
      await button('Turn on').click();
      await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
    };

    it('asks for what was in use before', async () => {
      const code = await turnedOn({ off: true });
      const { kid } = locks() ?? {};
      start();
      await button('Set up from the start').click();
      await button('Continue').click();
      await expect.element(text('This is not the passphrase.')).toBeVisible();
      await field('Old passphrase').fill(SECOND);
      await button('Continue').click();
      await expect.element(text('This is not the passphrase.')).toBeVisible();
      await button('Use the recovery sheet').click();
      await field('Old recovery code').fill(code);
      await button('Continue').click();
      await anew();
      expect(Object.keys(locks()?.previous ?? {})).toEqual([kid]);
    });

    it('says what is lost without it', async () => {
      await turnedOn({ off: true });
      start();
      await button('Set up from the start').click();
      await isLost.click();
      await expect.element(text(/^Then such details stay locked for good/)).toBeVisible();
      await expect.element(field('Old passphrase')).not.toBeInTheDocument();
      await expectAccessible();
      await isLost.click();
      await expect.element(field('Old passphrase')).toBeVisible();
      await isLost.click();
      await button('Continue').click();
      await anew();
      expect(locks()?.off).toBeUndefined();
      expect(locks()?.previous).toBeUndefined();
    });
  });
});

describe('what it says elsewhere', () => {
  const offers = (over: object = {}) => {
    const record = v.model.pages.peek().get('alarm');
    const props = { vault: v, page: record, ...over } as unknown as SlotProps['page.section'];
    return panelsFor('page.section', props, [feature]).length;
  };

  it('is offered with the first record in Passwords until somebody says no', async () => {
    await createPage(v, { id: 'alarm', type: 'passwords.code', title: 'Alarm' });
    await createPage(v, { id: 'home', type: 'insurance.home', title: 'Home' });
    expect(offers()).toBe(1);
    expect(offers({ page: v.model.pages.peek().get('home') })).toBe(0);
    const record = v.model.pages.peek().get('alarm');
    mount(
      <>
        <h1 tabIndex={-1}>Alarm</h1>
        <OfferCard {...({ vault: v, page: record } as unknown as SlotProps['page.section'])} />
      </>,
    );
    await expectAccessible();
    await button('Not now').click();
    await vi.waitFor(() => expect(offers()).toBe(0));
    await expect.element(page.getByRole('heading', { name: 'Alarm' })).toHaveFocus();
  });

  it('is not offered when it is on, or was on', async () => {
    await createPage(v, { id: 'alarm', type: 'passwords.code', title: 'Alarm' });
    await turnedOn({ off: true });
    expect(offers()).toBe(0);
  });

  it('shows how far it is', async () => {
    await turnedOn();
    start();
    work.value = { step: 'seal', done: 3, total: 12 };
    await expect.element(text('Locking what is stored')).toBeVisible();
    await expect.element(page.getByRole('progressbar')).toHaveAttribute('value', '3');
    await expectAccessible();
  });

  it('says that somebody else’s passphrase counts', async () => {
    start();
    overtaken.value = 'passphrase';
    await expect.element(text(/The passphrase you have just chosen does not work/)).toBeVisible();
    overtaken.value = 'locks';
    await expect.element(text(/your recovery sheet do not work/)).toBeVisible();
    await userEvent.click(button('Dismiss').first());
    await expect.element(text(/their change counts/)).not.toBeInTheDocument();
    await expect.element(page.getByRole('heading', { name: 'Settings' })).toHaveFocus();
  });

  describe('while somebody outside may still have the key', () => {
    const member = (role: Member['role']) => ({ v: { role, email: 'bob@example.com' } });
    const outside = text(/^Somebody who could unlock your sensitive details is no longer/);
    const banner = page.getByRole('status').filter({ hasText: 'no longer a full member' });
    const change = async (path: string[], value: Json) => {
      const [file] = v.model.items('vaultdoc');
      await v.docs.edit({ fileId: file?.id ?? '' }, (e) => e.set(path, value));
    };
    /** Bob has unlocked them as a full member. */
    const withBob = async () => {
      const appProperties = writeTags({ kind: 'access', vault: v.id });
      const members = { ann: member('owner'), bob: member('full') };
      const doc = JSON.stringify({ schema: 1, kind: 'access', members });
      const meta = { name: 'access.json', parents: ['folder-system'], appProperties };
      await v.feed.ingest([await v.app.drive.createText(meta, doc)]);
      await turnedOn();
      await change(['unlocked', 'bob'], locks()?.kid ?? '');
    };
    const bobIs = async (role: Member['role']) => {
      const [file] = v.model.items('access');
      await v.docs.edit({ fileId: file?.id ?? '' }, (e) =>
        e.set(['members', 'bob'], member(role).v as unknown as Json),
      );
    };

    it('suggests a new key once they have left, and not before', async () => {
      await withBob();
      start();
      await expect.element(text('Locked on this device')).toBeVisible();
      await expect.element(outside).not.toBeInTheDocument();
      await bobIs('partial');
      await expect.element(outside).toBeVisible();
      await expectAccessible();
      await banner.getByRole('button', { name: 'Make a new key' }).click();
      await expect.element(page.getByRole('dialog', { name: 'Make a new key' })).toBeVisible();
      await button('Cancel').click();
      await expect.element(banner.getByRole('button', { name: 'Make a new key' })).toHaveFocus();
      // It is not Bob's key any more.
      await turnedOn();
      await expect.element(outside).not.toBeInTheDocument();
    });

    it('can be dismissed for this key, and keeps the focus on the page', async () => {
      await withBob();
      await bobIs('partial');
      start();
      await banner.getByRole('button', { name: 'Dismiss' }).click();
      await expect.element(outside).not.toBeInTheDocument();
      await expect.element(page.getByRole('heading', { name: 'Settings' })).toHaveFocus();
      await turnedOn();
      await change(['unlocked', 'bob'], locks()?.kid ?? '');
      await expect.element(outside).toBeVisible();
    });

    it.each<OpenVault['role']>(['full', 'partial'])('%s', async (role) => {
      await withBob();
      await bobIs('partial');
      Object.assign(v, { role });
      expect(panelsFor('banner', { vault: v }, [feature])).toHaveLength(role === 'full' ? 1 : 0);
    });
  });

  it('tells how many documents wait for the key', async () => {
    await createPage(v, {
      id: 'alarm',
      type: 'passwords.code',
      title: 'Alarm',
      fields: { code: 'maple-4711' },
    });
    await turnedOn();
    start();
    await expect
      .element(text(/^1 document has sensitive details that are not locked/))
      .toBeVisible();
    await expectAccessible();
  });
});
