import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { addFile, memoryVault } from '../../../test/memoryVault.ts';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import type { App } from '../../app.ts';
import { closeDialogs, DialogHost } from '../../shell/dialogs.tsx';
import { navigate, startRouter } from '../../shell/router.ts';
import { ToastHost } from '../../shell/toasts.tsx';
import type { ActivityEvent } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import { createPage } from '../../vault/ops/pages.ts';
import ActivityList from './ActivityList.tsx';
import RecordPanel from './RecordPanel.tsx';

let v: OpenVault;
let views: ActivityEvent[];
let stopRouter: () => void;

const event = (minute: number, type: string, o: Partial<ActivityEvent> = {}): ActivityEvent => ({
  id: `${type}/${minute}`,
  t: new Date(Date.UTC(2027, 5, 1, 9, minute)).toISOString(),
  by: 'ann',
  type,
  ...o,
});
const store = (...events: ActivityEvent[]) =>
  v.app.cache.apply(v.id, { put: [], remove: [], events });

beforeEach(async () => {
  v = await memoryVault();
  views = [];
  const log = {
    read: async () => views,
    clear: async () => {
      views = [];
    },
  };
  const account = { name: 'Ann Rivers', email: 'ann@example.com' };
  Object.assign(v.app, {
    private: { log: () => log },
    auth: { state: { value: { status: 'active', account } } },
  } satisfies Record<string, unknown> as unknown as Partial<App>);
  await createPage(v, { id: 'car', type: 'insurance.vehicle', title: 'Car insurance' });
  await createPage(v, { id: 'sam', type: 'family.person', title: 'Sam Rivers' });
  stopRouter = startRouter([]);
  navigate('/activity');
});
afterEach(() => {
  stopRouter();
  closeDialogs();
});

const show = () =>
  mount(
    <>
      <ActivityList vault={v} />
      <DialogHost />
      <ToastHost />
    </>,
  );
const rows = page.getByRole('listitem');
const button = (name: string) => page.getByRole('button', { name });

it('opens an upload to what came of it, as far as that is still there', async () => {
  const file = await addFile(v, 'car', 'policy.pdf');
  const recordId = v.model.pages.value.get('car')?.recordId ?? '';
  const data = {
    tier: 'local',
    fields: ['renewalDate'],
    reminders: ['gone'],
    connections: ['sam'],
  };
  await store(
    event(1, 'file.upload', { file, title: 'policy.pdf' }),
    event(9, 'inbox.accept', { file, page: 'car', created: [recordId], data }),
  );
  show();
  const upload = rows.filter({ hasText: 'You added' }).filter({ hasText: 'What came of it' });
  await userEvent.click(upload.getByRole('button', { name: 'What came of it' }));
  await expect.element(upload.getByText('New record')).toBeVisible();
  await expect.element(upload.getByText('Renewal date')).toBeVisible();
  await expect.element(upload.getByRole('link', { name: '“Sam Rivers”' })).toBeVisible();
  await expect.element(upload.getByText('Reminders')).not.toBeInTheDocument();
  await expectAccessible();
});

it('goes to the first of the earlier entries when the button for them has gone', async () => {
  const many = Array.from({ length: 45 }, (_, i) => event(i, 'tax.return'));
  await store(...many);
  navigate('/activity?kind=other');
  show();
  await expect.element(rows.nth(39)).toBeVisible();
  await expect.element(rows.nth(40)).not.toBeInTheDocument();
  await expect.element(rows.first().getByText('You made a change')).toBeVisible();
  await userEvent.click(button('Show earlier activity'));
  await expect.element(rows.nth(40)).toHaveFocus();
  await expect.element(rows.nth(44)).toBeVisible();
  await expect.element(button('Show earlier activity')).not.toBeInTheDocument();
});

it('says that the filters fit nothing, and clears them', async () => {
  await store(event(1, 'page.update', { page: 'car' }));
  navigate('/activity?tab=activity&by=bob');
  show();
  await expect.element(page.getByText('No activity fits these filters')).toBeVisible();
  await expectAccessible();
  await userEvent.click(button('Clear filters'));
  await expect.element(rows.first()).toBeVisible();
  expect(location.hash).not.toContain('by=');
  expect(location.hash).toContain('tab=activity');
});

it('keeps what was opened apart, and clears it after asking', async () => {
  views = [event(1, 'view', { page: 'car', data: { vault: v.id } })];
  show();
  await expect.element(rows.first()).toBeVisible();
  await expect.element(page.getByText('opened “Car insurance”')).not.toBeInTheDocument();
  await userEvent.selectOptions(
    page.getByRole('combobox', { name: 'What happened' }),
    'What you opened',
  );
  await expect.element(rows.getByText('You opened “Car insurance”')).toBeVisible();
  await userEvent.click(button('Clear this list'));
  const dialog = page.getByRole('dialog', { name: 'Clear what you opened?' });
  await userEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
  expect(views).toHaveLength(1);
  await userEvent.click(button('Clear this list'));
  await userEvent.click(dialog.getByRole('button', { name: 'Clear', exact: true }));
  await expect.element(page.getByText('Nothing here yet')).toBeVisible();
  expect(views).toEqual([]);
});

it('offers to try again when the activity cannot be read', async () => {
  const spy = vi.spyOn(v.app.cache, 'events').mockRejectedValue(new Error('gone'));
  show();
  await expect.element(page.getByText('The activity could not be loaded.')).toBeVisible();
  await expectAccessible();
  spy.mockRestore();
  await userEvent.click(button('Try again'));
  await expect.element(rows.first()).toBeVisible();
});

it('shows the last five entries of a record on its screen, and leads to the others', async () => {
  const types = ['page.archive', 'page.restore'];
  await store(
    ...Array.from({ length: 6 }, (_, i) => event(i, types[i % 2] ?? '', { page: 'car' })),
    event(20, 'page.archive', { page: 'sam' }),
  );
  const record = v.model.pages.value.get('car');
  if (!record) throw new Error('There is no such record');
  mount(<RecordPanel vault={v} page={record} />);
  await expect.element(rows.nth(4)).toBeVisible();
  await expect.element(rows.nth(5)).not.toBeInTheDocument();
  await expect.element(page.getByText('Sam Rivers')).not.toBeInTheDocument();
  await expect
    .element(page.getByRole('link', { name: 'All activity of this record' }))
    .toHaveAttribute('href', expect.stringContaining('/activity?page=car'));
  await expectAccessible();
});
