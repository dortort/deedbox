import { registry } from '@deedbox/registry';
import type { VNode } from 'preact';
import { useId, useState } from 'preact/hooks';
import { Button } from '../../ui/Button.tsx';
import { Dialog } from '../../ui/Dialog.tsx';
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
  close: (pageId: string | null) => void;
}): VNode {
  const { categories, vault } = p;
  const formId = useId();
  const [type, setType] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [only] = categories;

  const create = async () => {
    if (busy || type === null) return;
    if (!title.trim()) {
      setError(t('nameMissing'));
      return;
    }
    setBusy(true);
    try {
      p.close(await createPage(vault, { type, title }));
    } catch (cause) {
      console.warn(cause);
      setError(t('somethingFailed'));
      setBusy(false);
    }
  };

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
    <Dialog
      key="name"
      title={typeName(type)}
      onClose={() => p.close(null)}
      actions={
        <>
          <Button onClick={() => setType(null)}>{t('back')}</Button>
          <Button variant="primary" type="submit" form={formId} busy={busy}>
            {t('create')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void create();
        }}
      >
        <TextInput
          label={t('name')}
          help={t('nameHelp')}
          error={error}
          required
          autofocus
          autocomplete="off"
          value={title}
          onChange={(value) => {
            setTitle(value);
            setError(null);
          }}
        />
      </form>
    </Dialog>
  );
}
