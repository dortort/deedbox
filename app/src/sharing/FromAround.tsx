import type { VNode } from 'preact';
import { buttonClass } from '../ui/Button.tsx';
import { Icon } from '../ui/Icon.tsx';
import type { OpenVault } from '../vault/open.ts';
import { t } from './strings.ts';

/** Why somebody keeps an access that Deedbox cannot end, and the folder that they have it from. */
export function FromAround({ vault: v }: { vault: OpenVault }): VNode {
  // Google names the folder around only to who can open it.
  const id = v.model.item(v.id)?.parents?.[0] ?? v.id;
  return (
    <>
      <p>{t('fromAround')}</p>
      <p>
        <a
          class={buttonClass()}
          href={`https://drive.google.com/drive/folders/${encodeURIComponent(id)}`}
          target="_blank"
          rel="noreferrer"
        >
          <Icon name="external" />
          {t('openAround')}
        </a>
      </p>
    </>
  );
}
