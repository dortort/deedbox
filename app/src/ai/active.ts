import { computed, effect, signal, untracked } from '@preact/signals';
import type { ReadonlySignal } from '@preact/signals';
import type { App } from '../app.ts';
import { online } from '../core/online.ts';
import { registryLabel } from '../i18n/messages.ts';
import type { Register } from '../vault/formats.ts';
import { activeProvider } from './types.ts';
import type { ProviderDef } from './types.ts';

const modules = import.meta.glob<ProviderDef[]>(['./providers/*.ts', '!./providers/*.*.ts'], {
  eager: true,
  import: 'default',
});
export const isOnDevice = ({ id }: Pick<ProviderDef, 'id'>) => id === 'chrome' || id === 'webgpu';

/** The services first, then the models on the device, which many devices cannot run. */
export const providers: readonly ProviderDef[] = Object.values(modules)
  .flat()
  .toSorted((a, b) => Number(isOnDevice(a)) - Number(isOnDevice(b)));

export const nameOf = ({ id }: Pick<ProviderDef, 'id'>) =>
  registryLabel(providers.find((def) => def.id === id)?.label ?? id);

/** What `ai.json` holds: the choice of a person for all their devices. */
interface AiDoc {
  provider?: Register<string>;
  model?: Register<string>;
  key?: Register<string>;
}

export interface Choice {
  def: ProviderDef;
  model: string;
  key: string;
}

const FILE = 'ai.json';
const HERE = 'deedbox.ai';

const opened = signal<string | null>(null);
/** The provider that is on on this device, whose hosts are open in this tab. */
export const providerHere: ReadonlySignal<string | null> = opened;

// Never on this device, because the document holds the key.
const docOf = (app: App) => app.private.doc<AiDoc>(FILE, { cache: false });

/** Null while nothing is chosen, and until `loadChoice` has an answer. It reads signals. */
export function choiceOf(app: App): Choice | null {
  const doc = docOf(app).value.value;
  const def = providers.find(({ id }) => id === doc?.provider?.v);
  return def ? { def, model: doc?.model?.v || def.defaultModel, key: doc?.key?.v ?? '' } : null;
}

export async function loadChoice(app: App): Promise<void> {
  await docOf(app).load();
}

/** The policy of a page can only be narrowed, so another provider needs a new page. */
function restart(path: string): void {
  history.replaceState(null, '', `#${path}`);
  location.reload();
}

/** Where the settings try out a provider that was just turned on. */
export const CHECK_PATH = '/settings?ai=check';

export function turnOnHere(id: string): void {
  localStorage.setItem(HERE, id);
  restart(CHECK_PATH);
}

/** True when the provider can be used at once. Otherwise the page is loading again. */
export async function turnOn(app: App, { def, model, key }: Choice): Promise<boolean> {
  await docOf(app).edit((e) => {
    e.set(['provider'], def.id);
    e.set(['model'], model);
    e.set(['key'], key);
  });
  if (opened.peek() === def.id) return true;
  turnOnHere(def.id);
  return false;
}

export function turnOffHere(): void {
  localStorage.removeItem(HERE);
  restart('/settings');
}

/** Turns it off on every device and deletes the key. */
export async function forgetChoice(app: App): Promise<void> {
  // Clearing the values would leave the key in an earlier version of the file.
  await app.private.remove(FILE);
  if (opened.peek() !== null) turnOffHere();
}

/** From a click, because the browser may have to download a model first. */
export async function startOnDevice(
  { def, model, key }: Choice,
  onProgress: (fraction: number) => void,
): Promise<void> {
  const provider = await def.create({ key, model, onProgress });
  if (opened.peek() === def.id) activeProvider.value = provider;
}

/** Keeps `activeProvider` at what this person chose, as long as this device has it turned on. */
export function followChoice(app: App): () => void {
  opened.value = localStorage.getItem(HERE);
  const status = computed(() => app.auth.state.value.status);
  // As text, so that reading the same document again does not start the provider again.
  const wanted = computed(() => {
    const choice = opened.value === null ? null : choiceOf(app);
    if (!choice || choice.def.id !== opened.value) return null;
    return JSON.stringify([choice.def.id, choice.model, choice.key]);
  });

  const stops = [
    effect(() => {
      if (status.value === 'signed-out') {
        // The next person to sign in here has not turned anything on.
        localStorage.removeItem(HERE);
        opened.value = null;
      } else if (status.value === 'active' && online.value && opened.value !== null) {
        untracked(() => void loadChoice(app).catch(console.warn));
      }
    }),
    effect(() => {
      activeProvider.value = null;
      if (wanted.value === null) return undefined;
      const { def, model, key } = untracked(() => choiceOf(app)) ?? {};
      let isWanted = true;
      const start = async () => {
        if (!def || model === undefined || key === undefined) return;
        if ((await def.state()) !== 'ready') return;
        const provider = await def.create({ key, model });
        if (isWanted) activeProvider.value = provider;
      };
      untracked(() => void start().catch(console.warn));
      return () => {
        isWanted = false;
      };
    }),
  ];
  // Another tab turned it off, or turned on one whose hosts are closed here.
  const follow = (event: StorageEvent) => {
    if (event.key === HERE && event.newValue !== opened.peek()) opened.value = null;
  };
  addEventListener('storage', follow);
  return () => {
    for (const stop of stops) stop();
    removeEventListener('storage', follow);
    activeProvider.value = null;
  };
}
