import { parseSearch } from '@deedbox/fake-google/gmail.ts';
import { describe, expect, it } from 'vitest';
import { searchFor } from './query.ts';

const alias = 'sam+deedbox-k7m2q9ab@gmail.com';
const base = { after: 1_800_000_000_999, before: null, alias };
const TO_ALIAS = `to:${alias} deliveredto:${alias}`;
const allow = (...senders: string[]) => searchFor({ ...base, list: { mode: 'allow', senders } });

describe('searchFor', () => {
  it('asks for senders or the email-in address, by the second', () => {
    expect(allow('bills@water.example', 'bank.example', '*.tax.example')).toBe(
      `has:attachment filename:pdf after:1800000000 {${TO_ALIAS} from:bills@water.example from:bank.example from:tax.example}`,
    );
    expect(allow()).toBe(`has:attachment filename:pdf after:1800000000 {${TO_ALIAS}}`);
  });

  it('leaves blocks to the browser, and ends where the period does', () => {
    const list = { mode: 'block' as const, senders: ['shop.example'] };
    expect(searchFor({ ...base, before: 1_900_000_000_000, list })).toBe(
      'has:attachment filename:pdf after:1800000000 before:1900000000',
    );
  });

  it('looks for a Gmail address by its domain, because its dots may differ', () => {
    expect(allow('ann.lake@gmail.com', 'bob@googlemail.com')).toContain(
      `{${TO_ALIAS} from:gmail.com from:googlemail.com}`,
    );
  });

  it('asks for everybody rather than for a part of a long list', () => {
    const senders = Array.from({ length: 200 }, (_, i) => `sender-number-${i}@company.example`);
    expect(allow(...senders)).toBe('has:attachment filename:pdf after:1800000000');
  });

  it.each([
    'x} OR {from:evil.example',
    'water.example has:nothing',
    '"water.example" -filename:pdf',
    'water.example) in:anywhere (',
    'from:water.example',
  ])('no rule can add words of its own: %s', (rule) => {
    expect(allow(rule)).toBe(allow());
  });

  it('looks for an address with unusual signs by its domain', () => {
    const rule = 'o{r}"x"|y@water.example';
    expect(allow(rule)).toBe(allow());
    expect(allow('{in}@water.example')).toContain(' from:water.example}');
  });

  it('is a search that Gmail understands', () => {
    const matches = parseSearch(allow('bills@water.example'));
    const mail = (from: string, to = 'sam@gmail.com') => ({
      id: '1',
      from,
      to,
      subject: '',
      date: '2028-01-01T00:00:00Z',
      attachments: [{ filename: 'a.pdf', mimeType: 'application/pdf', data: new Uint8Array() }],
    });
    expect(matches(mail('bills@water.example'), '')).toBe(true);
    expect(matches(mail('x@y.example', alias), '')).toBe(true);
    expect(matches(mail('x@y.example'), '')).toBe(false);
  });
});
