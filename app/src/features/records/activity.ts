import { pageType } from '@deedbox/registry';
import { fieldLabel } from '../../forms/values.ts';
import type { ActivityEvent } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import { kindName } from './names.ts';
import { t } from './strings.ts';

/** What was done, without who did it, which the list of events shows beside it. */
type Describe = (e: ActivityEvent, v: OpenVault) => string;

function titleOf({ page, title }: ActivityEvent, v: OpenVault): string {
  const name = title ?? v.model.pages.value.get(page ?? '')?.title;
  return name ? `“${name}”` : t('unknownRecord');
}

const PARTS = {
  title: 'title',
  notes: 'notes',
  accounts: 'moreFields',
  accountNumbers: 'moreFields',
  files: 'files',
  folders: 'folders',
  reminders: 'otherReminders',
  connections: 'otherConnections',
} as const;

function changed({ data, page }: ActivityEvent, v: OpenVault): string {
  const keys = Array.isArray(data?.['keys']) ? data['keys'].map(String) : [];
  const typeId = v.model.pages.value.get(page ?? '')?.type?.id;
  const type = (typeId && pageType(typeId)) || null;
  const names = keys.map((key) =>
    Object.hasOwn(PARTS, key) ? t(PARTS[key as keyof typeof PARTS]) : fieldLabel(key, type),
  );
  return [...new Set(names)].join(', ');
}

function dataText({ data }: ActivityEvent, key: string): string {
  const value = data?.[key];
  return typeof value === 'string' ? value : '';
}

function change(key: 'didChangeType' | 'didMove', as: 'type' | 'category'): Describe {
  return (e, v) =>
    t(key, {
      title: titleOf(e, v),
      from: kindName(dataText(e, 'from'), as),
      to: kindName(dataText(e, 'to'), as),
    });
}

export const activity: Record<string, Describe> = {
  'page.create': (e, v) => t('didCreate', { title: titleOf(e, v) }),
  'page.update': (e, v) => t('didUpdate', { title: titleOf(e, v), what: changed(e, v) }),
  'page.type': change('didChangeType', 'type'),
  'page.move': change('didMove', 'category'),
  'page.archive': (e, v) => t('didArchive', { title: titleOf(e, v) }),
  'page.restore': (e, v) => t('didRestore', { title: titleOf(e, v) }),
  'page.trash': (e, v) => t('didTrash', { title: titleOf(e, v) }),
};
