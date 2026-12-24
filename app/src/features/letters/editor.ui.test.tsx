import { signal } from '@preact/signals';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { memoryVault } from '../../../test/memoryVault.ts';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import { activeProvider, AiError } from '../../ai/types.ts';
import type { AiErrorKind, AiProvider } from '../../ai/types.ts';
import { AppContext } from '../../app.ts';
import { GoogleError } from '../../google/http.ts';
import { closeDialogs, DialogHost } from '../../shell/dialogs.tsx';
import { navigate, route, startRouter } from '../../shell/router.ts';
import { ToastHost } from '../../shell/toasts.tsx';
import type { OpenVault } from '../../vault/open.ts';
import * as files from '../../vault/ops/files.ts';
import { createPage } from '../../vault/ops/pages.ts';
import { writeTags } from '../../vault/tags.ts';
import Editor from './Editor.tsx';
import feature from './feature.ts';
import * as pdf from './savePdf.ts';
import { closeLetters } from './sessions.ts';
import { lettersOf } from './which.ts';

vi.mock('../../vault/ops/files.ts', () => ({ uploadTo: vi.fn() }));
vi.mock('./savePdf.ts', () => ({ savePdf: vi.fn() }));

let v: Awaited<ReturnType<typeof memoryVault>>;
let stopRouter = () => {};
beforeEach(async () => {
  history.replaceState(null, '', '#/');
  stopRouter = startRouter(feature.routes ?? []);
  v = await memoryVault();
  const { cache, drive } = v.app;
  Object.assign(cache, { blobs: async () => [], blob: async () => null });
  Object.assign(drive, { revisions: async () => [] });
  vi.mocked(files.uploadTo).mockImplementation(async (at, dest, file, { id = '', source }) => {
    const pageId = dest.to === 'page' ? dest.pageId : '';
    const parent = at.model.pages.peek().get(pageId)?.folderId ?? '';
    const appProperties = writeTags({
      kind: 'file',
      vault: at.id,
      id: pageId,
      status: 'filed',
      src: source,
    });
    const about = { id, name: file.name, mimeType: file.type, parents: [parent], appProperties };
    await at.feed.ingest([await at.app.drive.createText(about, await file.text())]);
    return id;
  });
  await createPage(v, { id: 'lola', type: 'resources.letter', title: 'To Lola' });
  await createPage(v, {
    id: 'eulogy',
    type: 'resources.eulogy',
    title: 'Eulogy for Lola',
    fields: { about: 'Lola', speaker: 'Sam' },
  });
  await createPage(v, {
    id: 'person',
    type: 'family.person',
    title: 'Lola',
    fields: { birthPlace: 'Vigo' },
  });
});
afterEach(() => {
  closeDialogs();
  closeLetters();
  stopRouter();
  activeProvider.value = null;
});

function Routed() {
  const { params, query } = route.value;
  return <Editor params={params} query={query} />;
}

function open(path: string) {
  navigate(path);
  const app = { ...v.app, vault: signal<OpenVault | null>(v) };
  return mount(
    <AppContext.Provider value={app}>
      <Routed />
      <DialogHost />
      <ToastHost />
    </AppContext.Provider>,
  );
}

const button = (name: string) => page.getByRole('button', { name, exact: true });
const area = () => page.getByRole('textbox', { name: 'Text of the letter' });
const value = () => (area().element() as HTMLTextAreaElement).value;
const stored = async () => {
  const [file] = lettersOf(v, route.value.params['pageId'] ?? '');
  return file ? (await v.app.drive.content(file.id)).text() : null;
};

it('writes, formats and shows a letter', async () => {
  const root = open('/letters/lola');
  await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent('To Lola');
  await expect.element(button('Save as PDF')).toBeDisabled();
  await userEvent.type(area(), 'Dear Lola');
  await expect.element(page.getByText('Not saved yet')).toBeVisible();
  await expectAccessible();

  (area().element() as HTMLTextAreaElement).setSelectionRange(5, 9);
  await userEvent.click(button('Bold'));
  expect(value()).toBe('Dear **Lola**');
  await expect.element(area()).toHaveFocus();
  // The browser can undo what the button did.
  document.execCommand('undo');
  expect(value()).toBe('Dear Lola');
  (area().element() as HTMLTextAreaElement).setSelectionRange(5, 9);
  await userEvent.keyboard('{Control>}i{/Control}');
  expect(value()).toBe('Dear *Lola*');
  await userEvent.keyboard('{Control>}i{/Control}');
  expect(value()).toBe('Dear Lola');
  await userEvent.click(button('Heading'));
  expect(value()).toBe('## Dear Lola');

  await userEvent.click(page.getByRole('tab', { name: 'Preview' }));
  await expect.element(page.getByRole('heading', { level: 2 })).toHaveTextContent('Dear Lola');
  await expect.element(page.getByText('Saved', { exact: true })).toBeVisible();
  expect(await stored()).toBe('## Dear Lola');
  await expectAccessible(root);
});

it('keeps who it is for in the record, and says that nothing is sent', async () => {
  open('/letters/lola');
  await expect
    .element(page.getByText('For the record only. Deedbox does not send it to anybody.'))
    .toBeVisible();
  await userEvent.type(page.getByRole('textbox', { name: 'Meant for' }), 'Lola');
  await userEvent.click(area());
  await vi.waitFor(() =>
    expect(v.model.pages.value.get('lola')?.doc.fields['recipients']?.v).toEqual(['Lola']),
  );
});

it('keeps what cannot be saved, also while somebody is elsewhere', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const upload = vi.mocked(files.uploadTo).getMockImplementation();
  vi.mocked(files.uploadTo).mockRejectedValue(new GoogleError('offline', 0, 'offline'));
  open('/letters/lola');
  await userEvent.type(area(), 'Dear');
  await userEvent.tab();
  await expect.element(page.getByRole('alert').getByText(/could not be saved/)).toBeVisible();
  await expectAccessible();
  navigate('/letters/nothing');
  await expect.element(page.getByText('There is no such letter')).toBeVisible();
  await expect
    .element(page.getByText('The letter is not saved yet.', { exact: false }))
    .toBeVisible();
  if (upload) vi.mocked(files.uploadTo).mockImplementation(upload);
  await userEvent.click(button('Open'));
  await expect.element(area()).toHaveValue('Dear');
  await vi.waitFor(async () => expect(await stored()).toBe('Dear'));
  warn.mockRestore();
});

it('shows both versions after a conflict', async () => {
  open('/letters/lola');
  await userEvent.type(area(), 'Dear');
  await userEvent.tab();
  await vi.waitFor(async () => expect(await stored()).toBe('Dear'));
  const [first] = lettersOf(v, 'lola');
  await v.app.drive.replaceText(first?.id ?? '', 'Theirs', 'text/markdown');
  await userEvent.type(area(), ' Lola');
  await userEvent.tab();
  await expect.element(page.getByText(/Both versions are kept/)).toBeVisible();
  await expect.element(page.getByLabelText('Version')).toBeVisible();
  await expectAccessible();
  await userEvent.click(page.getByRole('link', { name: 'Open the other version' }));
  await expect.element(area()).toHaveValue('Theirs');
  expect(lettersOf(v, 'lola')).toHaveLength(2);
});

it('says when it cannot be opened, and opens it then', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const get = vi.spyOn(v.app.drive, 'get').mockRejectedValue(new GoogleError('server', 500, ''));
  open('/letters/lola?file=gone');
  await expect.element(page.getByRole('alert').getByText(/could not be opened/)).toBeVisible();
  get.mockRestore();
  await v.app.drive.createText(
    {
      id: 'gone',
      name: 'Letter.md',
      mimeType: 'text/markdown',
      parents: [v.model.pages.value.get('lola')?.folderId ?? ''],
      appProperties: writeTags({ kind: 'file', vault: v.id, id: 'lola', src: 'letter' }),
    },
    'Found',
  );
  await userEvent.click(button('Try again'));
  await expect.element(area()).toHaveValue('Found');
  warn.mockRestore();
});

it('is for reading only where nothing may be changed', async () => {
  open('/letters/lola');
  await userEvent.type(area(), 'Dear *Lola*');
  await userEvent.tab();
  await vi.waitFor(async () => expect(await stored()).toBe('Dear *Lola*'));
  v.makeReadOnly();
  await expect.element(page.getByText('Read only')).toBeVisible();
  await expect.element(page.getByText('Dear Lola')).toBeVisible();
  expect(page.getByRole('textbox').query()).toBeNull();
  expect(button('Save as PDF').query()).toBeNull();
  await expectAccessible();
});

it('saves a PDF, or says that it could not', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.mocked(pdf.savePdf).mockRejectedValueOnce(new Error('no font'));
  vi.mocked(pdf.savePdf).mockResolvedValueOnce({ id: 'made', name: 'To Lola.pdf' });
  open('/letters/lola');
  await userEvent.type(area(), 'Dear');
  await userEvent.click(button('Save as PDF'));
  await expect.element(page.getByText('The PDF could not be made.')).toBeVisible();
  await userEvent.click(button('Save as PDF'));
  await expect.element(page.getByText('“To Lola.pdf” is in the record.')).toBeVisible();
  await userEvent.click(button('Open'));
  expect(route.value.path).toBe('/f/made');
  warn.mockRestore();
});

/** Goes through the first two steps. */
async function toFacts() {
  await userEvent.click(button('Help me write'));
  await expect.element(page.getByLabelText('Who is it about?')).toHaveValue('Lola');
  await expect.element(page.getByLabelText('Who speaks?')).toHaveValue('Sam');
  await expectAccessible();
  await userEvent.click(button('Next'));
  await expect.element(page.getByLabelText('What were they like?')).toHaveFocus();
  await userEvent.type(page.getByLabelText('What were they like?'), 'Kind');
  await userEvent.click(button('Next'));
}

it('makes an outline without a provider, after what is there, and takes it back', async () => {
  open('/letters/eulogy');
  await userEvent.type(area(), 'Mine');
  await toFacts();
  await expect.element(page.getByText(/^No AI provider is turned on/)).toBeVisible();
  await expect.element(page.getByRole('checkbox', { name: 'Place of birth: Vigo' })).toBeChecked();
  await expectAccessible();
  await userEvent.click(page.getByRole('checkbox', { name: 'Place of birth: Vigo' }));
  await userEvent.click(button('Make an outline'));
  await expect.element(page.getByText('The outline is in the letter.')).toBeVisible();
  expect(value()).toMatch(/^Mine\n\n# Remembering Lola/);
  expect(value()).toContain('- Kind');
  expect(value()).not.toContain('Vigo');
  await userEvent.click(button('Undo'));
  await expect.element(area()).toHaveValue('Mine');
});

it('needs a name', async () => {
  open('/letters/eulogy');
  await userEvent.click(button('Help me write'));
  await userEvent.clear(page.getByLabelText('Who is it about?'));
  await userEvent.click(button('Next'));
  await expect.element(page.getByText('Enter a name.')).toBeVisible();
  await expect.element(page.getByLabelText('Who is it about?')).toHaveFocus();
});

it('says what is sent where, and what went wrong', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const generateStructured = vi.fn<AiProvider['generateStructured']>();
  activeProvider.value = { id: 'openai', maxInputChars: 9000, generateStructured };
  open('/letters/eulogy');
  await toFacts();
  await expect.element(page.getByText(/ticked facts are sent to OpenAI/)).toBeVisible();
  const said: [AiErrorKind, RegExp][] = [
    ['key', /did not accept your key/],
    ['rate', /busy or your limit/],
    ['refused', /declined to write/],
  ];
  for (const [kind, text] of said) {
    generateStructured.mockRejectedValueOnce(new AiError(kind));
    await userEvent.click(button('Write a draft'));
    await expect.element(page.getByText(text)).toBeVisible();
  }
  await userEvent.click(button('Back'));
  expect(page.getByText(/declined to write/).query()).toBeNull();
  await userEvent.click(button('Next'));
  generateStructured.mockResolvedValueOnce({ text: 'Lola was kind.' });
  await userEvent.click(button('Write a draft'));
  await expect.element(page.getByText(/^The draft is in the letter/)).toBeVisible();
  await expect.element(area()).toHaveValue('Lola was kind.');
  warn.mockRestore();
});

it('stops a draft that somebody no longer waits for', async () => {
  let asked: AbortSignal | undefined;
  activeProvider.value = {
    id: 'webgpu',
    maxInputChars: 9000,
    generateStructured: ({ signal: given }) => {
      asked = given;
      return new Promise(() => {});
    },
  };
  open('/letters/eulogy');
  await toFacts();
  await expect.element(page.getByText(/written on this device/)).toBeVisible();
  await userEvent.click(button('Write a draft'));
  expect(asked?.aborted).toBe(false);
  await userEvent.click(button('Back'));
  expect(asked?.aborted).toBe(true);
  await userEvent.click(button('Next'));
  await expect.element(button('Write a draft')).not.toHaveAttribute('aria-disabled');
  await userEvent.keyboard('{Escape}');
  await expect.element(button('Help me write')).toHaveFocus();
  expect(value()).toBe('');
});
