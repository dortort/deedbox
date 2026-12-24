import type { VNode } from 'preact';
import { useApp } from '../../app.ts';
import { nameOf } from '../../ai/active.ts';
import { activeProvider } from '../../ai/types.ts';
import { areSuggestionsOn, turnSuggestions } from '../../inbox/extraction.ts';
import { attempt } from '../../shell/attempt.ts';
import { Checkbox } from '../../ui/Checkbox.tsx';
import { t } from './strings.ts';
import styles from './inbox.module.css';

export default function SettingsPanel(): VNode {
  const app = useApp();
  const isOn = areSuggestionsOn(app);
  const provider = activeProvider.value;
  return (
    <div class={styles.settings}>
      <p>{t('settingsHelp')}</p>
      <Checkbox
        label={t('settingsSwitch')}
        help={t('settingsSaved')}
        checked={isOn}
        onChange={(next) =>
          void attempt(async () => {
            await turnSuggestions(app, next);
            if (next)
              app.jobs
                .peek()
                ?.request('inbox-read')
                .catch(() => {});
          }, t('settingsFailed'))
        }
      />
      {isOn && provider && <p>{t('settingsAi', { service: nameOf(provider) })}</p>}
    </div>
  );
}
