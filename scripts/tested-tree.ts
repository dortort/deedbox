import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { git } from './lib.ts';

type Api = (path: string) => unknown;

interface PullRequest {
  merged_at: string | null;
  head: { sha: string };
}

interface CheckRuns {
  check_runs: { name: string; conclusion: string | null }[];
}

/** Why the pull request's checks do not vouch for this commit, or null when they do. */
export function untestedReason(api: Api, commit: string, tree: string): string | null {
  const pulls = api(`commits/${commit}/pulls`) as PullRequest[];
  const merged = pulls.find((pull) => pull.merged_at);
  if (!merged) return 'the commit came from no pull request';
  const { sha } = merged.head;
  const head = api(`git/commits/${sha}`) as { tree: { sha: string } };
  if (head.tree.sha !== tree) return 'the pull request was tested on another tree';
  const runs = (api(`commits/${sha}/check-runs?per_page=100`) as CheckRuns).check_runs;
  const conclusion = (name: string) => runs.find((run) => run.name === name)?.conclusion;
  if (conclusion('check') !== 'success') return '"check" did not pass there';
  // Skipped after a passing "check" means that only root Markdown or licence files changed.
  if (!['success', 'skipped'].includes(conclusion('e2e') ?? '')) return '"e2e" did not pass there';
  return null;
}

if (import.meta.main) {
  const repository = process.env['GITHUB_REPOSITORY'];
  let reason: string | null;
  try {
    reason = untestedReason(
      (path) =>
        JSON.parse(
          execFileSync('gh', ['api', `repos/${repository}/${path}`], { encoding: 'utf8' }),
        ),
      git('rev-parse', 'HEAD'),
      git('rev-parse', 'HEAD^{tree}'),
    );
  } catch (error) {
    reason = `GitHub could not be asked: ${String(error)}`;
  }
  console.log(reason ? `tested-tree: not tested yet, ${reason}` : 'tested-tree: already tested');
  const output = process.env['GITHUB_OUTPUT'];
  if (output) appendFileSync(output, `tested=${reason === null}\n`);
}
