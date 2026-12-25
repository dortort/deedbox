import { registry } from '@deedbox/registry';
import { signal } from '@preact/signals';
import type { ActionDef, ActionTargets } from '../../feature.ts';
import { attempt } from '../../shell/attempt.ts';
import { openDialog } from '../../shell/dialogs.tsx';
import { navigate } from '../../shell/router.ts';
import { toast } from '../../shell/toasts.tsx';
import type { OpenVault } from '../../vault/open.ts';
import {
  archivePage,
  changeType,
  editPage,
  restorePage,
  trashPage,
} from '../../vault/ops/pages.ts';
import { titleOf, typeName } from './names.ts';
import { canDelete, canEdit, openCategories } from './rights.ts';
import { t } from './strings.ts';

type Target = ActionTargets['page'];

/** The record that was made in this tab last. Its details open ready to be filled in. */
export const justMade = signal<string | null>(null);

function toastWithUndo(message: string, undo: () => Promise<void>): void {
  const run = () => void attempt(undo);
  toast(message, { action: { label: t('undo'), run } });
}

/** Without a category, the person chooses among all that are open to them. */
/** Those of all categories, or of one, in which this person can make a record now. */
export function creatableIn(vault: OpenVault, category?: string): string[] {
  const among = category === undefined ? registry.categories.map(({ id }) => id) : [category];
  return openCategories(vault, among);
}

export async function newRecord(
  vault: OpenVault,
  category?: string,
  type: string | null = null,
): Promise<void> {
  const categories = creatableIn(vault, category);
  if (categories.length === 0) return;
  const made = await openDialog(() => import('./NewRecordDialog.tsx'), {
    vault,
    categories,
    type,
  });
  if (made === null) return;
  justMade.value = made;
  navigate(`/p/${made}`);
}

export async function rename({ vault, page }: Target): Promise<void> {
  const before = page.title;
  const title = await openDialog(() => import('./RenameDialog.tsx'), { title: before });
  if (title === null || title === before) return;
  const put = (next: string) => editPage(vault, page.id, (e) => e.title(next));
  if (!(await attempt(() => put(title)))) return;
  if (before) toastWithUndo(t('renamed', { title }), () => put(before));
  else toast(t('renamed', { title }));
}

async function retype({ vault, page }: Target): Promise<void> {
  const type = await openDialog(() => import('./ChangeTypeDialog.tsx'), { vault, page });
  if (type === null) return;
  const before = page.type?.id;
  if (!(await attempt(() => changeType(vault, page.id, type)))) return;
  const message = t('changedType', { type: typeName(type) });
  if (before === undefined) toast(message);
  else toastWithUndo(message, () => changeType(vault, page.id, before));
}

export async function setArchived({ vault, page }: Target, archived: boolean): Promise<void> {
  if (!(await attempt(() => archivePage(vault, page.id, archived)))) return;
  const message = t(archived ? 'archivedToast' : 'restored', { title: titleOf(page) });
  toastWithUndo(message, () => archivePage(vault, page.id, !archived));
}

async function remove({ vault, page }: Target): Promise<void> {
  const sure = await openDialog(() => import('./DeleteDialog.tsx'), { vault, page });
  if (!sure || !(await attempt(() => trashPage(vault, page.id)))) return;
  navigate(`/c/${page.category}`, { replace: true });
  toastWithUndo(t('deleted', { title: titleOf(page) }), async () => {
    await restorePage(vault, page.id);
    navigate(`/p/${page.id}`);
  });
}

const isEditable = ({ vault, page }: Target) => canEdit(vault, page);
const isArchived = ({ page }: Target) => page.doc.archived.v === true;

export const actions: ActionDef[] = [
  {
    target: 'page',
    id: 'rename',
    order: 100,
    title: () => t('rename'),
    icon: 'edit',
    when: isEditable,
    run: rename,
  },
  {
    target: 'page',
    id: 'change-type',
    order: 200,
    title: () => t('changeType'),
    icon: 'switch',
    when: isEditable,
    run: retype,
  },
  {
    target: 'page',
    id: 'history',
    order: 300,
    title: () => t('history'),
    icon: 'activity',
    when: isEditable,
    async run({ vault, page }) {
      await openDialog(() => import('./HistoryDialog.tsx'), { vault, pageId: page.id });
    },
  },
  {
    target: 'page',
    id: 'archive',
    order: 800,
    title: () => t('archive'),
    icon: 'archive',
    when: (p) => isEditable(p) && !isArchived(p),
    run: (p) => setArchived(p, true),
  },
  {
    target: 'page',
    id: 'unarchive',
    order: 800,
    title: () => t('restore'),
    icon: 'archive',
    when: (p) => isEditable(p) && isArchived(p),
    run: (p) => setArchived(p, false),
  },
  {
    target: 'page',
    id: 'delete',
    order: 900,
    title: () => t('delete'),
    icon: 'trash',
    danger: true,
    when: ({ vault, page }) => canDelete(vault, page),
    run: remove,
  },
];
