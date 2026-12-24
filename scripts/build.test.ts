import { expect, it } from 'vitest';
import { shellFiles } from './build.ts';
import { releaseNotes } from './release.ts';

it('counts as the shell what the app needs to start, and no lazy screen', () => {
  const files = shellFiles({
    'index.html': {
      file: 'assets/index.js',
      css: ['assets/style.css'],
      isEntry: true,
      dynamicImports: ['src/boot.ts'],
    },
    'src/boot.ts': {
      file: 'assets/boot.js',
      imports: ['_shared.js'],
      dynamicImports: ['src/features/ask/Ask.tsx'],
    },
    '_shared.js': { file: 'assets/shared.js', imports: ['src/boot.ts'] },
    'src/features/ask/Ask.tsx': { file: 'assets/Ask.js' },
  });
  expect(files.toSorted()).toEqual([
    'assets/boot.js',
    'assets/index.js',
    'assets/shared.js',
    'assets/style.css',
  ]);
});

it('takes the notes of one version from the changelog', () => {
  const changelog =
    '# Changelog\n\n## v0.10.0 - 2027-01-02\n\n### Added\n\n- Ten\n\n## v0.1.0 - 2026-12-24\n\n- One\n';
  const notes = releaseNotes(changelog, 'v0.1.0');
  expect(notes).toMatch(/^- One\n\n/);
  expect(notes).not.toContain('Ten');
  expect(notes).toContain('build this tag from source');
  expect(releaseNotes(changelog, 'v0.10.0')).toMatch(/^### Added\n\n- Ten\n\nThe site/);
  expect(() => releaseNotes(changelog, 'v0.2.0')).toThrow('v0.2.0');
});
