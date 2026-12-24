import { isOnDevice, nameOf } from '../../ai/active.ts';
import { aiHosts } from '../../ai/hosts.ts';
import { AiError } from '../../ai/types.ts';
import type { AiProvider, ProviderDef } from '../../ai/types.ts';
import { registryLabel } from '../../i18n/messages.ts';
import { t } from './strings.ts';

/** Where people make a key that they can limit. */
export const KEY_PAGES: Partial<Record<ProviderDef['id'], string>> = {
  anthropic: 'https://platform.claude.com/settings/keys',
  openai: 'https://platform.openai.com/api-keys',
  openrouter: 'https://openrouter.ai/settings/keys',
};

/** The address that the text of documents goes to. */
export function hostOf({ id, label }: ProviderDef): string {
  const [host] = aiHosts[id] ?? [];
  return registryLabel(host ? new URL(host).host : label);
}

/** What somebody has to know before they turn it on. */
export function disclosures(def: ProviderDef): string[] {
  if (isOnDevice(def)) {
    return [t('aboutLocal'), def.id === 'chrome' ? t('aboutChrome') : t('aboutWebgpu')];
  }
  return [
    t('aboutText', { host: hostOf(def) }),
    t('aboutWriting'),
    t('aboutAsking'),
    ...(def.id === 'openrouter' ? [t('aboutRouter')] : []),
    ...(def.needsKey ? [t('aboutBill', { service: nameOf(def) })] : []),
    t('aboutKey'),
  ];
}

export function explain({ kind, message }: AiError, def: ProviderDef): string {
  // Only the model knows what this device lacks for it.
  if (kind === 'browser-blocked' && isOnDevice(def)) return message;
  return t(kind === 'key' ? 'notAccepted' : kind, { service: nameOf(def) });
}

export const explainDownload = (error: unknown, def: ProviderDef): string =>
  error instanceof AiError && error.kind === 'browser-blocked'
    ? explain(error, def)
    : t('downloadFailed');

/** Why this browser cannot run a model. It says so when it is asked for one. */
export async function whyUnavailable(def: ProviderDef): Promise<string> {
  try {
    await def.create({ key: '', model: def.defaultModel });
  } catch (error) {
    if (error instanceof AiError && error.kind === 'browser-blocked') return explain(error, def);
    console.warn(error);
  }
  return t('unavailable');
}

/** Asks for next to nothing, in the way that documents are asked about. Null when that works. */
export async function tryOut(ai: AiProvider, signal: AbortSignal): Promise<AiError | null> {
  try {
    await ai.generateStructured({
      system: 'This only tests the connection.',
      messages: [{ role: 'user', content: 'Answer with ok set to true.' }],
      schema: {
        type: 'object',
        properties: { ok: { type: 'boolean' } },
        required: ['ok'],
        additionalProperties: false,
      },
      signal,
    });
    return null;
  } catch (error) {
    if (error instanceof AiError) return error;
    throw error;
  }
}
