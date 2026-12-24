import { registry } from '@deedbox/registry';
import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { Dialog } from '../../ui/Dialog.tsx';
import { FormDialog } from '../../ui/FormDialog.tsx';
import { Icon, iconName } from '../../ui/Icon.tsx';
import { TextInput } from '../../ui/TextInput.tsx';
import type { OpenVault } from '../../vault/open.ts';
import { createPage } from '../../vault/ops/pages.ts';
import { categoryName, typeName } from './names.ts';
import { t } from './strings.ts';
import styles from './records.module.css';

function Chooser(p: { categories: string[]; onChoose: (type: string) => void }): VNode {
  const shown = registry.categories.filter(({ id }) => p.categories.includes(id));
  return (
    <div class={styles.form}>
      {shown.map(({ id, icon, types }) => (
        <section key={id} class={styles.chooser}>
          {shown.length > 1 && (
            <h3>
              <Icon name={iconName(icon)} />
              {categoryName(id)}
            </h3>
          )}
          <ul class={styles.choices}>
            {types.map((type) => (
              <li key={type.id}>
                <button type="button" class={styles.choice} onClick={() => p.onChoose(type.id)}>
                  <span>{typeName(type.id)}</span>
                  <Icon name="chevron-right" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** Closes with the ID of the new record. */
export default function NewRecordDialog(p: {
  vault: OpenVault;
  categories: string[];
  /** Chosen already, so that only a name is missing. */
  type: string | null;
  close: (pageId: string | null) => void;
}): VNode {
  const { categories, vault } = p;
  const [type, setType] = useState(p.type);
  const [title, setTitle] = useState('');
  const [isMissing, setMissing] = useState(false);
  const [only] = categories;

  if (type === null) {
    const name =
      categories.length === 1 && only !== undefined
        ? t('newRecordIn', { category: categoryName(only) })
        : t('newRecord');
    return (
      <Dialog title={name} onClose={() => p.close(null)}>
        <p class={styles.intro}>{t('chooseType')}</p>
        <Chooser categories={categories} onChoose={setType} />
      </Dialog>
    );
  }
  return (
    <FormDialog
      key="name"
      title={typeName(type)}
      submit={t('create')}
      failed={t('somethingFailed')}
      validate={() => {
        setMissing(!title.trim());
        return title.trim() !== '';
      }}
      onSubmit={async () => p.close(await createPage(vault, { type, title }))}
      onClose={() => p.close(null)}
      back={{ label: t('back'), run: () => setType(null) }}
    >
      <TextInput
        label={t('name')}
        help={t('nameHelp')}
        error={isMissing && !title.trim() ? t('nameMissing') : null}
        required
        autofocus
        autocomplete="off"
        value={title}
        onChange={setTitle}
      />
    </FormDialog>
  );
}
