import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { useApp } from '../../app.ts';
import { isOnDevice, nameOf, turnOn } from '../../ai/active.ts';
import type { ProviderDef } from '../../ai/types.ts';
import { FormDialog } from '../../ui/FormDialog.tsx';
import { TextInput } from '../../ui/TextInput.tsx';
import { disclosures, KEY_PAGES } from './services.ts';
import { t } from './strings.ts';
import styles from './AiPanel.module.css';

/** Says where the text goes before anything is turned on. `now` is there when it is on already. */
export default function SetupDialog(p: {
  def: ProviderDef;
  now?: { key: string; model: string };
  /** Called with true when it can be used without loading the page again. */
  close: (isReady: true | null) => void;
}): VNode {
  const { close, def, now } = p;
  const app = useApp();
  const [key, setKey] = useState('');
  const [model, setModel] = useState(now?.model ?? def.defaultModel);
  const [isChecked, setChecked] = useState(false);
  const service = nameOf(def);
  const keyPage = KEY_PAGES[def.id];
  const keyMissing = def.needsKey && !key.trim() && !now?.key;
  const modelMissing = !isOnDevice(def) && !model.trim();

  return (
    <FormDialog
      secret
      title={now ? t('changeTitle', { service }) : t('turnOnTitle', { service })}
      submit={now ? t('save') : t('turnOn')}
      failed={t('failed')}
      validate={() => {
        setChecked(true);
        return !keyMissing && !modelMissing;
      }}
      onSubmit={async () => {
        const chosen = { def, key: key.trim() || (now?.key ?? ''), model: model.trim() };
        if (await turnOn(app, chosen)) close(true);
      }}
      onClose={() => close(null)}
    >
      <ul class={styles.facts}>
        {disclosures(def).map((text) => (
          <li key={text}>{text}</li>
        ))}
      </ul>
      {!isOnDevice(def) && (
        <>
          <div class={styles.keyField}>
            <TextInput
              label={t('key')}
              type="password"
              autocomplete="off"
              spellcheck={false}
              required={def.needsKey && !now}
              optional={!def.needsKey}
              help={now ? t('keyKept') : def.needsKey ? t('keyHelp') : ''}
              error={isChecked && keyMissing ? t('keyNeeded', { service }) : null}
              value={key}
              onChange={setKey}
            />
            {keyPage && (
              <a href={keyPage} target="_blank" rel="noopener noreferrer">
                {t('keyPage', { service })}
              </a>
            )}
          </div>
          <TextInput
            label={t('model')}
            required
            autocomplete="off"
            autocapitalize="off"
            spellcheck={false}
            help={t('modelHelp', { service })}
            error={isChecked && modelMissing ? t('modelNeeded') : null}
            value={model}
            onChange={setModel}
          />
        </>
      )}
    </FormDialog>
  );
}
