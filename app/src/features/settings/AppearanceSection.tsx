import type { VNode } from 'preact';
import { useApp } from '../../app.ts';
import { locale, locales, registryLabel } from '../../i18n/messages.ts';
import { toast } from '../../shell/toasts.tsx';
import { Select } from '../../ui/Select.tsx';
import type { PrefsDoc } from '../../vault/formats.ts';
import { t } from './strings.ts';
import styles from './Settings.module.css';

/** Each language by its own name, so that nobody has to read the current one to leave it. */
function nameOf(tag: string): string {
  return registryLabel(new Intl.DisplayNames(tag, { type: 'language' }).of(tag) ?? tag);
}

export default function AppearanceSection(): VNode {
  const prefs = useApp().private.doc<PrefsDoc>('prefs.json');
  const theme = prefs.value.value?.ui?.['theme']?.v;
  // The shell follows the preference, so nothing else has to be told.
  const choose = (key: 'theme' | 'locale', value: string) =>
    prefs
      .edit((e) => e.set(['ui', key], value))
      .catch((error: unknown) => {
        console.warn(error);
        toast(t('themeFailed'));
      });
  const all = locales();
  return (
    <div class={styles.fields}>
      <Select
        label={t('theme')}
        required
        value={theme === 'light' || theme === 'dark' ? theme : 'system'}
        options={[
          { value: 'system', label: t('system') },
          { value: 'light', label: t('light') },
          { value: 'dark', label: t('dark') },
        ]}
        onChange={(value) => void choose('theme', value)}
      />
      {all.length > 1 && (
        <Select
          label={t('language')}
          required
          value={locale.value}
          options={all.map((tag) => ({ value: tag, label: nameOf(tag) }))}
          onChange={(value) => void choose('locale', value)}
        />
      )}
    </div>
  );
}
