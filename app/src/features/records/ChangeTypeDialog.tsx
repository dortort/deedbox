import { categoryOf, pageType, registry } from '@deedbox/registry';
import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { registryLabel } from '../../i18n/messages.ts';
import { Button } from '../../ui/Button.tsx';
import { Combobox } from '../../ui/Combobox.tsx';
import { Dialog } from '../../ui/Dialog.tsx';
import type { Page } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { homeless, isOtherCategory } from './details.ts';
import { categoryName, titleOf, typeName } from './names.ts';
import { openCategories } from './rights.ts';
import { t } from './strings.ts';
import styles from './records.module.css';

export default function ChangeTypeDialog(p: {
  vault: OpenVault;
  page: Page;
  close: (type: string | null) => void;
}): VNode {
  const { page, vault } = p;
  const [chosen, setChosen] = useState<string | null>(null);
  const next = chosen === null ? undefined : pageType(chosen);
  // Moving a folder needs more than what a partial member has.
  const elsewhere =
    vault.role === 'partial'
      ? []
      : openCategories(
          vault,
          registry.categories.map(({ id }) => id),
        );
  const types = registry.categories
    .filter(({ id }) => id === page.category || elsewhere.includes(id))
    .toSorted((a, b) => Number(b.id === page.category) - Number(a.id === page.category))
    .flatMap((category) => category.types)
    .filter(({ id }) => id !== page.type?.id);
  const left = next ? homeless(page, next) : [];
  return (
    <Dialog
      title={t('changeTypeFor', { title: titleOf(page) })}
      onClose={() => p.close(null)}
      actions={
        <>
          <Button onClick={() => p.close(null)}>{t('cancel')}</Button>
          <Button variant="primary" disabled={!next} onClick={() => p.close(chosen)}>
            {t('changeType')}
          </Button>
        </>
      }
    >
      <div class={styles.form}>
        <Combobox
          label={t('searchType')}
          required
          options={types.map(({ id }) => ({
            value: id,
            label: typeName(id),
            hint: categoryName(categoryOf(id)?.id ?? ''),
          }))}
          value={chosen}
          onChange={setChosen}
        />
        {next && isOtherCategory(page, next) && (
          <p>{t('moves', { category: categoryName(categoryOf(next.id)?.id ?? '') })}</p>
        )}
        {left.length > 0 && (
          <div>
            <p>{t('noFit')}</p>
            <ul class={styles.bullets}>
              {left.map(({ key, label }) => (
                <li key={key}>{registryLabel(label)}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Dialog>
  );
}
