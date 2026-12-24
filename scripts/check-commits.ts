import { git, report } from './lib.ts';

export interface Commit {
  sha: string;
  name: string;
  email: string;
  message: string;
}

const HEADER =
  /^(build|chore|ci|docs|feat|fix|perf|refactor|revert|style|test)(\([a-z0-9][a-z0-9-]*\))?!?: \S/;

const OWNER = /^(francis@dortort\.com|(\d+\+)?dortort@users\.noreply\.github\.com)$/i;
const BOT = /(\[bot\]@users\.noreply\.github\.com|^noreply@anthropic\.com)$/i;

export function checkCommit({ sha, name, email, message }: Commit): string[] {
  const [header = '', second] = message.split('\n');
  const subject = header.slice(header.indexOf(': ') + 2);
  const problems: string[] = [];
  if (!HEADER.test(header)) problems.push('the subject must read "type(scope): subject"');
  else if (/^\p{Lu}\p{Ll}/u.test(subject)) problems.push('the subject must start in lower case');
  if (header.endsWith('.')) problems.push('the subject must not end with a period');
  if (second) problems.push('the line after the subject must be blank');
  if (!OWNER.test(email) && !BOT.test(email) && !signedOffBy(message, email)) {
    problems.push(`needs "Signed-off-by: ${name} <${email}>" (git commit --signoff)`);
  }
  return problems.map((problem) => `${sha.slice(0, 7)} "${header}": ${problem}`);
}

function signedOffBy(message: string, email: string): boolean {
  return message
    .split('\n')
    .some(
      (line) =>
        /^Signed-off-by: .+ <.+>$/.test(line) &&
        line.toLowerCase().endsWith(`<${email.toLowerCase()}>`),
    );
}

export function readCommits(range: string): Commit[] {
  return git('log', '--no-merges', '--format=%H%x00%an%x00%ae%x00%B%x1e', range, '--')
    .split('\x1e')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [sha = '', name = '', email = '', message = ''] = entry.split('\0');
      return { sha, name, email, message };
    });
}

if (import.meta.main) {
  const range = process.argv[2] ?? 'origin/main..HEAD';
  const commits = readCommits(range);
  report('check-commits', commits.flatMap(checkCommit), `${commits.length} commits in ${range}`);
}
