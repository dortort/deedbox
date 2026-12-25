import type { ActionDef, ActionTargets } from '../../feature.ts';
import { attempt } from '../../shell/attempt.ts';
import { openDialog } from '../../shell/dialogs.tsx';
import { toast } from '../../shell/toasts.tsx';
import { previewKind } from '../../preview/kind.ts';
import { openPages } from '../../vault/rights.ts';
import { mayTrash, placeOfFile } from './places.ts';
import { t } from './strings.ts';

type FileAction = Extract<ActionDef, { target: 'file' }>;
type Shown = ActionTargets['file'];

// The code behind them comes with the first use, because this file is part of the first load.
const changes = () => import('./changes.tsx');
const files = () => import('../../vault/ops/files.ts');
const transfers = () => import('./transfers.ts');

const mayChange = ({ vault, file }: Shown) => file.can.canEdit && vault.editable.value;
const isLinkedHere = ({ file, page }: Shown) => page !== null && file.pageId !== page.id;

export const actions: FileAction[] = [
  {
    target: 'file',
    id: 'download',
    order: 100,
    title: () => t('download'),
    icon: 'download',
    run: async ({ vault, file }) => (await transfers()).downloadFiles(vault, [file]),
  },
  {
    target: 'file',
    id: 'print',
    order: 200,
    title: () => t('print'),
    icon: 'file',
    when: ({ file }) => previewKind(file.item.mimeType) !== null,
    run: async ({ vault, file }) => (await transfers()).printFile(vault, file),
  },
  {
    target: 'file',
    id: 'rename',
    order: 300,
    title: () => t('renameAction'),
    icon: 'edit',
    when: mayChange,
    async run({ vault, file }) {
      const { renameFile } = await files();
      await openDialog(() => import('./NameDialog.tsx'), {
        title: t('renameFile'),
        label: t('name'),
        help: t('renameFileHelp'),
        name: file.item.name,
        submit: t('save'),
        save: (name) => renameFile(vault, file.id, name),
      });
    },
  },
  {
    target: 'file',
    id: 'type',
    order: 350,
    title: () => t('typeAction'),
    icon: 'file',
    when: mayChange,
    async run({ vault, file }) {
      await openDialog(() => import('./TypeDialog.tsx'), { vault, file });
    },
  },
  {
    target: 'file',
    id: 'move',
    order: 400,
    title: () => t('moveAction'),
    icon: 'folder',
    when: (p) => mayChange(p) && (p.vault.role !== 'partial' || openPages(p.vault).length > 0),
    async run({ vault, file }) {
      const props = { vault, files: [file], mode: 'move' as const };
      await openDialog(() => import('./MoveDialog.tsx'), props);
    },
  },
  {
    target: 'file',
    id: 'link',
    order: 500,
    title: () => t('keepAlso'),
    icon: 'link',
    when: ({ vault, file }) =>
      file.pageId !== null &&
      vault.editable.value &&
      openPages(vault).some(({ id }) => id !== file.pageId),
    async run({ vault, file }) {
      const props = { vault, files: [file], mode: 'link' as const };
      await openDialog(() => import('./MoveDialog.tsx'), props);
    },
  },
  {
    target: 'file',
    id: 'unlink',
    order: 550,
    title: () => t('removeFrom'),
    icon: 'close',
    when: (p) => isLinkedHere(p) && p.page?.can.canEdit === true && p.vault.editable.value,
    async run({ vault, file, page }) {
      if (!page) return;
      const { unlinkFile } = await files();
      if (!(await attempt(() => unlinkFile(vault, file.id, page.id)))) return;
      toast(t('removedFrom', { place: page.title, home: placeOfFile(vault, file) }));
    },
  },
  {
    target: 'file',
    id: 'drive',
    order: 600,
    title: () => t('openInDrive'),
    icon: 'external',
    when: ({ file }) => file.item.webViewLink !== undefined,
    run({ file }) {
      open(file.item.webViewLink, '_blank', 'noopener');
    },
  },
  {
    target: 'file',
    id: 'trash',
    order: 900,
    title: () => t('delete'),
    icon: 'trash',
    danger: true,
    when: ({ vault, file }) => mayTrash(vault, file),
    async run({ vault, file }) {
      await (await changes()).trashFiles(vault, [file]);
    },
  },
];
