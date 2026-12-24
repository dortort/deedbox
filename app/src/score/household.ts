import { readiness } from '@deedbox/registry/readiness.ts';
import { live } from '../sync/registers.ts';
import type { ScoreDoc } from '../vault/formats.ts';
import type { OpenVault } from '../vault/open.ts';
import { bringBack, dismiss, isDismissed } from '../vault/ops/dismiss.ts';
import { noAccess, timestamp } from '../vault/ops/record.ts';
import { compute } from './compute.ts';
import type { Answer, Answers, Score } from './compute.ts';

type Snapshots = ScoreDoc['snapshots'];

const isAnswer = (value: string | null): value is Answer => value === 'yes' || value === 'no';

/** What the household has said about itself. These all read signals, so a screen follows them. */
export function answersOf(v: OpenVault): Answers {
  return Object.fromEntries(
    Object.entries(live(v.model.vault.value?.onboarding ?? {})).flatMap(([id, { v: value }]) =>
      isAnswer(value) ? [[id, value]] : [],
    ),
  );
}

export function scoreOf(v: OpenVault): Score {
  return compute(readiness, v.model, answersOf(v));
}

export async function answer(v: OpenVault, questionId: string, value: Answer): Promise<void> {
  const doc = v.model.items('vaultdoc')[0];
  if (!doc?.capabilities.canEdit) throw noAccess('answers of the household are read-only');
  await v.docs.edit({ fileId: doc.id }, (e) => e.set(['onboarding', questionId], value));
}

const suggestionId = (itemId: string) => `readiness:${itemId}`;

/** Hiding a suggestion does not change the score. */
export const isHidden = (v: OpenVault, itemId: string) => isDismissed(v, suggestionId(itemId));
export const hide = (v: OpenVault, itemId: string) => dismiss(v, suggestionId(itemId));
export const showAgain = (v: OpenVault, itemId: string) => bringBack(v, suggestionId(itemId));

export interface Snapshot {
  /** YYYY-MM-DD */
  date: string;
  score: number;
  areas: Record<string, number>;
}

/** The oldest first. */
export function snapshotsOf(v: OpenVault): Snapshot[] {
  const snapshots: Snapshots = v.model.system<ScoreDoc>('score').value?.snapshots ?? {};
  return Object.entries(live(snapshots))
    .flatMap(([date, { v: value }]) => (value ? [{ date, ...value }] : []))
    .toSorted((a, b) => (a.date < b.date ? -1 : 1));
}

/** In UTC, so that members in different time zones share one day. */
export const dayOf = (v: OpenVault) => timestamp(v).slice(0, 10);

/** The score of each day on which it changed, and the one of now. */
export function historyOf(v: OpenVault, now: Score): Pick<Snapshot, 'date' | 'score'>[] {
  const today = dayOf(v);
  const past = snapshotsOf(v).filter(({ date }) => date < today);
  return [...past.map(({ date, score }) => ({ date, score })), { date: today, score: now.score }];
}
