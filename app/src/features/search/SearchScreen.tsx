import type { VNode } from 'preact';
import { useApp } from '../../app.ts';
import { navigate } from '../../shell/router.ts';
import { Card } from '../../ui/Card.tsx';
import { shortcutLabel } from './palette.ts';
import { Palette } from './Palette.tsx';
import { t } from './strings.ts';
import styles from './SearchScreen.module.css';

/** The query is in the address, so that Back returns to the same results. */
function keepQuery(query: string): void {
  navigate(query ? `/search?q=${encodeURIComponent(query)}` : '/search', { replace: true });
}

export default function SearchScreen(p: { query: URLSearchParams }): VNode | null {
  const vault = useApp().vault.value;
  if (!vault) return null;
  return (
    <div class={styles.screen}>
      <h1>{t('title')}</h1>
      <Card>
        <Palette
          vault={vault}
          query={p.query.get('q') ?? ''}
          onQuery={keepQuery}
          onChoose={(go) => go()}
          most={50}
          hint={<p class={styles.hint}>{t('shortcut', { keys: shortcutLabel() })}</p>}
        />
      </Card>
    </div>
  );
}
