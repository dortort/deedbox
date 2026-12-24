import { afterEach, describe, expect, it, vi } from 'vitest';
import { decimalText, exampleNumber, parseDecimal } from './numbers.ts';

afterEach(() => vi.unstubAllGlobals());
const speak = (language: string) => vi.stubGlobal('navigator', { languages: [language] });

describe('parseDecimal', () => {
  it.each([
    ['1,250.50', '1250.50'],
    ['1250.5', '1250.5'],
    ['£1,250', '1250'],
    [' 1 250.5 ', '1250.5'],
    ['.5', '0.5'],
    ['7.', '7'],
    ['-3', '-3'],
    ['−3', '-3'],
    ['+3', '3'],
    ['12,34,567.8', '1234567.8'],
    ['12345678901234567890.12', '12345678901234567890.12'],
  ])('reads %s', (typed, expected) => {
    speak('en-GB');
    expect(parseDecimal(typed)).toBe(expected);
  });

  it.each(['', '.', '-', '1250,50', '1,25', '1.2.3', 'ten', '1e5', '12a'])(
    'refuses %j instead of guessing',
    (typed) => {
      speak('en-GB');
      expect(parseDecimal(typed)).toBeNull();
    },
  );
});

it('follows the separators of the language', async () => {
  const { setLocale } = await import('../i18n/messages.ts');
  await setLocale('de', { './de/messages.de.ts': async () => ({ default: {} }) });
  speak('de-DE');
  expect(parseDecimal('1.250,50')).toBe('1250.50');
  expect(parseDecimal('1250.50')).toBeNull();
  expect(decimalText('1250.50')).toBe('1250,50');
  expect(exampleNumber()).toBe('1.250,50');
  await setLocale('en');
  speak('en-GB');
  expect(decimalText(12.5)).toBe('12.5');
  expect(exampleNumber()).toBe('1,250.50');
});
