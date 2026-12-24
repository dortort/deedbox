import type { VNode } from 'preact';
import { useApp } from '../../app.ts';
import { panelsFor } from '../../features.ts';
import { Lazy } from '../../shell/Lazy.tsx';
import { Link } from '../../shell/router.ts';
import { SignedIn } from '../../shell/SignedIn.tsx';
import { Card } from '../../ui/Card.tsx';
import { t } from './strings.ts';
import styles from './Settings.module.css';

export default function Settings(): VNode {
  const vault = useApp().vault.value;
  const props = { vault };
  return (
    <SignedIn>
      <div class={styles.screen}>
        {!vault && <Link href="/">{t('goHome')}</Link>}
        <h1>{t('title')}</h1>
        {panelsFor('settings.section', props).map((panel) => (
          <Card key={panel.id} title={panel.title()}>
            <Lazy load={panel.load} props={props} />
          </Card>
        ))}
      </div>
    </SignedIn>
  );
}
