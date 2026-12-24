import { setTimeout } from 'node:timers/promises';
import vm from 'node:vm';
import type { FakeGoogle } from '../index.ts';

type Listener = (event: { origin: string; data: unknown }) => void;

interface Element {
  src?: string;
  children: Element[];
  hidden: boolean;
  style: Record<string, string>;
  setAttribute(): void;
  remove(): void;
  append(...children: Element[]): void;
}

const element = (): Element => ({
  children: [],
  hidden: false,
  style: {},
  setAttribute() {},
  remove() {},
  append(...children) {
    this.children.push(...children);
  },
});

/** Just enough of a page to run the loader stubs without a browser. */
export function page(
  google: FakeGoogle,
  /** `lag` is how long, in ms, a message takes from one window to another. */
  o: { blocked?: string[]; popups?: boolean; lag?: number } = {},
) {
  const listeners = new Set<Listener>();
  const popups: { url: string; closed: boolean; close(): void }[] = [];
  const cookies = new Map<string, string>();
  const elements: Element[] = [];
  const context = vm.createContext({
    location: { origin: 'https://app.example' },
    crypto,
    URLSearchParams,
    setTimeout: globalThis.setTimeout,
    setInterval,
    clearInterval,
    addEventListener: (_: string, listener: Listener) => listeners.add(listener),
    removeEventListener: (_: string, listener: Listener) => listeners.delete(listener),
    document: {
      body: element(),
      createElement: () => {
        const made = element();
        elements.push(made);
        return made;
      },
    },
    fetch: (input: string, init: RequestInit) =>
      o.blocked?.includes(new URL(input).host)
        ? Promise.reject(new TypeError('Failed to fetch'))
        : google.handle(new Request(input, init)),
    open(url: string) {
      if (o.popups === false) return null;
      const popup = { url, closed: false, close: () => void (popup.closed = true) };
      popups.push(popup);
      return popup;
    },
  });
  vm.runInContext('globalThis.window = globalThis', context);

  /** Loads a page the way a frame or popup does, with the cookies of this browser. */
  async function visit(url: string | URL): Promise<{ response: Response; html: string }> {
    const target = new URL(url);
    const cookie = [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    const response = await google.handle(new Request(target, { headers: { cookie } }));
    for (const line of response.headers.getSetCookie()) {
      const [name = '', value = ''] = line.split(';')[0]!.split('=');
      cookies.set(name, value);
    }
    if (response.status === 302) return visit(response.headers.get('location')!);
    const html = (await response.clone().text()).replace(/&#(\d+);/g, (_, c: string) =>
      String.fromCharCode(Number(c)),
    );
    const [, code = '', message] = /<script>(.*)\)\((.*)\)<\/script>/.exec(html) ?? [];
    if (message) {
      const [data] = JSON.parse(`[${message}]`) as [unknown];
      if (/\bclose\(\)/.test(code)) popups.at(-1)?.close();
      if (o.lag !== undefined) await setTimeout(o.lag);
      for (const listener of listeners) listener({ origin: target.origin, data });
    }
    return { response, html };
  }

  return {
    popups,
    visit,
    frame: () => elements.find((e) => e.src !== undefined)!.src!,
    async load(url: string) {
      vm.runInContext(await (await google.handle(new Request(url))).text(), context);
      // The stub is untyped JavaScript, as the real library is.
      // oxlint-disable-next-line typescript/no-explicit-any
      return context as any;
    },
    /** Submits the form of a page with these fields changed. */
    submit(url: string, change: Record<string, string | string[]>) {
      const next = new URL(url);
      for (const [name, value] of Object.entries(change)) {
        next.searchParams.delete(name);
        for (const v of [value].flat()) next.searchParams.append(name, v);
      }
      return visit(next);
    },
  };
}
