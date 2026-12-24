import { expect, it } from 'vitest';
import { isApplePhoneOrTablet } from './install.ts';

const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15';
const PIXEL = 'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 Chrome/143.0 Mobile';

it.each([
  ['an iPhone', IPHONE, 5, true],
  ['an iPad, which calls itself a Mac', MAC, 5, true],
  ['a Mac', MAC, 0, false],
  ['an Android phone', PIXEL, 5, false],
])('knows %s', (_, userAgent, maxTouchPoints, expected) => {
  expect(isApplePhoneOrTablet({ userAgent, maxTouchPoints })).toBe(expected);
});
