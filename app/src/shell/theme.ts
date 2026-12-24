export type Theme = 'system' | 'light' | 'dark';

const KEY = 'deedbox.theme';

function isTheme(value: unknown): value is Theme {
  return value === 'system' || value === 'light' || value === 'dark';
}

function show(theme: Theme): void {
  if (theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}

/** Before the first paint, so it cannot wait for the preferences in Drive. */
export function applyStoredTheme(): void {
  const stored = localStorage.getItem(KEY);
  if (isTheme(stored)) show(stored);
}

/** Anything that is not a theme counts as 'system'. */
export function setTheme(value: unknown): void {
  const theme = isTheme(value) ? value : 'system';
  localStorage.setItem(KEY, theme);
  show(theme);
}
