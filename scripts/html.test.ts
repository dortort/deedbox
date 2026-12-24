import { expect, it } from 'vitest';
import { addIntegrity, insertAfterCharset } from './html.ts';
import { sri } from './lib.ts';

const bytes = (url: string) => new TextEncoder().encode(url);

it('covers scripts, stylesheets and preloads, and nothing else', () => {
  const html = `<link rel="icon" href="/icon.svg"><link rel="stylesheet" crossorigin href="/a.css"><link rel="modulepreload" href="/b.js" /><script type="module" src="/c.js"></script>`;
  expect(addIntegrity(html, bytes)).toBe(
    `<link rel="icon" href="/icon.svg"><link rel="stylesheet" crossorigin href="/a.css" integrity="${sri('/a.css')}"><link rel="modulepreload" href="/b.js" integrity="${sri('/b.js')}"><script type="module" src="/c.js" integrity="${sri('/c.js')}"></script>`,
  );
});

it('puts the policy before anything it must cover', () => {
  expect(insertAfterCharset('<head><meta charset="utf-8" /><script>', '<x>')).toBe(
    '<head><meta charset="utf-8" /><x><script>',
  );
  expect(() => insertAfterCharset('<head>', '<x>')).toThrow('charset');
});
