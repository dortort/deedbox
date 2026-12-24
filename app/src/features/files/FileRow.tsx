import type { ComponentChildren, VNode } from 'preact';
import { actionsFor } from '../../features.ts';
import { formatBytes, formatInstant } from '../../i18n/format.ts';
import { OfflineMark } from '../../offline/OfflineMark.tsx';
import { Link } from '../../shell/router.ts';
import { Icon } from '../../ui/Icon.tsx';
import type { IconName } from '../../ui/Icon.tsx';
import { Menu } from '../../ui/Menu.tsx';
import type { Page, VaultFile } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { defaultEntry } from '../../vault/ops/record.ts';
import { typeName } from './list.ts';
import { t } from './strings.ts';
import styles from './files.module.css';

export function iconOf({ item }: VaultFile): IconName {
  return item.mimeType.startsWith('image/') ? 'camera' : 'file';
}

/** `page` is the record it is shown on, which can be another than the one it is filed in. */
export function FileMenu(p: { vault: OpenVault; file: VaultFile; page: Page | null }): VNode {
  const { file } = p;
  return (
    <Menu
      label={t('fileActions', { name: file.item.name })}
      icon="more"
      iconOnly
      items={actionsFor('file', p).map((action) => ({
        id: action.id,
        label: action.title(),
        icon: action.icon,
        danger: action.danger ?? false,
        onSelect: () => action.run(p),
      }))}
    />
  );
}

/** What it is, how large it is and since when it is here. */
export function factsOf(file: VaultFile): string {
  const { docType, addedAt } = file.entry ?? defaultEntry(file);
  const facts = [
    typeName(docType),
    formatBytes(Number(file.item.size ?? 0)),
    formatInstant(addedAt),
  ];
  return facts.filter(Boolean).join(' · ');
}

export function FileName(p: { file: VaultFile; children?: ComponentChildren }): VNode {
  const { file } = p;
  return (
    <>
      <span class={styles.icon}>
        <Icon name={iconOf(file)} />
      </span>
      <div class={styles.about}>
        <Link href={`/f/${file.id}`} class={styles.name}>
          {file.item.name}
        </Link>
        <span class={styles.facts}>
          {factsOf(file)} <OfflineMark fileId={file.id} />
        </span>
        {p.children}
      </div>
    </>
  );
}
