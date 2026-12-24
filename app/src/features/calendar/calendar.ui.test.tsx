import { signal } from '@preact/signals';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import { AppContext } from '../../app.ts';
import type { App } from '../../app.ts';
import { SignInError } from '../../core/errors.ts';
import { GoogleError } from '../../google/http.ts';
import type { GoogleRequest } from '../../google/http.ts';
import type { JobState } from '../../jobs/runner.ts';
import { closeDialogs, DialogHost } from '../../shell/dialogs.tsx';
import type { Editor } from '../../sync/docs.ts';
import type { PrefsDoc } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import feature from './feature.ts';
import { followLeftCalendars, leftBehind } from './left.ts';
import LeftBanner from './LeftBanner.tsx';
import OfferCard from './OfferCard.tsx';
import SettingsPanel from './SettingsPanel.tsx';

beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}));
afterEach(() => {
  closeDialogs();
  vi.restoreAllMocks();
});

const reg = <T,>(v: T) => ({ v, t: '', by: '' });

/** A person whose preferences are in memory, with a Google that has one calendar to give. */
function person(prefs: Partial<PrefsDoc> = {}, isAllowed = true) {
  const doc = signal(prefs);
  const allowed = signal(isAllowed);
  const change = (path: string[], v: unknown) => {
    const [map = '', key = ''] = path;
    const before = (doc.peek() as unknown as Record<string, object>)[map];
    doc.value = { ...doc.peek(), [map]: { ...before, [key]: reg(v) } };
  };
  const editor = {
    set: change,
    del: (path: string[]) => change(path, null),
  } as unknown as Editor;
  const json = vi.fn(async (r: GoogleRequest) => (r.method === 'POST' ? { id: 'cal' } : undefined));
  const requestScope = vi.fn(async () => (allowed.value = true));
  const jobs = signal<Record<string, JobState>>({});
  const request = vi.fn(async () => {});
  const app = {
    config: { calendar: true },
    auth: {
      state: signal({ status: 'active' }),
      hasScope: () => allowed.value,
      requestScope,
    },
    clock: { now: () => 0 },
    drive: { get: async () => ({ trashed: true, capabilities: { canEdit: true } }) },
    http: { json },
    jobs: signal({ state: jobs, request }),
    locks: { run: (_: string, work: () => Promise<unknown>) => work() },
    private: {
      doc: () => ({
        value: doc,
        load: async () => doc.peek(),
        edit: async (work: (e: Editor, now: unknown) => void) => work(editor, doc.peek()),
      }),
    },
    vault: signal(null),
  } as unknown as App;
  const reminder = { title: 'Renew', due: '2027-05-14', notify: ['P0D'], repeat: 'NONE' };
  const home = {
    doc: { archived: reg(false), reminders: { r1: reg(reminder) }, reminderState: {} },
  };
  const vault = {
    app,
    id: 'v1',
    role: 'owner',
    editable: signal(true),
    model: { vault: signal({ name: reg('Rivers') }), pages: signal(new Map([['home', home]])) },
  } as unknown as OpenVault;
  return { app, vault, doc, json, jobs, request, requestScope };
}

const show = (app: App, content: preact.ComponentChild) =>
  mount(
    <AppContext.Provider value={app}>
      {content}
      <DialogHost />
    </AppContext.Provider>,
  );
const button = (name: string) => page.getByRole('button', { name, exact: true });

it('says what Google gets, then turns it on from the click', async () => {
  const { app, vault, doc, requestScope, request } = person({}, false);
  show(app, <SettingsPanel vault={vault} />);
  await expect.element(page.getByText(/at the start of the day/)).toBeVisible();
  await expect.element(page.getByText(/leaves out values it hides/)).toBeVisible();
  await expectAccessible();
  const allow = requestScope.getMockImplementation();
  requestScope.mockImplementation(async () => {
    // A popup only opens while the click is still being handled.
    expect(navigator.userActivation.isActive).toBe(true);
    return (await allow?.()) ?? false;
  });
  await userEvent.click(button('Turn on'));
  await expect.element(page.getByText(/calendar “Rivers reminders”/)).toBeVisible();
  expect(doc.value?.calendars?.['v1']?.v).toBe('cal');
  expect(request).toHaveBeenCalledWith('calendar');
  await expect.element(button('Turn off…')).toHaveFocus();
});

it.each([
  ['no permission', async () => false, /did not give the permission/],
  ['a blocked window', async () => Promise.reject(new SignInError('popup-blocked')), /blocked/i],
])('stays off and says why after %s', async (_, answer, words) => {
  const { app, vault, doc, requestScope } = person({}, false);
  requestScope.mockImplementation(answer);
  show(app, <SettingsPanel vault={vault} />);
  await userEvent.click(button('Turn on'));
  await expect.element(page.getByText(words)).toBeVisible();
  await expect.element(button('Turn on')).toBeEnabled();
  expect(doc.value?.calendars).toBeUndefined();
});

it('shows how the last update went, and turns off after a question', async () => {
  const { app, vault, doc, json, jobs } = person({ calendars: { v1: reg('cal') } });
  jobs.value = { calendar: { status: 'idle', lastRun: Date.UTC(2027, 0, 1, 9) } as never };
  show(app, <SettingsPanel vault={vault} />);
  await expect.element(page.getByText(/^Last updated .*2027/)).toBeVisible();
  jobs.value = { calendar: { status: 'running', lastRun: null } as never };
  await expect.element(page.getByText('Updating the calendar…')).toBeVisible();
  jobs.value = { calendar: { status: 'failed', lastRun: null } as never };
  await expect.element(page.getByText(/The last update did not work/)).toBeVisible();
  await expect
    .element(page.getByRole('link', { name: 'Open Google Calendar' }))
    .toHaveAttribute('href', 'https://calendar.google.com/');
  await expectAccessible();

  await userEvent.click(button('Turn off…'));
  await expect.element(page.getByRole('dialog', { name: /“Rivers reminders”/ })).toBeVisible();
  await expectAccessible();
  await expect.element(button('Cancel')).toHaveFocus();
  await userEvent.click(button('Cancel'));
  expect(json).not.toHaveBeenCalled();

  json.mockRejectedValueOnce(new GoogleError('invalid', 400, 'badRequest'));
  await userEvent.click(button('Turn off…'));
  await userEvent.click(button('Delete calendar'));
  await expect.element(page.getByText(/could not be deleted/)).toBeVisible();
  expect(doc.value?.calendars?.['v1']?.v).toBe('cal');
  await userEvent.click(button('Delete calendar'));
  await expect.element(button('Turn on')).toHaveFocus();
  // Home does not ask somebody who has just said no.
  expect(doc.value?.ui?.['calendar.v1']?.v).toBe('hidden');
});

it('asks for the permission again on a device that lacks it', async () => {
  const { app, vault, request } = person({ calendars: { v1: reg('cal') } }, false);
  show(app, <SettingsPanel vault={vault} />);
  await expect.element(page.getByText(/needs your permission again/)).toBeVisible();
  await expectAccessible();
  await userEvent.click(button('Allow and continue'));
  await expect.poll(() => request.mock.calls).toEqual([['calendar']]);
});

it('says that the calendar is gone, and offers a new one', async () => {
  const { app, vault } = person({ ui: { 'calendar.v1': reg('gone') } });
  show(app, <SettingsPanel vault={vault} />);
  await expect.element(page.getByText(/no longer in Google Calendar/)).toBeVisible();
  await expect.element(button('Turn on')).toBeVisible();
});

it('offers itself on Home until the person has decided', async () => {
  const offer = feature.panels?.find(({ slot }) => slot === 'home.card');
  const isShown = (vault: OpenVault) => offer?.when?.({ vault } as never);
  const { app, vault, doc } = person();
  expect(isShown(vault)).toBe(true);
  show(app, <OfferCard vault={vault} />);
  await expectAccessible();
  await userEvent.click(button('Not now'));
  await expect.poll(() => isShown(vault)).toBe(false);
  expect(doc.value?.ui?.['calendar.v1']?.v).toBe('hidden');

  expect(isShown(person({ calendars: { v1: reg('cal') } }).vault)).toBe(false);
  expect(isShown(person({ ui: { 'calendar.v1': reg('gone') } }).vault)).toBe(true);
  const empty = person().vault;
  expect(isShown({ ...empty, model: { ...empty.model, pages: signal(new Map()) } })).toBe(false);
});

it('offers to delete the calendar of a lost household with none open', async () => {
  const prefs = {
    calendars: { v1: reg('cal'), v2: reg('cal2') },
    vaults: { v1: reg({ name: 'Rivers' }) },
  } as unknown as Partial<PrefsDoc>;
  const { app, doc, json } = person(prefs);
  const stop = followLeftCalendars(app);
  await expect.poll(() => leftBehind.value.length).toBe(2);
  show(app, <LeftBanner />);
  await expect.element(page.getByText(/reminders of “Rivers”/)).toBeVisible();
  await expect.element(page.getByText(/reminders of a household that was deleted/)).toBeVisible();
  await expectAccessible();

  json.mockRejectedValueOnce(new GoogleError('invalid', 400, 'badRequest'));
  await userEvent.click(button('Delete calendar').first());
  const confirm = page.getByRole('dialog').getByRole('button', { name: 'Delete calendar' });
  await userEvent.click(confirm);
  await expect.element(page.getByText(/could not be deleted/)).toBeVisible();
  expect(doc.value?.calendars?.['v1']?.v).toBe('cal');
  await userEvent.click(confirm);
  await expect.element(page.getByText(/reminders of “Rivers”/)).not.toBeInTheDocument();
  expect(doc.value?.calendars?.['v1']?.v).toBeNull();

  await userEvent.click(button('Dismiss'));
  expect(leftBehind.value).toEqual([]);
  expect(doc.value?.calendars?.['v2']?.v).toBe('cal2');
  stop();
});
