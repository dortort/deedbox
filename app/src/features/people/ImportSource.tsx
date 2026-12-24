import type { VNode } from 'preact';
import { Link } from '../../shell/router.ts';
import { t } from './strings.ts';

export default function ImportSource(): VNode {
  return (
    <p>
      {t('sourceText')} <Link href="/contacts/import">{t('importTitle')}</Link>
    </p>
  );
}
