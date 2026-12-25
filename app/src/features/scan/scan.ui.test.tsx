import { signal } from '@preact/signals';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import certificateUrl from '../../../../e2e/fixtures/photos/certificate.jpg?url';
import firstUrl from '../../../../e2e/fixtures/photos/agreement-1.jpg?url';
import secondUrl from '../../../../e2e/fixtures/photos/agreement-2.jpg?url';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import { AppContext } from '../../app.ts';
import { replaceScan } from '../../inbox/replace.ts';
import { MOST_BYTES } from '../../scan/assemble.ts';
import { scanDraft } from '../../scan/draft.ts';
import { closeDialogs, DialogHost } from '../../shell/dialogs.tsx';
import { navigate, route, startRouter } from '../../shell/router.ts';
import { ToastHost } from '../../shell/toasts.tsx';
import type { Draft } from '../../store/cache.ts';
import { enqueue } from '../../uploads/queue.ts';
import { filesVault } from '../../vault/ops/files.testing.ts';
import feature from './feature.ts';
import Scan from './Scan.tsx';
import ScanSource from './ScanSource.tsx';

vi.mock('../../uploads/queue.ts', () => ({ enqueue: vi.fn(async () => ['new']) }));
vi.mock('../../inbox/replace.ts', () => ({ replaceScan: vi.fn(async () => {}) }));

const NO = { canEdit: false };

function household(role: 'owner' | 'partial' = 'owner') {
  const at = filesVault({
    role,
    pages: [
      { id: 'home', type: 'insurance.home', title: 'Home insurance' },
      { id: 'car', type: 'insurance.vehicle', title: 'Car', can: NO },
    ],
    files: [{ id: 'policy', name: 'Policy.pdf', dest: { to: 'page', pageId: 'home' } }],
  });
  const kept = new Map<string, Draft>();
  Object.assign(at.app.auth, { session: () => new AbortController().signal });
  Object.assign(at.app.cache, {
    drafts: async () => [...kept.values()],
    putDraft: async (draft: Draft) => void kept.set(draft.id, draft),
    dropDraft: async (id: string) => void kept.delete(id),
  });
  return { ...at, kept };
}

let stopRouter = () => {};
beforeEach(() => {
  history.replaceState(null, '', '#/scan');
  stopRouter = startRouter(feature.routes ?? []);
  vi.clearAllMocks();
});
afterEach(() => {
  closeDialogs();
  stopRouter();
});

function show({ app }: Pick<ReturnType<typeof household>, 'app'>, address = '/scan') {
  navigate(address, { replace: true });
  const Screen = () => {
    const { path, query } = route.value;
    return path === '/scan' ? <Scan query={query} /> : <h1>Another screen</h1>;
  };
  mount(
    <AppContext.Provider value={app}>
      <Screen />
      <DialogHost />
      <ToastHost />
    </AppContext.Provider>,
  );
}

/** Smaller than from a phone, because how a page is made has its own tests. */
async function photo(url: string, name = 'IMG_1.jpg'): Promise<File> {
  const full = await createImageBitmap(await (await fetch(url)).blob());
  const canvas = new OffscreenCanvas(full.width / 3, full.height / 3);
  canvas.getContext('2d')?.drawImage(full, 0, 0, canvas.width, canvas.height);
  return new File([await canvas.convertToBlob({ type: 'image/jpeg' })], name);
}
const button = (name: string) => page.getByRole('button', { name, exact: true });
const thumbs = () => [...document.querySelectorAll('[data-page]')];
const library = () => page.getByLabelText(/^Choose (more )?photos$/);

async function addPages(...urls: string[]) {
  const before = thumbs().length;
  await userEvent.upload(library(), await Promise.all(urls.map((url) => photo(url))));
  await expect.poll(() => thumbs().length, { timeout: 10_000 }).toBe(before + urls.length);
  await expect
    .poll(() => document.querySelectorAll('[data-page] img').length, { timeout: 10_000 })
    .toBe(before + urls.length);
}

describe('collecting pages', () => {
  it('finds the page in each photo and shows it as it will be', async () => {
    const at = household();
    show(at);
    await expect.element(library()).toBeInTheDocument();
    await expectAccessible();
    await addPages(firstUrl, secondUrl);
    const scan = await scanDraft(at.v);
    expect(scan.pages.value.map(({ found }) => found)).toEqual([true, true]);
    await expect
      .element(page.getByText('Page added. The scan has 2 pages now.'))
      .toBeInTheDocument();
    await expectAccessible();
  });

  it('takes the next photo while it looks at the last one, and keeps them in order', async () => {
    const at = household();
    show(at);
    await expect.element(library()).toBeInTheDocument();
    const input = library().element() as HTMLInputElement;
    const choose = (...photos: File[]) => {
      Object.defineProperty(input, 'files', { value: photos, configurable: true });
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const [one, two, three] = await Promise.all(
      [firstUrl, secondUrl, certificateUrl].map((url) => photo(url)),
    );
    if (!one || !two || !three) throw new Error('no photos');
    input.focus();
    choose(one, two);
    choose(new File(['x'], 'Notes.jpg'), three);
    await expect.element(page.getByText(/“Notes.jpg” cannot be opened/)).toBeVisible();
    const scan = await scanDraft(at.v);
    const order = scan.pages.value.map((kept) => [one, two, three].indexOf(kept.photo as File));
    expect(order).toEqual([0, 1, 2]);
    expect(document.activeElement).toBe(input);
    await expect.element(page.getByText(/^Looking for/)).not.toBeInTheDocument();
  });

  it('uses the whole photo where it finds no page, and says so', async () => {
    const canvas = new OffscreenCanvas(300, 400);
    canvas.getContext('2d')?.fillRect(0, 0, 300, 400);
    show(household());
    await userEvent.upload(library(), new File([await canvas.convertToBlob()], 'Dark.png'));
    await expect.element(page.getByText(/^No edges were found/)).toBeVisible();
    await userEvent.click(button('Correct the corners of page 1'));
    await userEvent.click(button('Done'));
    await expect.element(page.getByText(/^No edges were found/)).not.toBeInTheDocument();
  });

  it('says which files are no photos, and takes the others', async () => {
    show(household());
    const huge = new File(['x'], 'Huge.jpg', { type: 'image/jpeg' });
    Object.defineProperty(huge, 'size', { value: MOST_BYTES + 1 });
    await expect.element(library()).toBeInTheDocument();
    const input = library().element() as HTMLInputElement;
    const files = [
      new File(['x'], 'IMG_7.HEIC'),
      new File(['x'], 'Notes.jpg', { type: 'image/jpeg' }),
      huge,
      await photo(firstUrl),
    ];
    Object.defineProperty(input, 'files', { value: files, configurable: true });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    const alert = page.getByRole('alert');
    await expect.element(alert.getByText(/“IMG_7.HEIC” is a HEIC photo/)).toBeVisible();
    await expect.element(alert.getByText(/“Notes.jpg” cannot be opened/)).toBeVisible();
    await expect.element(alert.getByText(/“Huge.jpg” is larger than 50/)).toBeVisible();
    await expect.poll(() => thumbs().length).toBe(1);
    await expectAccessible();
    await userEvent.click(alert.getByRole('button', { name: 'Dismiss' }));
    await expect.element(alert).not.toBeInTheDocument();
    await expect.element(page.getByLabelText('Choose more photos')).toHaveFocus();
  });

  it('turns, moves and retakes pages', async () => {
    const at = household();
    show(at);
    await addPages(firstUrl, secondUrl);
    const scan = await scanDraft(at.v);
    const [one, two] = scan.pages.value.map(({ id }) => id);
    await userEvent.click(button('Turn page 1'));
    expect(scan.pages.value[0]?.turns).toBe(1);
    await userEvent.click(button('Move Page 1 down'));
    expect(scan.pages.value.map(({ id }) => id)).toEqual([two, one]);

    const chosen = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
    await userEvent.click(button('Actions for page 2'));
    await userEvent.click(page.getByRole('menuitem', { name: 'Take it again' }));
    expect(chosen).toHaveBeenCalledOnce();
    chosen.mockRestore();
    const input = document.querySelector<HTMLInputElement>('input[hidden]');
    if (!input) throw new Error('no input');
    const data = new DataTransfer();
    data.items.add(await photo(certificateUrl));
    input.files = data.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await expect.poll(() => scan.pages.value[1]?.turns, { timeout: 10_000 }).toBe(0);
    expect(scan.pages.value.map(({ id }) => id)).toEqual([two, one]);
  });

  it('deletes a page, moves the focus to the next one, and can bring it back', async () => {
    const at = household();
    show(at);
    await addPages(firstUrl, secondUrl);
    const scan = await scanDraft(at.v);
    const before = scan.pages.value.map(({ id }) => id);
    await userEvent.click(button('Actions for page 1'));
    await userEvent.click(page.getByRole('menuitem', { name: 'Delete' }));
    await expect
      .poll(() => thumbs().map((thumb) => thumb.getAttribute('data-page')))
      .toEqual([before[1]]);
    await expect.poll(() => document.activeElement).toBe(thumbs()[0]);
    await userEvent.click(button('Undo'));
    await expect.poll(() => scan.pages.value.map(({ id }) => id)).toEqual(before);
  });

  it('deletes all pages only after asking', async () => {
    const at = household();
    show(at);
    await addPages(firstUrl);
    await userEvent.click(button('Delete all pages'));
    await userEvent.click(button('Cancel'));
    expect(thumbs()).toHaveLength(1);
    await userEvent.click(button('Delete all pages'));
    await userEvent.click(
      page.getByRole('dialog').getByRole('button', { name: 'Delete all pages' }),
    );
    await expect.poll(() => thumbs().length).toBe(0);
    await expect.poll(() => document.activeElement).toBe(library().element());
    expect(at.kept.size).toBe(0);
  });
});

describe('the corners of a page', () => {
  const corner = (name: string) => page.getByRole('slider', { name: `${name} corner` });
  const text = (name: string) => corner(name).element().getAttribute('aria-valuetext');

  it('move with the keyboard and with the pointer', async () => {
    const at = household();
    show(at);
    await addPages(firstUrl);
    const scan = await scanDraft(at.v);
    const before = scan.pages.value[0]?.quad;
    await userEvent.click(button('Correct the corners of page 1'));
    await expect.poll(() => text('Top left')).toBe('16% from the left, 13% from the top');
    await expectAccessible();

    (corner('Top left').element() as HTMLElement).focus();
    await userEvent.keyboard('{Shift>}{ArrowRight}{ArrowDown}{/Shift}{ArrowLeft}');
    expect(text('Top left')).toBe('19% from the left, 17% from the top');

    const handle = corner('Bottom right').element() as HTMLElement;
    const photoBox = handle.parentElement?.getBoundingClientRect() ?? new DOMRect();
    const box = handle.getBoundingClientRect();
    const [x, y] = [box.x + box.width / 2 + 4, box.y + box.height / 2 - 3];
    const send = (type: string, clientX: number, clientY: number) =>
      handle.dispatchEvent(
        new PointerEvent(type, { bubbles: true, pointerId: 1, clientX, clientY }),
      );
    // Only a real pointer can be captured.
    handle.setPointerCapture = () => {};
    send('pointermove', x + 50, y);
    await expect.poll(() => text('Bottom right')).toBe('89% from the left, 84% from the top');
    send('pointerdown', x, y);
    await expect.poll(() => text('Bottom right')).toBe('89% from the left, 84% from the top');
    send('pointermove', x - photoBox.width / 10, y - photoBox.height / 10);
    await expect.poll(() => text('Bottom right')).toBe('79% from the left, 74% from the top');
    send('pointerup', x, y);
    send('pointermove', x, y);
    await expect.poll(() => text('Bottom right')).toBe('79% from the left, 74% from the top');

    await userEvent.click(button('Cancel'));
    expect(scan.pages.value[0]?.quad).toBe(before);
  });

  it('can be those of the photo', async () => {
    const at = household();
    show(at);
    await addPages(firstUrl);
    await userEvent.click(button('Correct the corners of page 1'));
    await userEvent.click(button('Use the whole photo'));
    await userEvent.click(button('Done'));
    const scan = await scanDraft(at.v);
    await expect
      .poll(() => scan.pages.value[0]?.quad.map(({ x, y }) => [x, y]))
      .toEqual([
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ]);
  });
});

describe('saving', () => {
  it('sends one PDF to the Inbox and forgets the pages', async () => {
    const at = household();
    show(at);
    await addPages(firstUrl, secondUrl);
    await userEvent.fill(page.getByLabelText('Name'), 'Lease.pdf');
    await userEvent.click(page.getByRole('radio', { name: /^Black and white/ }));
    await userEvent.click(button('Save to the Inbox'));
    await expect.poll(() => route.value.path, { timeout: 20_000 }).toBe('/inbox');
    const [, dest, files, o] = vi.mocked(enqueue).mock.calls[0] ?? [];
    expect(dest).toEqual({ to: 'inbox' });
    expect(files?.[0]).toMatchObject({ name: 'Lease.pdf', type: 'application/pdf' });
    expect(o).toEqual({ source: 'scan' });
    await expect.element(page.getByText('“Lease.pdf” is in the Inbox.')).toBeVisible();
    expect(at.kept.size).toBe(0);
  });

  it('files the scan in the record it was opened from', async () => {
    show(household(), '/scan?page=home&slot=policy&docType=insurance.policy');
    await expect.element(page.getByText(/It goes to Home insurance\.$/)).toBeVisible();
    await addPages(firstUrl);
    await userEvent.click(button('Save to Home insurance'));
    await expect.poll(() => route.value.path, { timeout: 20_000 }).toBe('/p/home');
    const [, dest, files, o] = vi.mocked(enqueue).mock.calls[0] ?? [];
    expect(dest).toEqual({ to: 'page', pageId: 'home', slot: 'policy' });
    expect(files?.[0]?.name).toMatch(/^Scan .*2027\.pdf$/);
    expect(o).toEqual({ source: 'scan', docType: 'insurance.policy' });
  });

  it('takes the place of a filed document', async () => {
    show(household(), '/scan?replace=policy');
    await expect
      .element(page.getByRole('heading', { name: 'New scan of Policy.pdf' }))
      .toBeVisible();
    await addPages(firstUrl);
    await expect.element(page.getByLabelText('Name')).not.toBeInTheDocument();
    await userEvent.click(button('Replace the old scan'));
    await expect.poll(() => route.value.path, { timeout: 20_000 }).toBe('/inbox/policy');
    expect(vi.mocked(replaceScan).mock.calls[0]?.[1].id).toBe('policy');
    expect(enqueue).not.toHaveBeenCalled();
  });

  it.each([
    ['fails', () => Promise.reject(new Error('no'))],
    ['is given up', async () => []],
  ])('keeps the pages when the upload %s', async (_, answer) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.mocked(enqueue).mockImplementationOnce(answer);
    const at = household();
    show(at);
    await addPages(firstUrl);
    await userEvent.click(button('Save to the Inbox'));
    await expect.poll(() => vi.mocked(enqueue).mock.calls.length, { timeout: 20_000 }).toBe(1);
    await expect.poll(() => document.activeElement).toBe(button('Save to the Inbox').element());
    expect(thumbs()).toHaveLength(1);
    expect(route.value.path).toBe('/scan');
    expect(at.kept.size).toBe(2);
  });

  it('waits for a connection', async () => {
    const at = household();
    show(at);
    await addPages(firstUrl);
    Object.assign(at.v.editable, { value: false });
    await expect.element(page.getByText(/^You need a connection to save/)).toBeVisible();
    await expect.element(button('Save to the Inbox')).not.toBeInTheDocument();
  });
});

it('asks before it uses the pages of an unfinished scan for another place', async () => {
  const at = household();
  show(at);
  await addPages(firstUrl);
  navigate('/scan?page=home');
  await expect
    .element(page.getByText(/^This page is from a scan you did not finish/))
    .toBeVisible();
  await expect.element(button('Save to Home insurance')).not.toBeInTheDocument();
  await expectAccessible();
  await userEvent.click(button('Use here'));
  await expect.element(button('Save to Home insurance')).toBeVisible();
  await expect.element(page.getByLabelText('Choose more photos')).toHaveFocus();
});

describe('people without the right to', () => {
  it.each([
    ['partial', '/scan', 'You cannot add documents here.', '#/add'],
    ['owner', '/scan?page=car', 'You cannot add documents here.', '#/add'],
    ['partial', '/scan?replace=policy', /^You cannot replace this document/, '#/files'],
  ] as const)('%s at %s', async (role, address, text, href) => {
    show(household(role), address);
    await expect.element(page.getByText(text)).toBeVisible();
    await expect.element(library()).not.toBeInTheDocument();
    await expect.element(page.getByRole('link')).toHaveAttribute('href', href);
    await expectAccessible();
  });
});

it('leads from the screen for adding files to the same place', async () => {
  const at = household();
  navigate('/add?page=home&docType=insurance.policy');
  const dest = { to: 'page', pageId: 'home' } as const;
  mount(<ScanSource vault={at.v} dest={dest} onDone={() => {}} />);
  await expect
    .element(page.getByRole('link', { name: 'Start a scan' }))
    .toHaveAttribute('href', '#/scan?page=home&docType=insurance.policy');
  await expectAccessible();
});

it('is an action for those who have an Inbox', () => {
  const vault = signal<unknown>(null);
  const stop = feature.start?.({ vault } as never);
  const [command] = feature.commands ?? [];
  expect(command?.when?.('')).toBe(false);
  vault.value = household('partial').v;
  expect(command?.when?.('')).toBe(false);
  vault.value = household().v;
  expect(command?.when?.('')).toBe(true);
  void command?.run('');
  expect(route.value.path).toBe('/scan');
  stop?.();
  expect(command?.when?.('')).toBe(false);
});
