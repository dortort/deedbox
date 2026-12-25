import type { VNode } from 'preact';
import { useApp } from '../../app.ts';
import { buttonClass } from '../../ui/Button.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { storePage } from './store.ts';
import { t } from './strings.ts';

export function StoreLink(): VNode {
  return (
    <a
      class={buttonClass('primary')}
      href={storePage(useApp().config.extensionId)}
      target="_blank"
      rel="noopener"
    >
      <Icon name="external" />
      {t('install')}
    </a>
  );
}
