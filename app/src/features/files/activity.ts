import type { Feature } from '../../feature.ts';
import type { ActivityEvent } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import { t } from './strings.ts';

/** The title that an event keeps is the name of its file. For a folder it is that of the record. */
const fileOf = (e: ActivityEvent) => e.title ?? t('aFile');

function recordOf(e: ActivityEvent, v: OpenVault): string {
  const title = e.page === undefined ? undefined : v.model.pages.value.get(e.page)?.title;
  return title ?? t('aRecord');
}

export const activity: NonNullable<Feature['activity']> = {
  'file.upload': (e, v) => {
    const place = e.page === undefined ? t('inboxPlace') : recordOf(e, v);
    return t('eventAdded', { file: fileOf(e), place });
  },
  'file.file': (e, v) => t('eventFiled', { file: fileOf(e), place: recordOf(e, v) }),
  'file.move': (e, v) => {
    // The event of a file that went back names the record it came from.
    const isBack = v.model.files.value.get(e.file ?? '')?.status === 'inbox';
    if (isBack || e.page === undefined) return t('eventMovedInbox', { file: fileOf(e) });
    return t('eventMoved', { file: fileOf(e), place: recordOf(e, v) });
  },
  'file.rename': (e) => t('eventRenamed', { file: fileOf(e) }),
  'file.trash': (e) => t('eventTrashed', { file: fileOf(e) }),
  'folder.create': (e, v) => t('eventFolder', { place: e.title ?? recordOf(e, v) }),
};
