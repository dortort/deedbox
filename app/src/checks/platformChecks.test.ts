import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { allProbes } from './all.ts';

const DOCS = new URL('../../../docs/', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, DOCS), 'utf8');

const rows = read('platform-checks.md')
  .split('\n')
  .flatMap((line) => {
    const [, file, number, , step] =
      /^\| \[(\d{4})\]\((decisions\/[^)]+)\) \| ([^|]+) \| ([^|]+) \|/.exec(line) ?? [];
    return file && number && step ? [{ decision: file, file: number, step }] : [];
  });

it('names a step for every check that a decision leaves open', () => {
  const open = readdirSync(new URL('decisions', DOCS)).filter((file) =>
    /\b(?:Live|Device) check: /.test(read(`decisions/${file}`)),
  );
  expect(open.length).toBeGreaterThan(10);
  const files = rows.map(({ file }) => file);
  expect(open.filter((file) => !files.includes(`decisions/${file}`))).toEqual([]);
});

it('has a row for every probe, at its decision, and no probe that is missing', () => {
  const named = rows.flatMap(({ decision, step }) =>
    [...step.matchAll(/`([a-z-]+)`(?! \(later\))/g)].map(([, id]) => `${decision} ${id}`),
  );
  expect(new Set(named)).toEqual(new Set(allProbes.map(({ id, decision }) => `${decision} ${id}`)));
});
