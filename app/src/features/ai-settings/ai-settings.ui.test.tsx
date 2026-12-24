import { signal } from '@preact/signals';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import { AppContext } from '../../app.ts';
import type { App } from '../../app.ts';
import { followChoice, providers } from '../../ai/active.ts';
import { fakeProvider } from '../../ai/testing/fakeProvider.ts';
import type { FakeProvider } from '../../ai/testing/fakeProvider.ts';
import { AiError } from '../../ai/types.ts';
import type { AiErrorKind, AiProvider, ProviderDef } from '../../ai/types.ts';
import { deferred } from '../../core/testing.ts';
import { closeDialogs, DialogHost } from '../../shell/dialogs.tsx';
import { startRouter } from '../../shell/router.ts';
import { ToastHost } from '../../shell/toasts.tsx';
import { Card } from '../../ui/Card.tsx';
import AiPanel from './AiPanel.tsx';
import { disclosures } from './services.ts';

type State = Awaited<ReturnType<ProviderDef['state']>>;
type Doc = Record<string, { v: string }>;

const all = providers as ProviderDef[];
const shipped = [...all];
const NO_ROOM = 'There is no room for the model.';
const button = (name: string) => page.getByRole('button', { name, exact: true });
let doc: ReturnType<typeof signal<Doc | undefined>>;
let load: () => Promise<Doc | undefined>;
let stop: () => void;

function def(id: 'chrome' | 'anthropic', state: State, provider: AiProvider): ProviderDef {
  return {
    id,
    label: id === 'chrome' ? 'Gemini Nano' : 'Anthropic',
    defaultModel: id === 'chrome' ? '' : 'claude-sonnet-5-6',
    needsKey: id !== 'chrome',
    state: async () => state,
    create: async () => {
      if (state === 'unavailable') throw new AiError('browser-blocked', NO_ROOM);
      return provider;
    },
  };
}

function show(o: { here?: string; chosen?: string; status?: string } = {}): void {
  if (o.here) localStorage.setItem('deedbox.ai', o.here);
  const set = (path: string[], v: string) =>
    (doc.value = { ...doc.value, [path.join('/')]: { v } });
  if (o.chosen) {
    set(['provider'], o.chosen);
    set(['key'], o.chosen === 'chrome' ? '' : 'secret');
  }
  const store = {
    value: doc,
    load: () => load(),
    edit: async (change: (e: unknown) => void) => change({ set }),
  };
  const app = {
    auth: { state: signal({ status: o.status ?? 'active' }) },
    private: { doc: () => store },
  } as unknown as App;
  stop = followChoice(app);
  mount(
    <AppContext.Provider value={app}>
      <Card title="Reading">
        <AiPanel />
      </Card>
      <DialogHost />
      <ToastHost />
    </AppContext.Provider>,
  );
}

beforeEach(() => {
  doc = signal(undefined);
  load = async () => doc.value;
  stop = startRouter([]);
});
afterEach(() => {
  stop();
  closeDialogs();
  all.splice(0, all.length, ...shipped);
  localStorage.removeItem('deedbox.ai');
  vi.restoreAllMocks();
});

it('offers what this browser can run, and says where the text goes', async () => {
  const none = fakeProvider([]);
  all.splice(0, all.length, def('anthropic', 'ready', none), def('chrome', 'unavailable', none));
  show();
  await expect.element(button('Set up Anthropic')).toBeVisible();
  await expect.element(page.getByText('Sends text to api.anthropic.com')).toBeVisible();
  await expect.element(page.getByText('Reads on this device')).toBeVisible();
  await expect.element(page.getByText(NO_ROOM)).toBeVisible();
  await expect.element(button('Set up Gemini Nano')).not.toBeInTheDocument();
  await expectAccessible();
});

it('tells each provider apart before it is turned on', () => {
  const texts = shipped.map((found) => disclosures(found).join(' '));
  expect(new Set(texts).size).toBe(shipped.length);
  const none = fakeProvider([]);
  expect(disclosures(def('chrome', 'ready', none)).join(' ')).toMatch(/stays on this device/);
});

it('says what is missing before anything is saved', async () => {
  show();
  await userEvent.click(button('Set up OpenAI'));
  await userEvent.clear(page.getByLabelText('Model'));
  await userEvent.click(button('Turn on'));
  await expect.element(page.getByText('Paste the key from OpenAI.')).toBeVisible();
  await expect.element(page.getByText('Enter the name of a model.')).toBeVisible();
  await expect
    .element(page.getByRole('link', { name: 'Create a key at OpenAI' }))
    .toHaveAttribute('href', 'https://platform.openai.com/api-keys');
  await expectAccessible();
  expect(doc.value).toBeUndefined();
});

it('downloads a model from a click and shows how far it is', async () => {
  const done = deferred();
  const provider = fakeProvider([{ ok: true }], { id: 'chrome' });
  let report: ((fraction: number) => void) | undefined;
  const create = async (o: Parameters<ProviderDef['create']>[0]) => {
    report = (fraction) => o.onProgress?.(fraction);
    await done.promise;
    return provider;
  };
  const remove = vi.fn(async () => Promise.reject(new Error('in use')));
  all.splice(0, all.length, { ...def('chrome', 'downloadable', provider), create, remove });
  show({ here: 'chrome', chosen: 'chrome' });
  await userEvent.click(button('Download model'));
  await vi.waitFor(() => expect(report).toBeDefined());
  report?.(0.4);
  await expect.element(page.getByRole('progressbar')).toHaveAttribute('value', '0.4');
  await expectAccessible();
  done.resolve();
  await userEvent.click(button('Test'));
  await expect.element(page.getByText('Gemini Nano works.')).toBeVisible();
  await expect.element(page.getByText('stays on this device', { exact: false })).toBeVisible();

  vi.spyOn(console, 'warn').mockImplementation(() => {});
  await userEvent.click(button('Delete the downloaded model'));
  await expect.element(page.getByText('The model could not be deleted.')).toBeVisible();
});

it.each<[State, RegExp]>([
  ['downloading', /Downloading the model/],
  ['unavailable', /no room for the model/],
])('says when a model that is on is %s', async (state, text) => {
  all.splice(0, all.length, def('chrome', state, fakeProvider([])));
  show({ here: 'chrome', chosen: 'chrome' });
  await expect.element(page.getByText(text)).toBeVisible();
  await expect.element(button('Test')).not.toBeInTheDocument();
});

it('says what a model on this device lacks, when it is downloaded and when it is tested', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const tested = fakeProvider([new AiError('browser-blocked', NO_ROOM)], { id: 'chrome' });
  const create = vi
    .fn<ProviderDef['create']>()
    .mockRejectedValueOnce(new AiError('browser-blocked', NO_ROOM))
    .mockRejectedValueOnce(new AiError('offline', 'net::ERR'))
    .mockResolvedValue(tested);
  all.splice(0, all.length, { ...def('chrome', 'downloadable', tested), create });
  show({ here: 'chrome', chosen: 'chrome' });
  await userEvent.click(button('Download model'));
  await expect.element(page.getByRole('alert')).toMatchTextContent(NO_ROOM);
  await userEvent.click(button('Download model'));
  await expect.element(page.getByRole('alert')).toMatchTextContent(/could not be downloaded/);
  await userEvent.click(button('Download model'));
  await userEvent.click(button('Test'));
  await expect.element(page.getByRole('alert')).toMatchTextContent(NO_ROOM);
});

it('says whose documents go to the service, and which never do', () => {
  const text = disclosures(def('anthropic', 'ready', fakeProvider([]))).join(' ');
  expect(text).toContain('also what others have added and what is there already');
  expect(text).toContain('when somebody has it read again or replaces it');
  expect(text).toContain('Documents in Passwords and saved Family summaries are never sent');
});

it('says that what Ask looks up goes to the service too', () => {
  const none = fakeProvider([]);
  expect(disclosures(def('anthropic', 'ready', none)).join(' ')).toMatch(/When you use Ask/);
  expect(disclosures(def('chrome', 'ready', none)).join(' ')).not.toMatch(/When you use Ask/);
});

it('says that help with a eulogy goes to the service too', () => {
  const none = fakeProvider([]);
  expect(disclosures(def('anthropic', 'ready', none)).join(' ')).toMatch(/draft of a eulogy/);
  expect(disclosures(def('chrome', 'ready', none)).join(' ')).not.toMatch(/eulogy/);
});

it.each<[AiErrorKind, RegExp]>([
  ['key', /did not accept the request/],
  ['browser-blocked', /does not accept requests from a browser/],
  ['refused', /refused to answer/],
  ['too-long', /could not take the test/],
  ['rate', /is busy/],
  ['offline', /could not be reached/],
  ['bad-output', /not in a way that Deedbox can use/],
])('explains a test that ends with %s', async (kind, text) => {
  const provider: FakeProvider = fakeProvider([new AiError(kind)]);
  all.splice(0, all.length, def('anthropic', 'ready', provider));
  show({ here: 'anthropic', chosen: 'anthropic' });
  await userEvent.click(button('Test'));
  await expect.element(page.getByRole('alert')).toMatchTextContent(text);
  await expect.element(page.getByText('Not working')).toBeVisible();
});

it('tries a changed model out at once, and keeps a key that is not typed again', async () => {
  const provider = fakeProvider([{ ok: true }]);
  all.splice(0, all.length, def('anthropic', 'ready', provider));
  show({ here: 'anthropic', chosen: 'anthropic' });
  await userEvent.click(button('Change key or model'));
  await userEvent.fill(page.getByLabelText('Model'), 'claude-other');
  await userEvent.click(button('Save'));
  await expect.element(page.getByText('Anthropic works.')).toBeVisible();
  expect(provider.requests).not.toHaveLength(0);
  expect(doc.value).toMatchObject({ model: { v: 'claude-other' }, key: { v: 'secret' } });
});

it('says why it cannot show the choice', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  load = async () => Promise.reject(new Error('offline'));
  show();
  await expect.element(page.getByText(/could not be loaded/)).toBeVisible();
  load = async () => undefined;
  await userEvent.click(button('Try again'));
  await expect.element(button('Set up OpenAI')).toBeVisible();
});

it('waits for the session to come back', async () => {
  show({ status: 'expired' });
  await expect.element(page.getByText(/Reconnect with Google/)).toBeVisible();
  await expect.element(button('Set up OpenAI')).not.toBeInTheDocument();
});
