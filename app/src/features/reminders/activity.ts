import { recordName } from '../../activity/names.ts';
import type { Feature } from '../../feature.ts';
import type { ActivityEvent } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import { titleOf } from './listing.ts';
import { t } from './strings.ts';

/** For a record of Passwords an event has no title, and what its reminders say stays away too. */
function names({ data, page: pageId, title }: ActivityEvent, v: OpenVault) {
  const page = v.model.pages.value.get(pageId ?? '');
  const id = data?.['id'];
  const reminder = typeof id === 'string' ? page?.doc.reminders[id]?.v : null;
  const name = recordName(v, pageId, title);
  return {
    automatic: typeof reminder?.auto === 'string',
    record: name ?? t('aRecord'),
    title: name && page && reminder ? `“${titleOf(reminder, page)}”` : null,
  };
}

export const activity: NonNullable<Feature['activity']> = {
  'reminder.create': (e, v) => {
    const { automatic, record, title } = names(e, v);
    if (title === null) return t('didCreateUnnamed', { record });
    return t(automatic ? 'didCreateAutomatic' : 'didCreate', { title, record });
  },
  'reminder.done': (e, v) => {
    const { record, title } = names(e, v);
    return title ? t('didDone', { title, record }) : t('didDoneUnnamed', { record });
  },
  'reminder.remove': (e, v) => t('didRemove', { record: names(e, v).record }),
};
