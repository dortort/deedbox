import { effect } from '@preact/signals';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { locale, locales, messages, registryLabel, setLocale } from './messages.ts';

const en = {
  title: 'Files',
  count: { one: '{n} file', other: '{n} files' },
  moved: 'Moved {name} to {place}',
} as const;
const t = messages('files', en);

const loaders = {
  '../features/files/messages.pl.ts': async () => ({
    title: 'Pliki',
    count: { one: '{n} plik', few: '{n} pliki', other: '{n} plików' },
  }),
  '../ui/messages.pl.ts': async () => ({ title: 'not this one' }),
  '../features/files/messages.de.ts': async () => ({ title: 'Dateien' }),
};

afterEach(async () => {
  vi.unstubAllEnvs();
  await setLocale('en');
});

it('puts parameters in and formats numbers', () => {
  expect(t('moved', { name: 'Will.pdf', place: 'Legal' })).toBe('Moved Will.pdf to Legal');
  expect(t('count', { n: 1 })).toBe('1 file');
  expect(t('count', { n: 1200 })).toBe('1,200 files');
});

it('does not read a parameter value as a template', () => {
  expect(t('moved', { name: '{place}', place: '$&' })).toBe('Moved {place} to $&');
});

it('uses the plural forms of the chosen language', async () => {
  await setLocale('pl', loaders);
  expect(t('title')).toBe('Pliki');
  expect([1, 3, 5].map((n) => t('count', { n }))).toEqual(['1 plik', '3 pliki', '5 plików']);
});

it('falls back to English for a missing key', async () => {
  await setLocale('de', loaders);
  expect(t('title')).toBe('Dateien');
  expect(t('count', { n: 2 })).toBe('2 files');
});

it('stays in English when a locale has no messages', async () => {
  await setLocale('xx', loaders);
  expect(locale.value).toBe('en');
});

it('does not take this test for a language, or it ships with the app', async () => {
  await setLocale('test');
  expect(locale.value).toBe('en');
});

it('names each language once', () => {
  expect(locales()).toEqual(['en']);
  expect(locales(loaders)).toEqual(['en', 'de', 'pl']);
  vi.stubEnv('VITE_PSEUDO', 'on');
  expect(locales({})).toEqual(['en', 'en-XA']);
});

it('makes readers run again when the locale changes', async () => {
  const seen: string[] = [];
  const stop = effect(() => void seen.push(t('title')));
  await setLocale('de', loaders);
  stop();
  expect(seen).toEqual(['Files', 'Dateien']);
});

it('refuses two message files under one namespace', () => {
  expect(() => messages('files', { title: 'Other' })).toThrow('files');
  expect(() => messages('files', en)).not.toThrow();
});

describe('the pseudo-locale', () => {
  it('brackets and accents messages and registry labels, not parameters', async () => {
    vi.stubEnv('VITE_PSEUDO', 'on');
    await setLocale('en-XA');
    expect(t('moved', { name: 'Ann', place: 'X' })).toBe('[Móvéd Ann tó X]');
    expect(t('count', { n: 2 })).toBe('[[2] fíléš]');
    expect(registryLabel('Passport')).toBe('[Páššpórt]');
  });

  it('is not offered in a normal build', async () => {
    await setLocale('en-XA');
    expect(t('title')).toBe('Files');
    expect(registryLabel('Passport')).toBe('Passport');
  });
});
