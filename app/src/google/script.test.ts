import { afterEach, expect, it, vi } from 'vitest';
import { loadScript } from './script.ts';

afterEach(() => vi.unstubAllGlobals());

const createElement = () => Object.assign(new EventTarget(), { src: '', remove: vi.fn() });

it('loads an address once, and again only after a failure', async () => {
  const scripts: (EventTarget & { src: string; remove: () => void })[] = [];
  vi.stubGlobal('document', {
    createElement,
    head: { append: (script: (typeof scripts)[number]) => void scripts.push(script) },
  });
  const failed = loadScript('https://example.com/a.js');
  expect(scripts[0]?.src).toBe('https://example.com/a.js');
  scripts[0]?.dispatchEvent(new Event('error'));
  await expect(failed).rejects.toMatchObject({ kind: 'offline' });
  expect(scripts[0]?.remove).toHaveBeenCalledOnce();

  const again = loadScript('https://example.com/a.js');
  scripts[1]?.dispatchEvent(new Event('load'));
  await again;
  await loadScript('https://example.com/a.js');
  expect(scripts).toHaveLength(2);
});
