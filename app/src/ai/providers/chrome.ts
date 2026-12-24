import { AiError, checkShape } from '../types.ts';
import type { AiErrorKind, AiProvider, ProviderDef } from '../types.ts';
import type { PromptApi, PromptSession } from './chrome/api.ts';
import { t } from './chrome/strings.ts';

/** Chrome wants the same description in every call, or its answer about one says nothing about the next. */
const FORMATS = {
  expectedInputs: [{ type: 'text' as const, languages: ['en'] }],
  expectedOutputs: [{ type: 'text' as const, languages: ['en'] }],
};

const promptApi = () => (globalThis as { LanguageModel?: PromptApi }).LanguageModel;

const KINDS: Record<string, AiErrorKind> = {
  NetworkError: 'offline',
  NotReadableError: 'refused',
  QuotaExceededError: 'too-long',
  SyntaxError: 'bad-output',
};

function asAiError(error: unknown): unknown {
  if (!(error instanceof Error) || error instanceof AiError || error.name === 'AbortError') {
    return error;
  }
  const kind = KINDS[error.name];
  return kind ? new AiError(kind, error.message) : new AiError('browser-blocked', t('unavailable'));
}

async function open(o: Parameters<PromptApi['create']>[0]): Promise<PromptSession> {
  const api = promptApi();
  if (!api) throw new AiError('browser-blocked', t('unavailable'));
  return api.create(o);
}

const generateStructured: AiProvider['generateStructured'] = async (r) => {
  let session: PromptSession | undefined;
  try {
    const last = r.messages.at(-1);
    session = await open({
      ...FORMATS,
      initialPrompts: [{ role: 'system', content: r.system }, ...r.messages.slice(0, -1)],
      signal: r.signal,
    });
    const o = { responseConstraint: r.schema, signal: r.signal };
    const answer: unknown = JSON.parse(await session.prompt(last?.content ?? '', o));
    if (!checkShape(r.schema, answer)) throw new AiError('bad-output');
    return answer;
  } catch (error) {
    r.signal.throwIfAborted();
    throw asAiError(error);
  } finally {
    session?.destroy();
  }
};

const chrome: ProviderDef = {
  id: 'chrome',
  get label() {
    return t('label');
  },
  defaultModel: 'Gemini Nano',
  needsKey: false,
  async state() {
    const found = await promptApi()?.availability(FORMATS);
    return found === 'available' ? 'ready' : (found ?? 'unavailable');
  },
  async create(o) {
    try {
      // The first thing it does, because Chrome starts a download only within a click.
      const session = await open({
        ...FORMATS,
        monitor: (target) =>
          target.addEventListener('downloadprogress', (event) =>
            o.onProgress?.((event as ProgressEvent).loaded),
          ),
      });
      // At about four characters a token, this leaves half of the window to instructions and answer.
      const maxInputChars = session.contextWindow * 2;
      session.destroy();
      return { id: 'chrome', maxInputChars, generateStructured };
    } catch (error) {
      throw asAiError(error);
    }
  },
};

export default [chrome];
