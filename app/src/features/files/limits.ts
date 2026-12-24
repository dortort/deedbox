import { MAX_FILE_BYTES } from '@deedbox/registry/validators.ts';
import { formatNumber } from '../../i18n/format.ts';

/** In the units of Google Drive, where 1 GB has 1024 MB. `formatBytes` would say 5.4 GB. */
export function maxSize(): string {
  return formatNumber(MAX_FILE_BYTES / 1024 ** 3, { style: 'unit', unit: 'gigabyte' });
}
