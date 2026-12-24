import type { JSHandle, Page } from '@playwright/test';
import type { ProviderDef } from '@deedbox/app/src/ai/types.ts';
import { AiSettings } from '../../support/aiSettings.ts';
import { expect, test } from '../../support/fixtures.ts';
import type { Site } from '../../support/site.ts';

/** A script made of a module with nothing but a default export leaves that export itself. */
type Provider = JSHandle<ProviderDef[]>;

const SCHEMA = {
  type: 'object',
  properties: { title: { type: 'string' } },
  required: ['title'],
  additionalProperties: false,
} as const;

const stateOf = (provider: Provider) => provider.evaluate(([def]) => def?.state());

/** Turns the model on from a click, as Settings does, and tells what came of it. */
async function turnOn(page: Page, provider: Provider) {
  await provider.evaluate(([def]) => {
    const button = document.createElement('button');
    button.textContent = 'Turn on';
    const outcome = { fractions: [] as number[], maxInputChars: 0, error: '', kind: '' };
    button.addEventListener('click', () => {
      const made = def?.create({
        key: '',
        model: def.defaultModel,
        onProgress: (fraction) => void outcome.fractions.push(fraction),
      });
      const settled = made?.then(
        ({ maxInputChars }) => ({ ...outcome, maxInputChars }),
        ({ kind, message }: { kind: string; message: string }) => ({
          ...outcome,
          kind,
          error: message,
        }),
      );
      Object.assign(window, { settled });
    });
    document.body.replaceChildren(button);
  });
  await page.getByRole('button', { name: 'Turn on' }).click();
  return page.evaluate(
    () =>
      (
        window as unknown as {
          settled: Promise<{
            fractions: number[];
            maxInputChars: number;
            error: string;
            kind: string;
          }>;
        }
      ).settled,
  );
}

/** Asks the model and gives its answer, or the kind of its error. */
const answerTo = (provider: Provider, question: string, abortAfter?: number) =>
  provider.evaluate(
    async ([def], o) => {
      const ai = await def?.create({ key: '', model: def.defaultModel });
      const abort = new AbortController();
      if (o.abortAfter !== undefined) {
        setTimeout(() => abort.abort(new Error('stopped')), o.abortAfter);
      }
      return ai
        ?.generateStructured({
          system: 'File documents.',
          messages: [
            { role: 'user', content: 'Earlier' },
            { role: 'assistant', content: '{}' },
            { role: 'user', content: o.question },
          ],
          schema: o.schema,
          signal: abort.signal,
        })
        .catch(({ kind, message }: { kind?: string; message: string }) => kind ?? message);
    },
    { question, schema: SCHEMA, abortAfter },
  );

/** Chrome's own answers depend on the computer, so this stands in for them. */
const stub = (page: Page, availability: string) =>
  page.addInitScript((initial) => {
    const calls: unknown[] = [];
    let state = initial;
    const answers: Record<string, () => string> = {
      'What is this?': () => '{"title":"Car policy"}',
      'Answer with ok set to true.': () => '{"ok":true}',
      Prose: () => 'It is a car policy',
      'Other shape': () => '{"name":"Car policy"}',
      'Too long': () => {
        throw new DOMException('too much', 'QuotaExceededError');
      },
      Refused: () => {
        throw new DOMException('no', 'NotReadableError');
      },
    };
    const LanguageModel = {
      availability: async (o: object) => {
        calls.push(['availability', Object.keys(o)]);
        return state;
      },
      create: async (o: {
        initialPrompts?: unknown[];
        monitor?: (target: EventTarget) => void;
      }) => {
        if (state === 'unavailable') throw new DOMException('no', 'NotSupportedError');
        if (state !== 'available') {
          if (!navigator.userActivation.isActive) throw new DOMException('', 'NotAllowedError');
          const target = new EventTarget();
          o.monitor?.(target);
          for (const loaded of [0, 0.5, 1]) {
            target.dispatchEvent(new ProgressEvent('downloadprogress', { loaded, total: 1 }));
          }
          state = 'available';
        }
        if (o.initialPrompts) calls.push(['create', o.initialPrompts]);
        return {
          contextWindow: 9216,
          destroy: () => void calls.push(['destroy']),
          prompt: async (input: string, options: { signal: AbortSignal }) => {
            const answer = answers[input];
            if (answer) return answer();
            return new Promise((_, reject) => {
              options.signal.addEventListener('abort', () => reject(options.signal.reason));
            });
          },
        };
      },
    };
    Object.defineProperty(window, 'LanguageModel', { value: LanguageModel });
    Object.assign(window, { calls });
  }, availability);

/** This machine has no graphics processor. */
const graphics = (page: Page, o: { gpu: boolean; adapter: boolean; features: string[] }) =>
  page.addInitScript(({ gpu, adapter, features }) => {
    const found = adapter ? { features: new Set(features) } : null;
    const value = gpu ? { requestAdapter: async () => found } : undefined;
    Object.defineProperty(navigator, 'gpu', { value });
  }, o);

/** What the model on WebGPU needs. */
const capable = { gpu: true, adapter: true, features: ['shader-f16'] };

const withRoom = (page: Page) =>
  page.addInitScript(() => {
    navigator.storage.estimate = async () => ({ quota: 1e10, usage: 0 });
  });

/** Speaks as the engine does, without a model. */
const fakeEngine = (site: Site) =>
  site.replace(
    '/app/vendor/webllm/engine.js',
    `const answers = {
       'What is this?': { type: 'done', text: '{"title":"Car policy"}' },
       'Answer with ok set to true.': { type: 'done', text: '{"ok":true}' },
       Prose: { type: 'done', text: 'A car pol' },
       'Too long': { type: 'failed', name: 'ContextWindowSizeExceededError', message: '' },
     };
     addEventListener('message', ({ data }) => {
       if (data.type === 'load') {
         for (const fraction of [0.4, 1, 0.2]) postMessage({ type: 'progress', fraction });
         postMessage({ type: 'done', text: '' });
       } else if (data.type === 'stop') postMessage({ type: 'done', text: '{"tit' });
       else {
         const answer = answers[data.request.messages.at(-1).content];
         if (answer) postMessage(answer);
       }
     });`,
  );

test.describe('the model built into Chrome', () => {
  for (const [availability, state] of [
    ['available', 'ready'],
    ['downloadable', 'downloadable'],
    ['downloading', 'downloading'],
    ['unavailable', 'unavailable'],
  ] as const) {
    test(`is ${state} when Chrome says ${availability}`, async ({ app, inPage, page }) => {
      await stub(page, availability);
      await app.open();
      const provider: Provider = await inPage('app/src/ai/providers/chrome.ts');
      expect(await stateOf(provider)).toBe(state);
      const made = await turnOn(page, provider);
      if (state === 'unavailable') {
        expect(made).toMatchObject({ kind: 'browser-blocked', fractions: [] });
        expect(made.error).toContain('22 GB');
        return;
      }
      expect(made).toMatchObject({ kind: '', maxInputChars: 18_432 });
      expect(made.fractions).toEqual(state === 'ready' ? [] : [0, 0.5, 1]);
      expect(await stateOf(provider)).toBe('ready');
    });
  }

  test('is unavailable in a browser that has none', async ({ app, inPage, page }) => {
    await page.addInitScript(() =>
      Object.defineProperty(window, 'LanguageModel', { value: undefined }),
    );
    await app.open();
    const provider: Provider = await inPage('app/src/ai/providers/chrome.ts');
    expect(await stateOf(provider)).toBe('unavailable');
    expect(await turnOn(page, provider)).toMatchObject({ kind: 'browser-blocked' });
  });

  test('answers in the shape that was asked for, or says what went wrong', async ({
    app,
    inPage,
    page,
  }) => {
    await stub(page, 'available');
    await app.open();
    const provider: Provider = await inPage('app/src/ai/providers/chrome.ts');
    expect(await answerTo(provider, 'What is this?')).toEqual({ title: 'Car policy' });
    const calls = await page.evaluate(() => (window as unknown as { calls: unknown[] }).calls);
    expect(calls).toContainEqual([
      'create',
      [
        { role: 'system', content: 'File documents.' },
        { role: 'user', content: 'Earlier' },
        { role: 'assistant', content: '{}' },
      ],
    ]);
    // One session to learn the size of the window, one for the question.
    expect(calls.filter((call) => String(call) === 'destroy')).toHaveLength(2);
    expect(await answerTo(provider, 'Prose')).toBe('bad-output');
    expect(await answerTo(provider, 'Other shape')).toBe('bad-output');
    expect(await answerTo(provider, 'Too long')).toBe('too-long');
    expect(await answerTo(provider, 'Refused')).toBe('refused');
    expect(await answerTo(provider, 'Something endless', 100)).toBe('stopped');
  });
});

test.describe('the model on WebGPU', () => {
  for (const [what, o, reason] of [
    ['WebGPU', { gpu: false, adapter: false, features: [] }, 'This browser has no WebGPU'],
    ['an adapter', { gpu: true, adapter: false, features: [] }, 'found no graphics processor'],
    ['16-bit arithmetic', { gpu: true, adapter: true, features: ['subgroups'] }, '16-bit'],
  ] as const) {
    test(`is refused with a reason without ${what}`, async ({ app, inPage, page }) => {
      await graphics(page, { ...o, features: [...o.features] });
      await app.open();
      const provider: Provider = await inPage('app/src/ai/providers/webgpu.ts');
      expect(await stateOf(provider)).toBe('unavailable');
      const made = await turnOn(page, provider);
      expect(made.kind).toBe('browser-blocked');
      expect(made.error).toContain(reason);
    });
  }

  test('is refused with a reason when there is no space for it', async ({ app, inPage, page }) => {
    await graphics(page, capable);
    await page.addInitScript(() => {
      navigator.storage.estimate = async () => ({ quota: 2e9, usage: 1e9 });
    });
    await app.open();
    const provider: Provider = await inPage('app/src/ai/providers/webgpu.ts');
    expect(await stateOf(provider)).toBe('unavailable');
    expect((await turnOn(page, provider)).error).toMatch(/needs 1,\d+\S* MB of free space/);
  });

  test('is downloaded once, answers, stops when told, and can be removed', async ({
    app,
    inPage,
    page,
    site,
  }) => {
    await graphics(page, capable);
    await withRoom(page);
    fakeEngine(site);
    await app.open();
    const provider: Provider = await inPage('app/src/ai/providers/webgpu.ts');
    expect(await stateOf(provider)).toBe('downloadable');
    const made = await turnOn(page, provider);
    expect(made).toMatchObject({ kind: '', maxInputChars: 8192, fractions: [0.4, 1, 1] });
    expect(await stateOf(provider)).toBe('ready');

    expect(await answerTo(provider, 'What is this?')).toEqual({ title: 'Car policy' });
    expect(await answerTo(provider, 'Prose')).toBe('bad-output');
    expect(await answerTo(provider, 'Too long')).toBe('too-long');
    expect(await answerTo(provider, 'Something endless', 100)).toBe('stopped');
    expect(await answerTo(provider, 'What is this?')).toEqual({ title: 'Car policy' });

    await provider.evaluate(([def]) => def?.remove?.());
    expect(await stateOf(provider)).toBe('downloadable');
    const kept = await page.evaluate(() => caches.keys());
    expect(kept.filter((name) => name.startsWith('webllm'))).toEqual([]);
  });

  test('starts its real engine under the policy, which keeps the host of the model closed', async ({
    allowErrors,
    app,
    inPage,
    page,
  }) => {
    allowErrors(/huggingface\.co.*Content Security Policy/);
    await graphics(page, capable);
    await withRoom(page);
    await app.open();
    const provider: Provider = await inPage('app/src/ai/providers/webgpu.ts');
    const made = await turnOn(page, provider);
    expect(made.kind).toBe('offline');
    expect(await stateOf(provider)).toBe('downloadable');
  });
});

test.describe('Settings', () => {
  test('downloads the model of Chrome when it is asked to, and tries it out', async ({
    app,
    me,
    page,
    seed,
  }) => {
    await stub(page, 'downloadable');
    await seed(me, { name: 'Rivers household' });
    const settings = new AiSettings(page, app);
    await app.open('/settings');
    await app.signIn();
    await settings.turnOn('Model built into Chrome');
    await expect(settings.section).toContainText('stays on this device');
    await settings.button('Download model').click();
    await expect(settings.section.getByText('Model built into Chrome works.')).toBeVisible();
    await app.axe();
  });

  test('downloads the model for WebGPU, tries it out and deletes it @mobile', async ({
    app,
    me,
    page,
    seed,
    site,
  }) => {
    await graphics(page, capable);
    await withRoom(page);
    fakeEngine(site);
    // It refuses a file that is not the one of the build, as this engine.
    site.replace('/app/sw.js', '');
    await seed(me, { name: 'Rivers household' });
    const settings = new AiSettings(page, app);
    await app.open('/settings');
    await app.signIn();
    await settings.turnOn('Model in this browser');
    await settings.button('Download model').click();
    await expect(settings.section.getByText('Model in this browser works.')).toBeVisible();
    await app.axe();

    await settings.andReload(() => settings.button('Delete the downloaded model').click());
    await settings.andReload(() => settings.button('Turn on Model in this browser').click());
    await expect(settings.button('Download model')).toBeVisible();
  });

  test('says why this device cannot run a model', async ({ app, me, page, seed }) => {
    await graphics(page, { gpu: true, adapter: false, features: [] });
    await seed(me, { name: 'Rivers household' });
    const settings = new AiSettings(page, app);
    await app.open('/settings');
    await app.signIn();
    await expect(settings.section).toContainText('found no graphics processor');
    await expect(settings.button('Set up OpenAI')).toBeVisible();
    await expect(settings.button('Set up Model in this browser')).toHaveCount(0);
  });
});
