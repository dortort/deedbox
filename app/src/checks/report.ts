import { canonicalJson } from '../core/json.ts';
import type { Probe } from './probe.ts';
import type { ChecksState, Row } from './runner.ts';
import { redact } from './redact.ts';
import { t } from './strings.ts';

export interface ReportOptions {
  version: string;
  browser: string;
  /** ISO 8601. */
  at: string;
  personal: readonly string[];
}

export function outcomeText(outcome: Row['outcome']): string {
  switch (outcome) {
    case 'confirmed':
      return t('confirmed');
    case 'refused':
      return t('refused');
    case 'waiting':
      return t('waiting');
    case 'failed':
      return t('error');
    case null:
      return t('notRun');
  }
}

export function answerText({ yes, hour }: Row['answers'][string]): string {
  if (!yes) return t('no');
  return hour ? t('yesAt', { hour }) : t('yes');
}

/** By decision, so that the list follows the checklist in the repository. */
export function inOrder(probes: readonly Probe[]): Probe[] {
  return probes.toSorted((a, b) =>
    a.decision === b.decision ? (a.id < b.id ? -1 : 1) : a.decision < b.decision ? -1 : 1,
  );
}

/** Plain text that a person can paste into an issue: it holds nothing about them or their files. */
export function report(probes: readonly Probe[], { rows }: ChecksState, o: ReportOptions): string {
  const lines = inOrder(probes).flatMap((probe) => {
    const row = rows[probe.id];
    if (!row || row.outcome === null) return [];
    const answers = (probe.questions ?? []).flatMap(({ id, text }) => {
      const answer = row.answers[id];
      return answer ? [`  ${text()} ${answerText(answer)}`] : [];
    });
    return [
      '',
      `${probe.decision} ${probe.id}: ${outcomeText(row.outcome)} (${row.at})`,
      `  ${row.detail}`,
      ...answers,
      ...(row.data === null ? [] : [`  ${canonicalJson(row.data)}`]),
    ];
  });
  const head = [t('reportTitle', { version: o.version }), o.at];
  return [...head, ...redact(lines, o.personal), '', o.browser].join('\n');
}
