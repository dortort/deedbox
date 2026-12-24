import { fileName, recordName } from '../../activity/names.ts';
import { hasLog } from '../../activity/household.ts';
import type { Feature } from '../../feature.ts';
import type { ActivityEvent } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import { t } from './strings.ts';

/** What an event is about, as it is called now. This feature gives no names from Passwords. */
export function subjectName(e: Pick<ActivityEvent, 'file' | 'page'>, v: OpenVault): string {
  const { file, page } = e;
  const { model } = v;
  const found = file === undefined ? undefined : model.files.value.get(file);
  const record = model.pages.value.get(found?.pageId ?? page ?? '');
  const isSecret = record?.category === 'passwords';
  if (file !== undefined) return fileName(v, e) ?? t(isSecret ? 'secretFile' : 'aFile');
  return recordName(v, page) ?? t(isSecret ? 'secretRecord' : 'aRecord');
}

export const activity: NonNullable<Feature['activity']> = {
  view: (e, v) => t('didOpen', { what: subjectName(e, v) }),
  'outside.add': (e, v) => t('didAdd', { what: subjectName(e, v) }),
  // Nobody can tell where a member without a log has made a change.
  'outside.change': (e, v) =>
    t(hasLog(v, e.by) ? 'didChangeInDrive' : 'didChange', { what: subjectName(e, v) }),
};
