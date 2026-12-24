import { signal } from '@preact/signals';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { memoryVault } from '../../../test/memoryVault.ts';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import { AppContext } from '../../app.ts';
import type { App } from '../../app.ts';
import { addDays, today } from '../../core/dates.ts';
import { updateAutoReminders } from '../../reminders/autoJob.ts';
import { closeDialogs, DialogHost } from '../../shell/dialogs.tsx';
import { ToastHost } from '../../shell/toasts.tsx';
import { Card } from '../../ui/Card.tsx';
import type { Reminder } from '../../vault/formats.ts';
import { createPage, editPage } from '../../vault/ops/pages.ts';
import { currentDay, followDay } from './day.ts';
import { allReminders } from './listing.ts';
import RemindersTab from './ReminderList.tsx';
import Reminders from './Reminders.tsx';
import RemindersPanel from './RemindersPanel.tsx';

let v: Awaited<ReturnType<typeof memoryVault>>;
let now: string;

beforeEach(async () => {
  v = await memoryVault();
  now = today(v.app.clock.now());
  await createPage(v, { id: 'house', type: 'insurance.home', title: 'House policy' });
  await createPage(v, { id: 'sam', type: 'family.person', title: 'Sam Rivers' });
});
afterEach(closeDialogs);

const inDays = (days: number) => addDays(now, days);
const add = (id: string, reminder: Partial<Reminder>, pageId = 'house') =>
  editPage(v, pageId, (e) =>
    e.reminder(id, {
      title: 'Pay the rent',
      due: now,
      notify: ['P0D'],
      repeat: 'NONE',
      notes: '',
      auto: null,
      ...reminder,
    }),
  );
const setRenewal = async (date: string) => {
  await editPage(v, 'house', (e) => e.field('renewalDate', date));
  await updateAutoReminders(v, new AbortController().signal);
};

function Screen() {
  const app = { ...v.app, vault: signal(v) } as unknown as App;
  return (
    <AppContext.Provider value={app}>
      <Reminders />
    </AppContext.Provider>
  );
}
function Panel(p: { id: string }) {
  const record = v.model.pages.value.get(p.id);
  return record ? (
    <Card title="Reminders">
      <RemindersPanel vault={v} page={record} />
    </Card>
  ) : (
    <></>
  );
}
const show = (what: preact.JSX.Element) =>
  mount(
    <>
      {what}
      <DialogHost />
      <ToastHost />
    </>,
  );
const button = (name: string | RegExp) => page.getByRole('button', { name });
const group = (name: string) => page.getByRole('region', { name });
async function act(title: string, item: string) {
  await userEvent.click(button(`Actions for ${title}`));
  await userEvent.click(page.getByRole('menuitem', { name: item, exact: true }));
}

it('groups by when they are due, and is done, undone and folded away', async () => {
  await add('late', { title: 'Call the vet', due: inDays(-3), notes: 'Ask about the tooth' });
  await add('rent', { due: inDays(2), repeat: 'MONTHLY' }, 'sam');
  await add('later', { title: 'Book the ferry', due: inDays(100) });
  show(<Screen />);
  await expect.element(group('Overdue').getByText('Call the vet')).toBeVisible();
  await expect.element(group('Overdue').getByText('3 days ago')).toBeVisible();
  await expect.element(group('Next 7 days').getByText(/Every month/)).toBeVisible();
  await expect.element(group('Later').getByText('Book the ferry')).toBeVisible();
  await expect
    .element(page.getByRole('link', { name: 'Sam Rivers' }))
    .toHaveAttribute('href', '#/p/sam');
  await expectAccessible();

  await userEvent.click(button('Mark as done: Call the vet'));
  await expect.element(page.getByText('“Call the vet” is done.')).toBeVisible();
  await expect.element(group('Overdue')).not.toBeInTheDocument();
  await expect.element(button('New reminder')).toHaveFocus();
  await userEvent.click(button('Undo'));
  await expect.element(group('Overdue').getByText('Call the vet')).toBeVisible();

  await userEvent.click(button('Mark as done: Pay the rent'));
  await expect.element(page.getByText(/^“Pay the rent” is done. Next on/)).toBeVisible();
  await expect.element(button('Mark as done: Pay the rent')).toHaveFocus();

  await act('Book the ferry', 'Mute');
  await userEvent.click(page.getByText('Muted (1)'));
  await expect.element(page.getByText('Book the ferry', { exact: true })).toBeVisible();
  await expectAccessible();
  await act('Book the ferry', 'Unmute');
  await expect.element(group('Later')).toBeVisible();
});

it('asks for what is missing, and for a record', async () => {
  show(<RemindersTab vault={v} />);
  await expect.element(page.getByRole('heading', { name: 'No reminders yet' })).toBeVisible();
  await userEvent.click(button('New reminder'));
  const dialog = page.getByRole('dialog', { name: 'New reminder' });
  await expect.element(dialog).toBeVisible();
  await userEvent.click(dialog.getByRole('button', { name: 'Add reminder' }));
  for (const missing of [
    'Enter what to remember.',
    'Choose the record it belongs to.',
    'Enter the date.',
  ]) {
    await expect.element(dialog.getByText(missing)).toBeVisible();
  }
  await expectAccessible();
  await userEvent.fill(dialog.getByLabelText('What to remember'), 'Empty the gutters');
  await userEvent.type(dialog.getByRole('combobox', { name: 'Record' }), 'whole');
  await userEvent.keyboard('{Enter}');
  await userEvent.fill(dialog.getByLabelText('Date'), inDays(10));
  await userEvent.selectOptions(dialog.getByLabelText('Repeat'), 'Every year');
  await userEvent.click(dialog.getByLabelText('On the day'));
  await userEvent.fill(dialog.getByLabelText(/^Notes/), 'The ladder is in the shed');
  await userEvent.click(dialog.getByRole('button', { name: 'Add reminder' }));
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(page.getByRole('link', { name: 'Household reminders' })).toBeVisible();
  const [made] = allReminders(v);
  expect(made?.page.category).toBe('resources');
  expect(made?.reminder).toEqual({
    title: 'Empty the gutters',
    due: inDays(10),
    notify: ['P7D'],
    repeat: 'YEARLY',
    notes: 'The ladder is in the shed',
    auto: null,
  });

  // Now it is a record like others.
  await userEvent.click(button('New reminder'));
  await userEvent.click(dialog.getByRole('combobox', { name: 'Record' }));
  await expect
    .poll(() =>
      dialog
        .getByRole('listbox')
        .getByRole('option')
        .elements()
        .map((e) => e.textContent),
    )
    .toEqual([
      'House policyHome insurance',
      'Household remindersInstructions',
      'Sam RiversFamily member',
    ]);
});

it('an automatic one shows on its record, takes edits, and leaves its date to the record', async () => {
  await setRenewal(inDays(-1));
  show(<Panel id="house" />);
  await expect.element(page.getByText('yesterday')).toBeVisible();
  await expect.element(page.getByText('Automatic')).toBeVisible();
  await expectAccessible();
  await userEvent.click(button('Actions for Policy renewal'));
  await expect.element(page.getByRole('menuitem', { name: 'Mute' })).toBeVisible();
  expect(page.getByRole('menuitem', { name: 'Remove' }).query()).toBeNull();
  await userEvent.click(page.getByRole('menuitem', { name: 'Edit' }));
  const dialog = page.getByRole('dialog', { name: 'Edit reminder' });
  await expect.element(dialog.getByText(/^It follows “Renewal date”/)).toBeVisible();
  expect(dialog.getByLabelText('Date', { exact: true }).query()).toBeNull();
  await expectAccessible();
  await userEvent.fill(dialog.getByLabelText(/^Notes/), 'Compare prices');
  await userEvent.click(dialog.getByRole('button', { name: 'Save' }));
  await expect.element(page.getByText('Compare prices')).toBeVisible();
  await setRenewal(inDays(40));
  await expect.element(page.getByText('yesterday')).not.toBeInTheDocument();
  await expect.element(page.getByText('Compare prices')).toBeVisible();
});

it('adds one to its record, removes it and marks it as not done', async () => {
  show(<Panel id="sam" />);
  await expect.element(page.getByText(/^Add one for something to do/)).toBeVisible();
  await userEvent.click(button('Add reminder'));
  const dialog = page.getByRole('dialog', { name: 'New reminder' });
  await userEvent.fill(dialog.getByLabelText('What to remember'), 'Dentist');
  await userEvent.fill(dialog.getByLabelText('Date'), inDays(3));
  expect(dialog.getByRole('combobox', { name: 'Record' }).query()).toBeNull();
  await userEvent.click(dialog.getByRole('button', { name: 'Add reminder' }));
  await expect.element(page.getByText(/^“Dentist” is on the list for/)).toBeVisible();
  await userEvent.click(button('Mark as done: Dentist'));
  await userEvent.click(page.getByText('Done (1)'));
  await act('Dentist', 'Mark as not done');
  await expect.element(button('Mark as done: Dentist')).toHaveFocus();
  await act('Dentist', 'Remove');
  await expect.element(page.getByText('“Dentist” is removed.')).toBeVisible();
  await expect.element(button('Add reminder')).toHaveFocus();
});

it('gives no buttons to those who can only read', async () => {
  await add('rent', {});
  v.makeReadOnly();
  mount(<Screen />);
  await expect.element(page.getByText('Pay the rent')).toBeVisible();
  expect(page.getByRole('button').elements()).toEqual([]);
  await expectAccessible();
});

it('says what is overdue also when the app stays open past midnight', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  await add('rent', {});
  let time = v.app.clock.now();
  const clock = { ...v.app.clock, now: () => time };
  const app = { ...v.app, clock };
  const at = { ...v, app };
  const stop = followDay(app);
  show(<RemindersTab vault={at} />);
  await expect.element(group('Next 7 days')).toBeVisible();
  time += 86_400_000;
  vi.advanceTimersByTime(60_000);
  await expect.element(group('Overdue').getByText('yesterday')).toBeVisible();
  stop();
  time += 86_400_000;
  vi.advanceTimersByTime(60_000);
  document.dispatchEvent(new Event('visibilitychange'));
  expect(currentDay({ clock: { ...clock, now: () => 0 } })).toBe('1970-01-01');
  vi.useRealTimers();
});
