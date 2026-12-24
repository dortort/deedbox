import type { VNode } from 'preact';
import type { SlotProps } from '../../feature.ts';
import { Link } from '../../shell/router.ts';
import { buttonClass } from '../../ui/Button.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { missingDocuments } from '../../vault/missing.ts';
import { uploadAddress } from './details.ts';
import { docTypeName } from './names.ts';
import { t } from './strings.ts';
import styles from './records.module.css';

export default function SuggestedPanel(p: SlotProps['page.section']): VNode {
  const { page, vault } = p;
  return (
    <div class={styles.panel}>
      <p class={styles.muted}>{t('suggestedHelp')}</p>
      <ul class={styles.suggested}>
        {missingDocuments(vault, page).map(({ id }) => (
          <li key={id}>
            <Icon name="file" />
            <span>{docTypeName(id)}</span>
            <Link
              href={uploadAddress(vault, page, id)}
              class={buttonClass('quiet')}
              aria-label={t('uploadWhat', { what: docTypeName(id) })}
            >
              <Icon name="upload" />
              {t('upload')}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
