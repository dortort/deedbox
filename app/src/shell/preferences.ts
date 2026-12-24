import { computed, effect, untracked } from '@preact/signals';
import type { App } from '../app.ts';
import { setLocale } from '../i18n/messages.ts';
import type { PrefsDoc } from '../vault/formats.ts';
import { setTheme } from './theme.ts';

/** Applies the theme and language this person chose, on whichever device they chose them. */
export function followPreferences(app: App): () => void {
  const status = computed(() => app.auth.state.value.status);
  const memberId = computed(() => {
    const state = app.auth.state.value;
    return state.status === 'signed-out' ? null : state.account.memberId;
  });
  return effect(() => {
    if (memberId.value === null) return;
    const prefs = untracked(() => app.private.doc<PrefsDoc>('prefs.json'));
    const stopLoading = effect(() => {
      // Without preferences the app keeps what this device remembers.
      if (status.value === 'active') untracked(() => void prefs.load().catch(() => {}));
    });
    const theme = computed(() => prefs.value.value?.ui?.theme?.v);
    const locale = computed(() => prefs.value.value?.ui?.locale?.v);
    const stopTheme = effect(() => {
      if (theme.value !== undefined) setTheme(theme.value);
    });
    const stopLocale = effect(() => {
      if (typeof locale.value === 'string') void setLocale(locale.value);
    });
    return () => {
      stopLoading();
      stopTheme();
      stopLocale();
    };
  });
}
