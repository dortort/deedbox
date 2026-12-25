import {
  agree,
  designeeOf,
  nameDesignee,
  removeDesignee,
  reviewDay,
} from '../../legacy/designee.ts';
import type { Named } from '../../legacy/designee.ts';
import { derivedId } from '../../inbox/plan.ts';
import type { OpenVault } from '../../vault/open.ts';
import { editPage } from '../../vault/ops/pages.ts';
import { timestamp } from '../../vault/ops/record.ts';
import { t } from './strings.ts';

/** Always the same one, so that two devices do not make two. */
const reminderId = (v: OpenVault): Promise<string> => derivedId(`${v.id}/legacy-review`);

async function dropReminder(v: OpenVault, pageId: string | null): Promise<void> {
  const page = v.model.pages.peek().get(pageId ?? '');
  const id = await reminderId(v);
  if (!page?.can.canEdit || !page.doc.reminders[id]?.v) return;
  await editPage(v, page.id, (e) => e.reminder(id, null));
}

/** An ordinary reminder, so that it is in the lists and the calendar like any other. */
async function remind(v: OpenVault, pageId: string | null, confirmedAt: string): Promise<void> {
  const page = v.model.pages.peek().get(pageId ?? '');
  if (!page?.can.canEdit) return;
  const id = await reminderId(v);
  const fresh = { title: t('reminder'), notify: ['P0D' as const], notes: '', auto: null };
  await editPage(v, page.id, (e) =>
    e.reminder(id, {
      ...fresh,
      ...page.doc.reminders[id]?.v,
      due: reviewDay(confirmedAt),
      repeat: 'YEARLY',
    }),
  );
}

export async function name(v: OpenVault, named: Named): Promise<void> {
  const before = designeeOf(v)?.member.pageId ?? null;
  await nameDesignee(v, named);
  const after = designeeOf(v);
  if (before !== named.pageId || !after?.agreement.confirmedAt) await dropReminder(v, before);
  if (before !== named.pageId && after?.agreement.confirmedAt) {
    await remind(v, named.pageId, after.agreement.confirmedAt);
  }
  v.log({ type: 'member.legacy', data: { step: 'name' } });
}

export async function remove(v: OpenVault): Promise<void> {
  await dropReminder(v, designeeOf(v)?.member.pageId ?? null);
  await removeDesignee(v);
  v.log({ type: 'member.legacy', data: { step: 'remove' } });
}

/** What the person says they have set up, now or once more. Starts the next year. */
export async function confirmSetup(v: OpenVault, waitMonths: number | null): Promise<void> {
  const confirmedAt = timestamp(v);
  await remind(v, designeeOf(v)?.member.pageId ?? null, confirmedAt);
  await agree(v, (now) => {
    // The kit that was printed names the old wait.
    const isOther = now.waitMonths !== null && now.waitMonths !== waitMonths;
    return { waitMonths, confirmedAt, ...(isOther && { kitPrintedAt: null }) };
  });
  v.log({ type: 'member.legacy', data: { step: 'confirm' } });
}
