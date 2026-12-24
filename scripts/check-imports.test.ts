import { expect, it } from 'vitest';
import { checkFile, importsOf } from './check-imports.ts';

it('finds every form of import', () => {
  expect(
    importsOf(`import a from './a.ts';
import './b.css';
import type { C } from "./c.ts";
export * from './d.ts';
const e = () => import('./e.ts');
import {
  f,
} from './f.ts';`),
  ).toEqual(['./a.ts', './b.css', './c.ts', './d.ts', './e.ts', './f.ts']);
});

it('keeps features apart', () => {
  const file = 'app/src/features/files/List.tsx';
  expect(checkFile(file, `import { x } from '../inbox/x.ts';`)).toEqual([
    `${file}: feature "files" imports feature "inbox"`,
  ]);
  expect(checkFile(file, `const x = import('/src/features/inbox/x.ts');`)).toHaveLength(1);
  expect(checkFile(file, `import { x } from '@deedbox/app/src/features/inbox/x.ts';`)).toHaveLength(
    1,
  );
  expect(
    checkFile(file, `import { x } from './x.ts'; import { y } from '../../vault/model.ts';`),
  ).toEqual([]);
});

it('keeps shared code free of features', () => {
  expect(
    checkFile('app/src/vault/model.ts', `import { x } from '../features/files/x.ts';`),
  ).toEqual(['app/src/vault/model.ts: shared code imports feature "files"']);
});

it('keeps test code out of what ships', () => {
  const source = `import { FakeGoogle } from '@deedbox/fake-google';`;
  expect(checkFile('app/src/boot.ts', source)).toHaveLength(1);
  expect(checkFile('app/src/boot.ts', `import { s } from '../test/seed.ts';`)).toHaveLength(1);
  expect(checkFile('app/src/boot.int.test.ts', source)).toEqual([]);
  expect(checkFile('app/test/seed.ts', source)).toEqual([]);
});
