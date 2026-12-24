import { fileName, recordName } from '../../activity/names.ts';
import type { Feature } from '../../feature.ts';
import { t } from './strings.ts';

/** For documents of the category Passwords an event has no title, and the names stay away too. */
export const activity: NonNullable<Feature['activity']> = {
  'inbox.accept': (e, v) => {
    const record = e.title === undefined ? null : recordName(v, e.page, e.title);
    if (record === null) return t('eventAcceptedSecret');
    return t('eventAccepted', { file: fileName(v, e) ?? t('aDocument'), record });
  },
};
