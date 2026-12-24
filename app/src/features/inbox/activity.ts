import type { Feature } from '../../feature.ts';
import { t } from './strings.ts';

/** For documents of the category Passwords an event has no title, and the names stay away too. */
export const activity: NonNullable<Feature['activity']> = {
  'inbox.accept': (e, v) => {
    if (e.title === undefined) return t('eventAcceptedSecret');
    const file = v.model.files.value.get(e.file ?? '')?.item.name ?? t('aDocument');
    return t('eventAccepted', { file, record: e.title });
  },
};
