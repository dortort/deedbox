import { signal } from '@preact/signals';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { testFieldLock } from '../../../test/fieldLock.ts';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import type { App } from '../../app.ts';
import { followConnection } from '../../core/online.ts';
import { deferred } from '../../core/testing.ts';
import { exportHousehold } from '../../export/export.ts';
import type { ExportOptions, Missing } from '../../export/export.ts';
import { choosePlace, clearCopies, kindOfPlace } from '../../export/place.ts';
import type { Place } from '../../export/place.ts';
import { GoogleError } from '../../google/http.ts';
import { navigate, route, startRouter } from '../../shell/router.ts';
import { ToastHost } from '../../shell/toasts.tsx';
import { Card } from '../../ui/Card.tsx';
import { fieldLock, requestUnlock } from '../../vault/fieldLock.ts';
import { filesVault } from '../../vault/ops/files.testing.ts';
import type { OpenVault } from '../../vault/open.ts';
import ExportPanel from './ExportPanel.tsx';
import feature from './feature.ts';

vi.mock('../../export/export.ts', () => ({ exportHousehold: vi.fn() }));
vi.mock(import('../../export/place.ts'), async (original) => ({
  ...(await original()),
  choosePlace: vi.fn(),
  clearCopies: vi.fn(async () => {}),
  kindOfPlace: vi.fn(),
}));

const MB = 1024 ** 2;
const inHome = { to: 'page', pageId: 'home' } as const;
const inAlarm = { to: 'page', pageId: 'alarm' } as const;
const household = (o: { role?: OpenVault['role']; size?: number } = {}) => {
  const made = filesVault({
    ...(o.role && { role: o.role }),
    pages: [
      { id: 'home', type: 'insurance.home', title: 'Home' },
      { id: 'alarm', type: 'passwords.code', title: 'Alarm' },
    ],
    files: [
      { id: 'policy', dest: inHome, item: { size: String((o.size ?? 3) * MB) } },
      { id: 'code', dest: inAlarm, item: { size: String(MB) } },
    ],
  });
  const log = vi.fn();
  Object.assign(made.v, { log });
  return { ...made, log };
};

/** An export that the test takes from step to step. */
function pending(missing: Missing[] = []) {
  const end = deferred();
  const given: { options?: ExportOptions; signal?: AbortSignal } = {};
  vi.mocked(exportHousehold).mockImplementation((_, options, stop) => {
    Object.assign(given, { options, signal: stop });
    return { missing, zip: new ReadableStream() };
  });
  const place: Place = {
    kind: 'device',
    name: 'Stone household 2027-01-01.zip',
    write: (_, stop) =>
      Promise.race([
        end.promise,
        new Promise<never>((_resolve, reject) =>
          stop.addEventListener('abort', () => reject(stop.reason)),
        ),
      ]),
  };
  vi.mocked(choosePlace).mockResolvedValue(place);
  return {
    end,
    given,
    tell: (p: Parameters<NonNullable<ExportOptions['onProgress']>>[0]) =>
      given.options?.onProgress?.(p),
  };
}

const cleanups: (() => void)[] = [];
beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.mocked(choosePlace).mockReset();
  vi.mocked(kindOfPlace).mockResolvedValue('device');
  cleanups.push(startRouter([]));
  navigate('/settings');
});
afterEach(() => {
  for (const clean of cleanups.splice(0)) clean();
  followConnection(new EventTarget(), () => true)();
  fieldLock.value = null;
  requestUnlock.value = null;
  vi.restoreAllMocks();
});

function show({ app, v }: { app: App; v: OpenVault }) {
  const stop = feature.start?.(app);
  if (typeof stop === 'function') cleanups.push(stop);
  mount(
    <>
      <Card title="Export">
        <ExportPanel vault={v} />
      </Card>
      <ToastHost />
    </>,
  );
}

const start = page.getByRole('button', { name: 'Export as ZIP' });
const panel = page.getByRole('region', { name: 'Export' });

it('says what there is, exports it and says where it went', async () => {
  const { end, given, tell } = pending();
  const { app, log, v } = household();
  show({ app, v });
  await expect.element(panel).toMatchTextContent(/2 documents, 4 MB/);
  await expectAccessible();

  await userEvent.click(start);
  expect(choosePlace).toHaveBeenCalledWith(app, 'Stone household 2027-01-01.zip', 4 * MB);
  await expect.element(page.getByText('Putting the export together…')).toBeVisible();
  expect(given.options).toMatchObject({ name: 'Stone household', sensitive: true });
  tell({ step: 'summary', fraction: 0.5, files: 0, bytes: 0 });
  await expect.element(page.getByText('Making the Family summary…')).toBeVisible();
  tell({ step: 'files', fraction: null, files: 1, bytes: 3 * MB });
  const bar = page.getByLabelText('Documents: 1 of 2, 3 MB of 4 MB');
  await expect.element(bar).toHaveAttribute('value', '0.75');
  await expectAccessible();
  // A second click starts nothing. The browser of a person sends it, and the test's would wait.
  (start.element() as HTMLElement).click();
  expect(choosePlace).toHaveBeenCalledTimes(1);
  tell({ step: 'finishing', fraction: null, files: 2, bytes: 4 * MB });
  await expect.element(page.getByText('Finishing the ZIP…')).toBeVisible();

  expect(log).not.toHaveBeenCalled();
  end.resolve();
  const done = page.getByText(/^The export is done\. Look for Stone household 2027-01-01\.zip/);
  await expect.element(done).toBeVisible();
  expect(log).toHaveBeenCalledExactlyOnceWith({ type: 'vault.export' });
  await expectAccessible();
});

it('can leave sensitive details out', async () => {
  const { given } = pending();
  show(household());
  await userEvent.click(page.getByLabelText('Include sensitive details'));
  await expect.element(panel).toMatchTextContent(/1 document, 3 MB/);
  await userEvent.click(start);
  await vi.waitFor(() => expect(given.options).toMatchObject({ sensitive: false }));
});

it('offers to unlock what would stay locked', async () => {
  const { app, v } = household();
  Object.assign(v.model, { locked: signal(true) });
  const unlock = vi.fn(async () => {
    fieldLock.value = testFieldLock();
    return true;
  });
  requestUnlock.value = unlock;
  show({ app, v });
  await expect.element(panel).toMatchTextContent(/Sensitive details are locked/);
  await expectAccessible();
  await userEvent.click(page.getByRole('button', { name: 'Unlock' }));
  await expect.element(panel).not.toMatchTextContent(/are locked in your household/);
});

it('warns of a ZIP that is too big for the memory of a browser', async () => {
  vi.mocked(kindOfPlace).mockResolvedValue('memory');
  show(household({ size: 600 }));
  await expect.element(panel).toMatchTextContent(/601 MB may be too much for it/);
  await expectAccessible();
});

it('is cancelled with the keyboard, and nothing is left of it', async () => {
  const { given } = pending();
  const { app, log, v } = household();
  show({ app, v });
  start.element().focus();
  await userEvent.keyboard('{Enter}');
  await expect.element(page.getByRole('button', { name: 'Cancel' })).toBeVisible();
  await userEvent.keyboard('{Tab}{Enter}');
  await expect.element(page.getByRole('progressbar')).not.toBeInTheDocument();
  expect(given.signal?.aborted).toBe(true);
  await expect.element(start).toHaveFocus();
  expect(log).not.toHaveBeenCalled();
  expect(page.getByRole('alert').elements()).toEqual([]);
  // The next one can begin at once.
  await userEvent.keyboard('{Enter}');
  await expect.element(page.getByRole('progressbar')).toBeVisible();
});

it('does nothing when the person chooses no place for it', async () => {
  vi.mocked(choosePlace).mockResolvedValueOnce(null);
  show(household());
  await userEvent.click(start);
  expect(page.getByRole('progressbar').elements()).toEqual([]);
  pending();
  await userEvent.click(start);
  await expect.element(page.getByRole('progressbar')).toBeVisible();
});

it('says why it failed', async () => {
  show(household());
  const full = pending();
  await userEvent.click(start);
  full.end.reject(new DOMException('full', 'QuotaExceededError'));
  await expect.element(page.getByRole('alert')).toMatchTextContent(/not enough room/);
  await expectAccessible();
  const lost = pending();
  await userEvent.click(start);
  await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
  lost.end.reject(new GoogleError('offline', 0, 'network'));
  await expect.element(page.getByRole('alert')).toMatchTextContent(/connection|offline/i);
});

it('waits for the connection', async () => {
  const browser = new EventTarget();
  let isOnline = true;
  cleanups.push(followConnection(browser, () => isOnline));
  const { tell } = pending();
  show(household());
  await userEvent.click(start);
  await expect.element(page.getByRole('progressbar')).toBeVisible();
  tell({ step: 'files', fraction: null, files: 0, bytes: 0 });
  isOnline = false;
  browser.dispatchEvent(new Event('offline'));
  await expect.element(page.getByText(/^Waiting for your connection/)).toBeVisible();
});

it('lists what is missing, and no more than ten', async () => {
  const missing: Missing[] = Array.from({ length: 12 }, (_, i) => ({
    path: `Inbox/Scan ${i}.pdf`,
    reason: 'broken',
  }));
  missing[0] = { path: 'Home/Plan', reason: 'google', link: 'https://drive.google.com/x' };
  const { end } = pending(missing);
  show(household());
  await userEvent.click(start);
  end.resolve();
  const list = page.getByRole('list', { name: 'Not in the ZIP' });
  await expect.element(list).toMatchTextContent(/It is a document of Google Docs/);
  await expect
    .element(page.getByRole('link', { name: 'Home/Plan' }))
    .toHaveAttribute('href', 'https://drive.google.com/x');
  expect(list.getByRole('listitem').elements()).toHaveLength(11);
  await expect.element(list).toMatchTextContent(/and 2 more, listed in the ZIP/);
  await expectAccessible();
});

it('brings what comes of it into sight, but not to somebody in another section', async () => {
  const missing: Missing[] = [{ path: 'Inbox/Scan.pdf', reason: 'broken' }];
  const first = pending(missing);
  const { app, v } = household();
  show({ app, v });
  const fill = (px: number) => {
    const space = document.createElement('div');
    space.style.height = `${px}px`;
    cleanups.push(() => space.remove());
    return space;
  };
  document.body.prepend(fill(innerHeight - 300));
  document.body.append(fill(3000));
  scrollTo(0, 0);
  const inSight = (element: Element) =>
    element.getBoundingClientRect().bottom <= innerHeight + 1 &&
    element.getBoundingClientRect().top >= 0;
  await userEvent.click(start);
  await expect
    .poll(() => inSight(page.getByRole('button', { name: 'Cancel' }).element()))
    .toBe(true);
  scrollTo(0, 0);
  first.end.resolve();
  const list = page.getByRole('list', { name: 'Not in the ZIP' });
  await expect.poll(() => inSight(list.element())).toBe(true);

  const second = pending(missing);
  await userEvent.click(start);
  await expect.element(page.getByRole('progressbar')).toBeVisible();
  scrollTo(0, document.body.scrollHeight);
  second.end.resolve();
  await expect.element(list).toBeInTheDocument();
  expect(inSight(list.element())).toBe(false);
});

it('goes on while the person is elsewhere, and leads back when it is done', async () => {
  const { end } = pending();
  show(household());
  const leaving = () => {
    const event = new Event('beforeunload', { cancelable: true });
    dispatchEvent(event);
    return event.defaultPrevented;
  };
  expect(leaving()).toBe(false);
  await userEvent.click(start);
  await vi.waitFor(() => expect(leaving()).toBe(true));
  navigate('/');
  end.resolve();
  await userEvent.click(page.getByRole('button', { name: 'Show' }));
  expect(route.value.path).toBe('/settings');
  expect(leaving()).toBe(false);
  await expect.element(start).toHaveFocus();
  expect(route.value.query.has('export')).toBe(false);
});

it('says on other screens too that something is missing', async () => {
  const { end } = pending([{ path: 'Inbox/Scan.pdf', reason: 'broken' }]);
  show(household());
  await userEvent.click(start);
  navigate('/');
  end.resolve();
  await expect.element(page.getByText('The export is done, but not complete.')).toBeVisible();
});

it('ends with the household it belongs to', async () => {
  const { given } = pending();
  const { app, v } = household();
  show({ app, v });
  await userEvent.click(start);
  await vi.waitFor(() => expect(given.signal).toBeDefined());
  Object.assign(app.vault, { value: null });
  expect(given.signal?.aborted).toBe(true);
});

it('tells members what they get', async () => {
  show(household({ role: 'partial' }));
  await expect.element(panel).toMatchTextContent(/everything you can see/);
  await expect.element(panel).not.toMatchTextContent(/Family summary/);
});

it('is a command, and clears old copies when the app starts', async () => {
  const [command] = feature.commands ?? [];
  expect(command?.title('')).toBe('Export the household as a ZIP file');
  show(household());
  await vi.waitFor(() => expect(clearCopies).toHaveBeenCalled());
  start.element().blur();
  await command?.run('');
  await expect.element(start).toHaveFocus();
});
