import type { VNode } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { useApp } from '../../app.ts';
import { Link } from '../../shell/router.ts';
import { connect } from './client.ts';
import { StoreLink } from './StoreLink.tsx';
import { t } from './strings.ts';
import styles from './intake.module.css';

export default function SettingsPanel(): VNode {
  const { extensionId } = useApp().config;
  const extension = useMemo(() => connect(extensionId), [extensionId]);
  /** Null while nothing is known, or when there is no extension. */
  const [waiting, setWaiting] = useState<number | null>(null);
  useEffect(() => {
    void extension.list().then((items) => setWaiting(items?.length ?? null));
  }, [extension]);
  return (
    <div class={styles.panel}>
      <p>{t('why')}</p>
      {waiting === null ? (
        <div>
          <StoreLink />
        </div>
      ) : waiting === 0 ? (
        <p>{t('installed')}</p>
      ) : (
        <p>
          {t('installedWaiting')} <Link href="/extension">{t('goWaiting', { n: waiting })}</Link>
        </p>
      )}
    </div>
  );
}
