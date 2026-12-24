import { canonicalJson } from '../core/json.ts';
import type { ScoreDoc } from '../vault/formats.ts';
import type { OpenVault } from '../vault/open.ts';
import { dayOf, scoreOf, snapshotsOf } from './household.ts';

/**
 * Keeps the first new score of a day. Were it written over later that day, two people who can see
 * different documents would take turns at it for as long as both have Deedbox open.
 */
export async function keepSnapshot(v: OpenVault): Promise<void> {
  if (!v.editable.peek() || !v.model.items('score')[0]?.capabilities.canEdit) return;
  // What another device has kept today must not give way to the score of an old copy.
  await v.feed.poll();
  if (v.feed.status.peek() !== 'idle') return;
  const file = v.model.items('score')[0];
  // Before the history has arrived, a day that is taken looks free.
  if (!file?.capabilities.canEdit || v.model.system('score').peek() === null) return;
  const date = dayOf(v);
  const last = snapshotsOf(v).at(-1);
  if (last && last.date >= date) return;

  const { score, areas } = scoreOf(v);
  const next = {
    score,
    areas: Object.fromEntries(
      areas.flatMap(({ area, score: part }) => (part === null ? [] : [[area.id, part]])),
    ),
  };
  if (!last && score === 0) return;
  if (last && canonicalJson({ score: last.score, areas: last.areas }) === canonicalJson(next))
    return;
  await v.docs.edit<ScoreDoc>({ fileId: file.id }, (e, current) => {
    if (!current?.snapshots?.[date]) e.set(['snapshots', date], next);
  });
}
