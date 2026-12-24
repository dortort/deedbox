import type { VNode } from 'preact';
import { Button } from '../../ui/Button.tsx';
import { install, needsHelp } from './install.ts';
import { t } from './strings.ts';
import styles from './panels.module.css';

export default function InstallPanel(): VNode {
  return (
    <div class={styles.panel}>
      <p>{needsHelp() ? t('hintWhy') : t('installWhy')}</p>
      <div>
        <Button icon="download" onClick={() => void install()}>
          {needsHelp() ? t('showMe') : t('install')}
        </Button>
      </div>
    </div>
  );
}
