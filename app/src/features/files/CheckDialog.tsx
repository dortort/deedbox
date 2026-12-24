import { MAX_FILE_BYTES } from '@deedbox/registry/validators.ts';
import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { formatBytes } from '../../i18n/format.ts';
import { Button } from '../../ui/Button.tsx';
import { Checkbox } from '../../ui/Checkbox.tsx';
import { Dialog } from '../../ui/Dialog.tsx';
import type { OpenVault } from '../../vault/open.ts';
import type { Decision, Duplicate, Refused } from './add.ts';
import { placeOfFile } from './places.ts';
import { t } from './strings.ts';
import styles from './add.module.css';

const MOST_SHOWN = 8;

/** Says which files were refused, and asks about those that the household has already. */
export default function CheckDialog(p: {
  vault: OpenVault;
  refused: Refused[];
  duplicates: Duplicate[];
  close: (decision: Decision | null) => void;
}): VNode {
  const { vault, refused, duplicates, close } = p;
  const [kept, setKept] = useState<readonly File[]>([]);
  const [only] = duplicates.length === 1 ? duplicates : [];
  const reasons = {
    type: t('notAddedType'),
    size: t('notAddedSize', { size: formatBytes(MAX_FILE_BYTES) }),
    unreadable: t('notAddedUnreadable'),
  };
  const where = ({ existing }: Duplicate) =>
    t('alreadyIn', { place: placeOfFile(vault, existing) });

  const actions = only ? (
    <>
      <Button onClick={() => close({ goTo: only.existing.id })}>{t('goToExisting')}</Button>
      <Button onClick={() => close({ keep: [only.file] })}>{t('keepBoth')}</Button>
      <Button variant="primary" autofocus onClick={() => close(null)}>
        {t('skip')}
      </Button>
    </>
  ) : duplicates.length > 0 ? (
    <>
      <Button onClick={() => setKept(duplicates.map(({ file }) => file))}>{t('keepAll')}</Button>
      <Button variant="primary" autofocus onClick={() => close({ keep: [...kept] })}>
        {kept.length > 0 ? t('keepSome', { n: kept.length }) : t('skipAll')}
      </Button>
    </>
  ) : (
    <Button variant="primary" autofocus onClick={() => close(null)}>
      {t('ok')}
    </Button>
  );

  return (
    <Dialog
      title={duplicates.length > 0 ? t('alreadyTwice') : t('notAdded')}
      onClose={() => close(null)}
      actions={actions}
    >
      {only && (
        <p>
          <strong>{only.name}</strong>
          <br />
          {where(only)}
        </p>
      )}
      {duplicates.length > 1 && (
        <>
          <p>{t('keepTicked')}</p>
          <div class={styles.duplicates}>
            {duplicates.map((duplicate) => (
              <Checkbox
                key={duplicate.name}
                label={duplicate.name}
                help={where(duplicate)}
                checked={kept.includes(duplicate.file)}
                onChange={(isKept) => {
                  const others = kept.filter((file) => file !== duplicate.file);
                  setKept(isKept ? [...others, duplicate.file] : others);
                }}
              />
            ))}
          </div>
        </>
      )}
      {refused.length > 0 && (
        <div class={styles.refused}>
          {duplicates.length > 0 && <h3>{t('notAdded')}</h3>}
          <ul>
            {refused.slice(0, MOST_SHOWN).map(({ name, why }, i) => (
              <li key={i}>
                <strong>{name}</strong>
                <span>{reasons[why]}</span>
              </li>
            ))}
          </ul>
          {refused.length > MOST_SHOWN && <p>{t('andMore', { n: refused.length - MOST_SHOWN })}</p>}
          {refused.some(({ why }) => why !== 'unreadable') && (
            <p class={styles.muted}>{t('typesTaken', { size: formatBytes(MAX_FILE_BYTES) })}</p>
          )}
        </div>
      )}
    </Dialog>
  );
}
