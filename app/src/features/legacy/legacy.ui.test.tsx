import { signal } from '@preact/signals';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { memoryVault } from '../../../test/memoryVault.ts';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import { AppContext } from '../../app.ts';
import { deferred } from '../../core/testing.ts';
import { GoogleError } from '../../google/http.ts';
import { designeeOf } from '../../legacy/designee.ts';
import * as kits from '../../legacy/kit.ts';
import * as download from '../../preview/download.ts';
import { putMember } from '../../sharing/roster.ts';
import { closeDialogs, DialogHost } from '../../shell/dialogs.tsx';
import { ToastHost } from '../../shell/toasts.tsx';
import type { OpenVault } from '../../vault/open.ts';
import { createPage } from '../../vault/ops/pages.ts';
import { writeTags } from '../../vault/tags.ts';
import HomeCard from './HomeCard.tsx';
import Legacy from './Legacy.tsx';
import { confirmSetup, name as nameSomebody } from './setup.ts';

vi.mock('../../legacy/kit.ts', () => ({ makeKit: vi.fn() }));
vi.mock('../../preview/download.ts', () => ({ saveBlob: vi.fn() }));

const cleo = { name: 'Cleo Rivers', email: 'cleo@example.com', pageId: null };
let v: Awaited<ReturnType<typeof memoryVault>>;
beforeEach(async () => {
  vi.clearAllMocks();
  v = await memoryVault();
  const appProperties = writeTags({ kind: 'access', vault: v.id });
  const doc = { schema: 1, kind: 'access', members: {} };
  const m = { name: 'access.json', parents: ['folder-system'], appProperties };
  await v.feed.ingest([await v.app.drive.createText(m, JSON.stringify(doc))]);
  await putMember(v, v.me, { name: 'Ann', email: 'ann@example.com', role: 'owner' });
});
afterEach(closeDialogs);

function open(over: Partial<OpenVault> = {}) {
  Object.assign(v, over);
  const app = { ...v.app, vault: signal<OpenVault | null>(v) };
  return mount(
    <AppContext.Provider value={app}>
      <Legacy />
      <DialogHost />
      <ToastHost />
    </AppContext.Provider>,
  );
}

const button = (name: string) => page.getByRole('button', { name, exact: true });
const card = (name: string) => page.getByRole('region', { name });
const who = () => card('Who it is for');
const field = (name: RegExp | string) => page.getByRole('textbox', { name });
/** Moves the date of the last confirmation, as if time had passed. */
const longAgo = async () => {
  const { id, agreement } = designeeOf(v) ?? {};
  if (!id || !agreement) throw new Error('nobody is named');
  const confirmedAt = new Date(v.app.clock.now() - 366 * 86_400_000).toISOString();
  await putMember(v, id, { legacy: { ...agreement, confirmedAt } });
};

it('names somebody from their record, and says what is missing', async () => {
  await createPage(v, {
    id: 'cleo',
    type: 'family.person',
    title: 'Cleo Rivers',
    fields: { email: 'cleo@example.com' },
  });
  const root = open();
  await expect
    .element(card('Set it up with Google').getByText('Name somebody first.'))
    .toBeVisible();
  await expect.element(card('Print the kit')).not.toBeInTheDocument();
  await expectAccessible(root);
  await button('Name somebody').click();
  await button('Save').click();
  await expect.element(page.getByText('Enter a name')).toBeVisible();
  await expect.element(page.getByText(/^Enter an email address/)).toBeVisible();
  await expect.element(field('Name')).toHaveFocus();
  await expectAccessible();
  await field('Name').fill('Me');
  await field('Email address').fill('ANN@example.com');
  await expect.element(page.getByText(/^This is your own address/)).toBeVisible();
  await page.getByRole('combobox', { name: /Their record/ }).click();
  await page.getByRole('option', { name: /Cleo Rivers/ }).click();
  await expect.element(field('Email address')).toHaveValue('cleo@example.com');
  await userEvent.keyboard('{Tab}{Enter}');
  await expect.element(who().getByText('No access now')).toBeVisible();
  await expect.poll(() => document.activeElement?.textContent).toMatch(/^Cleo Rivers/);
  await expect.element(page.getByRole('link', { name: 'Open their record' })).toBeVisible();
  expect(designeeOf(v)?.member).toMatchObject({ ...cleo, pageId: 'cleo' });
});

it('wants every step and the wait before the setup counts', async () => {
  await nameSomebody(v, cleo);
  const root = open();
  const manager = page.getByRole('link', { name: /^Open Inactive Account Manager/ });
  await expect.element(manager).toHaveAttribute('href', 'https://myaccount.google.com/inactive');
  await expect.element(manager).toHaveAttribute('target', '_blank');
  await button('I have set this up').click();
  await expect.element(page.getByText(/^Go through all the steps first/)).toBeVisible();
  await expect.element(page.getByText('Choose the time that you set at Google')).toBeVisible();
  await expect.element(page.getByRole('checkbox', { name: /how long Google/ })).toHaveFocus();
  await expectAccessible(root);
  for (const box of card('Set it up with Google').getByRole('checkbox').all()) await box.click();
  await expect.element(page.getByText(/^Go through all/)).not.toBeInTheDocument();
  await button('I have set this up').click();
  await expect.element(page.getByRole('combobox', { name: /How long/ })).toHaveFocus();
  await page.getByRole('combobox', { name: /How long/ }).selectOptions('6 months');
  await button('I have set this up').click();
  await expect.element(page.getByText(/Google waits 6 months\.$/)).toBeVisible();
  expect(designeeOf(v)?.agreement.waitMonths).toBe(6);
  expect(root.contains(document.activeElement)).toBe(true);
  await expectAccessible(root);
  await button('Go through the steps again').click();
  await expect.element(button('I have set this up')).toBeVisible();
  await expect.element(page.getByRole('combobox', { name: /How long/ })).toHaveValue('6');
});

it('asks for a review after a year, on Home too, and takes the answer', async () => {
  await nameSomebody(v, cleo);
  await confirmSetup(v, 6);
  await longAgo();
  const home = mount(<HomeCard vault={v} />);
  await expect.element(page.getByText(/^It is a year since you checked that Cleo/)).toBeVisible();
  await expect
    .element(page.getByRole('link', { name: 'Check it now' }))
    .toHaveAttribute('href', expect.stringMatching(/#\/legacy$/));
  await expectAccessible(home);
  home.remove();
  const root = open();
  await expect.element(page.getByText(/Is Cleo Rivers still the right person/)).toBeVisible();
  await expectAccessible(root);
  await button('Everything is still right').click();
  await expect.element(page.getByText('Confirmed for another year.')).toBeVisible();
  await expect.element(button('Everything is still right')).not.toBeInTheDocument();
});

it('names somebody else, or nobody', async () => {
  await nameSomebody(v, cleo);
  await confirmSetup(v, 6);
  open();
  await button('Change').click();
  await expect.element(page.getByText(/also remove Cleo Rivers in Google’s/)).toBeVisible();
  await field('Name').fill('Dana Lee');
  await field('Email address').fill('dana@example.com');
  await button('Save').click();
  await expect.element(who().getByText('Dana Lee')).toBeVisible();
  await expect.element(button('I have set this up')).toBeVisible();
  await button('Remove').click();
  const asks = page.getByRole('dialog', { name: 'Remove Dana Lee?' });
  await expectAccessible();
  await asks.getByRole('button', { name: 'Remove' }).click();
  await expect.element(button('Name somebody')).toBeVisible();
  expect(who().element().contains(document.activeElement)).toBe(true);
  expect(designeeOf(v)).toBeNull();
});

it('makes the kit, can be stopped, and says what went wrong', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  await nameSomebody(v, cleo);
  const made = deferred<Blob>();
  const signals: AbortSignal[] = [];
  vi.mocked(kits.makeKit)
    .mockImplementationOnce((_, { onProgress }, stop) => {
      onProgress?.(0.5);
      return new Promise((_resolve, reject) => {
        if (!stop) return;
        signals.push(stop);
        stop.addEventListener('abort', () => reject(stop.reason));
      });
    })
    .mockRejectedValueOnce(new GoogleError('offline', 0, ''))
    .mockRejectedValueOnce(new Error('no'))
    .mockReturnValueOnce(made.promise);
  const root = open();
  await button('Make the kit').click();
  await expect.element(page.getByText('Saving the Family summary…')).toBeVisible();
  await expect.element(button('Make the kit')).toHaveAttribute('aria-disabled', 'true');
  await expectAccessible(root);
  await button('Cancel').click();
  await expect.element(button('Make the kit')).toHaveFocus();
  expect(signals.map(({ aborted }) => aborted)).toEqual([true]);
  expect(root.querySelector('[role=alert]')).toBeNull();
  await button('Make the kit').click();
  await expect
    .element(page.getByRole('alert').getByText(/needs a connection to Google/))
    .toBeVisible();
  await button('Make the kit').click();
  await expect
    .element(page.getByRole('alert').getByText(/^The kit could not be made/))
    .toBeVisible();
  await page.getByRole('checkbox', { name: /^Include sensitive details/ }).click();
  await button('Make the kit').click();
  const pdf = new Blob(['pdf']);
  made.resolve(pdf);
  await expect.element(page.getByText(/^The kit is in your downloads/)).toBeVisible();
  expect(vi.mocked(download.saveBlob).mock.calls).toEqual([[pdf, 'Legacy kit.pdf']]);
  expect(vi.mocked(kits.makeKit).mock.lastCall?.[1]).toMatchObject({ sensitive: false });
});

it('asks for the recovery sheet when fields are locked', async () => {
  await nameSomebody(v, cleo);
  open();
  await expect.element(page.getByText(/recovery sheet/)).not.toBeInTheDocument();
  const [file] = v.model.items('vaultdoc');
  await v.docs.edit({ fileId: file?.id ?? '' }, (e) => e.set(['locks'], { v: 1 }));
  await expect.element(page.getByText(/Put the recovery sheet with the kit/)).toBeVisible();
  await expect.element(page.getByText(/^Locked fields stay encrypted/)).toBeVisible();
});

it('has other advice for a shared drive', async () => {
  await nameSomebody(v, cleo);
  const root = open({ driveId: 'drive' });
  await expect.element(page.getByText(/So the person needs access now/)).toBeVisible();
  await expect.element(page.getByText(/Inactive Account Manager/)).not.toBeInTheDocument();
  const setup = card('Give them access');
  await expect
    .element(setup.getByRole('link', { name: 'Open People' }))
    .toHaveAttribute('href', expect.stringMatching(/#\/people$/));
  await expect.element(setup.getByRole('combobox')).not.toBeInTheDocument();
  await expectAccessible(root);
  for (const box of setup.getByRole('checkbox').all()) await box.click();
  await button('I have set this up').click();
  await expect.element(setup.getByText(/that this is set up\.$/)).toBeVisible();
  // Ticking a step gives nobody access.
  const warning = setup.getByText(/^Cleo Rivers does not have Full access/);
  await expect.element(warning).toBeVisible();
  await expectAccessible(root);
  const { id = '' } = designeeOf(v) ?? {};
  await putMember(v, id, { role: 'full', expiresAt: '2030-01-01T00:00:00Z' });
  await expect.element(warning).toBeVisible();
  await putMember(v, id, { expiresAt: null });
  await expect.element(warning).not.toBeInTheDocument();
});

it('only tells a full member who was named', async () => {
  const root = open({ role: 'full' });
  await expect.element(page.getByText('The owner has not named anybody yet.')).toBeVisible();
  await nameSomebody(v, cleo);
  await expect.element(who().getByText('Cleo Rivers', { exact: true })).toBeVisible();
  await expect.element(page.getByText(/^Only the owner of the household/)).toBeVisible();
  await expect.element(page.getByRole('button')).not.toBeInTheDocument();
  await expectAccessible(root);
});

it('changes nothing while the household can only be read', async () => {
  await nameSomebody(v, cleo);
  open({ editable: signal(false) });
  await expect.element(page.getByText(/can only be read/)).toBeVisible();
  for (const name of ['Change', 'Remove', 'I have set this up', 'Make the kit']) {
    await expect.element(button(name)).toBeDisabled();
  }
});
