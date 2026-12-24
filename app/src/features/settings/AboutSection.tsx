import type { ComponentChildren, VNode } from 'preact';
import { useApp } from '../../app.ts';
import { Link } from '../../shell/router.ts';
import { t } from './strings.ts';
import styles from './Settings.module.css';

const SOURCE = 'https://github.com/dortort/deedbox';

function Out(p: { href: string; children: ComponentChildren }): VNode {
  return (
    <a href={p.href} target="_blank" rel="noopener">
      {p.children}
    </a>
  );
}

export default function AboutSection(): VNode {
  const { version } = useApp().config;
  return (
    <div class={styles.section}>
      <div class={styles.lines}>
        <p>{t('versionNumber', { version })}</p>
        <p class={styles.muted}>{t('licenceText')}</p>
      </div>
      <ul class={styles.links}>
        <li>
          <Out href="/privacy/">{t('privacy')}</Out>
        </li>
        <li>
          <Out href="/security/">{t('security')}</Out>
        </li>
        <li>
          <Out href="/docs/">{t('guide')}</Out>
        </li>
        <li>
          <Out href="/changelog/">{t('changelog')}</Out>
        </li>
        <li>
          <Out href={SOURCE}>{t('source')}</Out>
        </li>
        <li>
          <Out href={`${import.meta.env.BASE_URL}vendor/notices/notices.txt`}>
            {t('allNotices')}
          </Out>
        </li>
        <li>
          <Link href="/checks">{t('platformChecks')}</Link>
        </li>
      </ul>
    </div>
  );
}
