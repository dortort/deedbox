import { describe, expect, it } from 'vitest';
import { addressOf, isWanted, normaliseRule } from './match.ts';
import type { SenderList } from './match.ts';

const ACCOUNT = 'sam.rivers@gmail.com';
const ALIAS = 'sam.rivers+deedbox-k7m2q9ab@gmail.com';

const wanted = (list: SenderList, from: string, headers: Record<string, string> = {}) =>
  isWanted(
    {
      headers: Object.entries({ From: from, To: ACCOUNT, ...headers }).map(([name, value]) => ({
        name,
        value,
      })),
    },
    { list, account: ACCOUNT, alias: ALIAS },
  );
const allow = (...senders: string[]): SenderList => ({ mode: 'allow', senders });
const block = (...senders: string[]): SenderList => ({ mode: 'block', senders });

describe('normaliseRule', () => {
  it.each([
    [' Bills@Water.Example ', 'bills@water.example'],
    ['water.example', 'water.example'],
    ['@water.example', 'water.example'],
    ['*@water.example', 'water.example'],
    ['*.water.example', '*.water.example'],
    ['*@*.water.example', '*.water.example'],
    ['bücher.example', 'xn--bcher-kva.example'],
    ['Sam.Rivers@gmail.com', 'sam.rivers@gmail.com'],
  ])('reads %s', (text, rule) => {
    expect(normaliseRule(text)).toBe(rule);
    expect(normaliseRule(rule)).toBe(rule);
  });

  it.each([
    '',
    'water',
    '*.com',
    '*',
    'bills@',
    '@',
    'a b@water.example',
    'water.example OR from:bank.example',
    'water.example} has:attachment {',
    '"water.example"',
    'water.example/path',
    'water.example:8443',
    'user:word@water.example',
    '192.168.0.1',
    'water..example',
    '-water.example',
    'Water <bills@water.example>',
  ])('refuses %j', (text) => {
    expect(normaliseRule(text)).toBeNull();
  });
});

it('addressOf ignores dots for Gmail only', () => {
  expect(addressOf('Sam.Rivers+tax@googlemail.com')).toBe('samrivers+tax@gmail.com');
  expect(addressOf('Sam.Rivers@water.example')).toBe('sam.rivers@water.example');
});

describe('isWanted', () => {
  it('takes an address, a domain, or a domain with everything below it', () => {
    const address = allow('bills@water.example');
    expect(wanted(address, 'Water Works <Bills@Water.Example>')).toBe(true);
    expect(wanted(address, 'my-bills@water.example')).toBe(false);
    expect(wanted(address, 'bills@water.example.evil.example')).toBe(false);

    const domain = allow('water.example');
    expect(wanted(domain, 'anybody@water.example')).toBe(true);
    expect(wanted(domain, 'bills@mail.water.example')).toBe(false);
    expect(wanted(domain, 'bills@notwater.example')).toBe(false);

    const wild = allow('*.water.example');
    expect(wanted(wild, 'bills@water.example')).toBe(true);
    expect(wanted(wild, 'bills@a.b.water.example')).toBe(true);
    expect(wanted(wild, 'bills@notwater.example')).toBe(false);
  });

  it('knows a Gmail address in every spelling', () => {
    const list = allow('ann.lake@gmail.com');
    expect(wanted(list, 'annlake@gmail.com')).toBe(true);
    expect(wanted(list, 'A.n.n.Lake@googlemail.com')).toBe(true);
    expect(wanted(list, 'annlake2@gmail.com')).toBe(false);
    expect(wanted(allow('googlemail.com'), 'ann@gmail.com')).toBe(true);
    expect(wanted(allow('ann.lake@water.example'), 'annlake@water.example')).toBe(false);
  });

  it('is not fooled by what the sender writes beside the address', () => {
    const list = allow('water.example');
    expect(wanted(list, '"bills@water.example" <x@evil.example>')).toBe(false);
    expect(wanted(list, 'bills@water.example <x@evil.example>')).toBe(false);
    expect(wanted(list, 'x@evil.example (bills@water.example)')).toBe(false);
    expect(wanted(list, '"Bills, \\"Water\\" <x@evil.example>" <bills@water.example>')).toBe(true);
    expect(wanted(list, 'bills@water.example, x@evil.example')).toBe(false);
    expect(wanted(list, '')).toBe(false);
  });

  it('takes everybody but those on a block list, and not the mail of the person', () => {
    const list = block('*.shop.example');
    expect(wanted(list, 'bills@water.example')).toBe(true);
    expect(wanted(list, 'news@mail.shop.example')).toBe(false);
    expect(wanted(list, 'samrivers@gmail.com')).toBe(false);
    expect(wanted(allow('sam.rivers@gmail.com'), 'samrivers@gmail.com')).toBe(true);
  });

  it.each(['To', 'Cc', 'Delivered-To', 'X-Original-To'])(
    'takes mail to the email-in address, seen in %s',
    (header) => {
      const to = { [header]: 'Ann <ann@x.example>, SamRivers+Deedbox-k7m2q9ab@gmail.com' };
      expect(wanted(allow(), 'scanner@office.example', to)).toBe(true);
      expect(wanted(block(), ACCOUNT, to)).toBe(true);
      // A block wins.
      expect(wanted(block('office.example'), 'scanner@office.example', to)).toBe(false);
      const old = { [header]: 'sam.rivers+deedbox-old@gmail.com' };
      expect(wanted(allow(), 'scanner@office.example', old)).toBe(false);
    },
  );
});
