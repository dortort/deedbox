import { expect, it } from 'vitest';
import type { Entry } from './manifests.ts';
import { placesOf } from './places.ts';

const entries: [string, Entry][] = [
  ['will-folder', { kind: 'page', pageId: 'will' }],
  ['will-json', { kind: 'record', pageId: 'will' }],
  ['scan', { kind: 'file', pageId: 'will' }],
  ['legal', { kind: 'category', pageId: null }],
  ['photo', { kind: 'file', pageId: 'pat' }],
];
const short = (ids: string[], from = entries) =>
  placesOf(from, ids).map(({ url, kind }) => [url.replace('https://drive.google.com/', ''), kind]);

it('leads to the folder of a record once, for all that is in it', () => {
  expect(short(['will-json', 'scan', 'will-folder'])).toEqual([
    ['drive/folders/will-folder', 'folder'],
  ]);
});

it('leads to a folder as it is, and to a file that is shared without its record', () => {
  expect(short(['legal', 'photo'])).toEqual([
    ['drive/folders/legal', 'folder'],
    ['file/d/photo/view', 'file'],
  ]);
});

it('leads a full member to the household', () => {
  const all: [string, Entry][] = [['home', { kind: 'vault', pageId: null }], ...entries];
  expect(short(['scan', 'photo', 'home'], all)).toEqual([['drive/folders/home', 'household']]);
});

it('leaves out what is not listed', () => {
  expect(short(['unknown'])).toEqual([]);
});
