import type { VNode } from 'preact';
import { useApp } from '../../app.ts';
import { Link } from '../../shell/router.ts';
import { buttonClass } from '../../ui/Button.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { openPages } from '../../vault/rights.ts';
import FileList from './FileList.tsx';
import { t } from './strings.ts';
import styles from './files.module.css';

export default function Files(): VNode {
  const vault = useApp().vault.value;
  const mayAdd = vault && (vault.role !== 'partial' || openPages(vault).length > 0);
  return (
    <div class={styles.screen}>
      <header class={styles.header}>
        <h1>{t('files')}</h1>
        {mayAdd && (
          <Link href="/add" class={buttonClass('primary')}>
            <Icon name="add" />
            {t('add')}
          </Link>
        )}
      </header>
      {vault && <FileList vault={vault} />}
    </div>
  );
}
