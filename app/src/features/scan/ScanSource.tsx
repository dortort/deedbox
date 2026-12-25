import type { VNode } from 'preact';
import type { SlotProps } from '../../feature.ts';
import { Link, route } from '../../shell/router.ts';
import { buttonClass } from '../../ui/Button.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { t } from './strings.ts';
import { scanHref } from './target.ts';
import styles from './scan.module.css';

export default function ScanSource({ dest }: SlotProps['add.source']): VNode {
  // What the document is comes with the address of the screen that shows this.
  const docType = route.value.query.get('docType');
  return (
    <div class={styles.source}>
      <p>{t('sourceText')}</p>
      <Link href={scanHref(dest, docType)} class={buttonClass()}>
        <Icon name="camera" />
        {t('openScanner')}
      </Link>
    </div>
  );
}
