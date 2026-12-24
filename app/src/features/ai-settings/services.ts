import { isOnDevice } from '../../ai/active.ts';
import { aiHosts } from '../../ai/hosts.ts';
import { AiError } from '../../ai/types.ts';
import type { AiErrorKind, AiProvider, ProviderDef } from '../../ai/types.ts';
import { registryLabel } from '../../i18n/messages.ts';
import { t } from './strings.ts';

/** Where people make a key that they can limit. */
export const KEY_PAGES: Partial<Record<ProviderDef['id'], string>> = {
  anthropic: 'https://platform.claude.com/settings/keys',
  openai: 'https://platform.openai.com/api-keys',
  openrouter: 'https://openrouter.ai/settings/keys',
};

export const nameOf = ({ label }: ProviderDef) => registryLabel(label);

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
    ...(def.id === 'openrouter' ? [t('aboutRouter')] : []),
    ...(def.needsKey ? [t('aboutBill', { service: nameOf(def) })] : []),
    t('aboutKey'),
  ];
}

export function explain(kind: AiErrorKind, def: ProviderDef): string {
  return t(kind === 'key' ? 'notAccepted' : kind, { service: nameOf(def) });
}

/** Asks for next to nothing, in the way that documents are asked about. Null when that works. */
export async function tryOut(ai: AiProvider, signal: AbortSignal): Promise<AiErrorKind | null> {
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
    if (error instanceof AiError) return error.kind;
    throw error;
  }
}
