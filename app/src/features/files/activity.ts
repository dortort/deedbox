import { fileName, recordName } from '../../activity/names.ts';
import type { Feature } from '../../feature.ts';
import type { ActivityEvent } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import { t } from './strings.ts';

/** The title that an event keeps is the name of its file. For a folder it is that of the record. */
const fileOf = (e: ActivityEvent, v: OpenVault) => fileName(v, e, e.title) ?? t('aFile');
const recordOf = (e: ActivityEvent, v: OpenVault, title?: string) =>
  recordName(v, e.page, title) ?? t('aRecord');

export const activity: NonNullable<Feature['activity']> = {
  'file.upload': (e, v) => {
    const place = e.page === undefined ? t('inboxPlace') : recordOf(e, v);
    return t('eventAdded', { file: fileOf(e, v), place });
  },
  'file.file': (e, v) => t('eventFiled', { file: fileOf(e, v), place: recordOf(e, v) }),
  'file.move': (e, v) => {
    // The event of a file that went back names the record it came from.
    const isBack = v.model.files.value.get(e.file ?? '')?.status === 'inbox';
    if (isBack || e.page === undefined) return t('eventMovedInbox', { file: fileOf(e, v) });
    return t('eventMoved', { file: fileOf(e, v), place: recordOf(e, v) });
  },
  'file.rename': (e, v) => {
    const file = fileName(v, e, e.title);
    return file === null ? t('eventRenamedUnnamed') : t('eventRenamed', { file });
  },
  'file.trash': (e, v) => t('eventTrashed', { file: fileOf(e, v) }),
  'folder.create': (e, v) => t('eventFolder', { place: recordOf(e, v, e.title) }),
};
