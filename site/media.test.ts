import { existsSync, globSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { mediaFiles, webpSize } from './build.ts';

const content = join(import.meta.dirname, 'content');
const MB = 1024 * 1024;

const pages = globSync('**/*.md', { cwd: content }).map((file) => ({
  file,
  markdown: readFileSync(join(content, file), 'utf8'),
}));
const images = pages.flatMap(({ file, markdown }) =>
  [...markdown.matchAll(/!\[([^\]]*)\]\(([^)\s]*)/g)].map(([, alt = '', src = '']) => ({
    file,
    alt,
    src,
  })),
);
const videos = pages.flatMap(({ file, markdown }) =>
  [...markdown.matchAll(/^```video (\S*)\n([^`]*)```/gm)].map(([, src = '', caption = '']) => ({
    file,
    src,
    caption,
  })),
);
const exists = (src: string) => existsSync(join(content, src));
const sizeOf = (src: string) => (exists(src) ? webpSize(readFileSync(join(content, src))) : null);

it('has alt text for every picture, which is a screenshot in both themes', () => {
  for (const { file, alt, src } of images) {
    expect.soft(alt.trim(), `${src} in ${file}`).not.toBe('');
    expect.soft(src, file).toMatch(/^\/media\/[a-z0-9-]+\/[a-z0-9-]+-light\.webp$/);
    const dark = src.replace(/-light\.webp$/, '-dark.webp');
    expect.soft(exists(src), `${src} in ${file}`).toBe(true);
    expect.soft(exists(dark), `${dark} in ${file}`).toBe(true);
    expect.soft(sizeOf(dark), src).toEqual(sizeOf(src));
  }
});

it('has the poster and the captions of every video, and a caption below it', () => {
  for (const { file, src, caption } of videos) {
    expect.soft(src, file).toMatch(/^\/media\/[a-z0-9-]+\/[a-z0-9-]+\.mp4$/);
    expect.soft(caption.trim(), `${src} in ${file}`).not.toBe('');
    for (const part of [src, src.replace(/mp4$/, 'webp'), src.replace(/mp4$/, 'vtt')]) {
      expect.soft(exists(part), `${part} in ${file}`).toBe(true);
    }
    const captions = src.replace(/mp4$/, 'vtt');
    const text = exists(captions) ? readFileSync(join(content, captions), 'utf8') : '';
    expect.soft(text, captions).toMatch(/^WEBVTT\n/);
  }
});

it('uses every file in the media folder, and keeps each one small', () => {
  const used = new Set([
    ...images.flatMap(({ src }) => [src, src.replace(/-light\.webp$/, '-dark.webp')]),
    ...videos.flatMap(({ src }) => ['mp4', 'webp', 'vtt'].map((to) => src.replace(/mp4$/, to))),
  ]);
  for (const file of mediaFiles(join(content, '..'))) {
    expect.soft(used.has(`/${file}`), `${file} is on no page`).toBe(true);
    const limit = file.endsWith('.mp4') ? 5 * MB : 0.5 * MB;
    expect.soft(statSync(join(content, file)).size, file).toBeLessThan(limit);
  }
});

it('puts no picture or video between two items of one list, which would end the list', () => {
  const item = /^(\d+\.|-)\s/;
  const kind = (line = '') => (/^\d/.test(line) ? 'ordered' : 'bullet');
  for (const { file, markdown } of pages) {
    const lines = markdown.split('\n');
    lines.forEach((line, at) => {
      if (!/^(!\[|```video )/.test(line)) return;
      const end = line.startsWith('```') ? lines.indexOf('```', at + 1) : at;
      const before = lines.slice(0, at).findLast((one) => one.trim() !== '');
      const after = lines.slice(end + 1).find((one) => one.trim() !== '');
      const inList = before !== undefined && (item.test(before) || /^\s+\S/.test(before));
      const listed = after !== undefined && item.test(after);
      const last = lines.slice(0, at).findLast((one) => item.test(one));
      expect
        .soft(inList && listed && kind(last) === kind(after), `${file}:${at + 1} splits a list`)
        .toBe(false);
    });
  }
});
