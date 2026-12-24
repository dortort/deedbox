import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { git, root } from './lib.ts';

const NOTE = `The site archive is an attested copy of the live website. It works only at its own address, because the publisher's Google IDs are compiled in. To host your own copy, build this tag from source with your own values.`;

/** The changelog section of one version, for the release page. */
export function releaseNotes(changelog: string, version: string): string {
  const sections = changelog.split(/^(?=## )/m);
  const section = sections.find((text) => text.startsWith(`## ${version} `));
  if (!section) throw new Error(`CHANGELOG.md has no section for ${version}`);
  return `${section.slice(section.indexOf('\n')).trim()}\n\n${NOTE}\n`;
}

function gitCliff(...args: string[]): string {
  return execFileSync(join(root, 'node_modules/.bin/git-cliff'), args, {
    cwd: root,
    encoding: 'utf8',
  }).trim();
}

if (import.meta.main) {
  if (git('status', '--porcelain')) throw new Error('commit or remove your changes first');
  git('fetch', '--tags', 'origin', 'main');
  if (git('rev-parse', 'HEAD') !== git('rev-parse', 'FETCH_HEAD')) {
    throw new Error('check out the latest main first');
  }
  const version = gitCliff('--bumped-version');
  const branch = `release/${version}`;
  git('switch', '--create', branch);
  gitCliff('--tag', version, '--output', 'CHANGELOG.md');
  git('add', 'CHANGELOG.md');
  git('commit', '--message', `chore(release): ${version}`);
  console.log(`Next:
  git push -u origin ${branch}, open the pull request and merge it
  git switch main && git pull && git tag -s ${version} -m ${version} && git push origin ${version}`);
}
