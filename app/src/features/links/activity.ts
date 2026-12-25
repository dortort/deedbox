import { fileName } from '../../activity/names.ts';
import type { Feature } from '../../feature.ts';
import type { ActivityEvent } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import { t } from './strings.ts';

const fileOf = (e: ActivityEvent, v: OpenVault) => fileName(v, e) ?? t('aFile');

export const activity: NonNullable<Feature['activity']> = {
  'link.create': (e, v) => t('eventCreated', { file: fileOf(e, v) }),
  'link.end': (e, v) =>
    t(e.data?.['expired'] === true ? 'eventExpired' : 'eventEnded', { file: fileOf(e, v) }),
};
