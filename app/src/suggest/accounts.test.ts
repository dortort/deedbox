import { describe, expect, it } from 'vitest';
import type { FieldRead } from '../vault/fieldLock.ts';
import { accountNumberOn, matchAccount, serviceOn } from './accounts.ts';
import type { KnownAccount } from './accounts.ts';

const numberOn = (text: string, dates: readonly number[] = []) =>
  accountNumberOn(text, dates)?.value ?? null;

describe('the number of an account', () => {
  it.each([
    ['Account number: 99 1234 5678\nAmount due 48.20', '99 1234 5678'],
    ['Your account no. 850-012-3456', '850-012-3456'],
    ['ACCOUNT NUMBER\nA-1002291', 'A-1002291'],
    ['Acct # 7731902', '7731902'],
    ['Billing period 1 to 31 January  Customer 100-22-918', '100-22-918'],
    ['Customer reference KE/204417', 'KE/204417'],
    // The surer label counts, wherever it stands.
    ['Customer number 55501\nAccount number 99 1234', '99 1234'],
  ])('is read from %j', (text, expected) => {
    expect(numberOn(text)).toBe(expected);
  });

  it.each([
    'Your account is in credit',
    'Account number ending in 4417',
    'Account number XXXX 4417',
    'Customer 1 of 3',
    'Discount number 99 1234',
    // Where the company wants its money, which is on every other bill.
    'Pay Kent Energy by bank transfer. Sort code 20-00-00  Account number 12345678',
    'Account number 12345678\nIBAN GB29 NWBK 6016 1331 9268 19',
  ])('is not read from %j', (text) => {
    expect(numberOn(text)).toBeNull();
  });

  it('ends where a date begins', () => {
    const text = 'Account number 99 1234 12 May 2027';
    expect(numberOn(text, [text.indexOf('12 May')])).toBe('99 1234');
    expect(numberOn('Account 12 May 2027', [8])).toBeNull();
  });

  it.each([
    ['Account number 99 1234 5678 48.20', '99 1234 5678'],
    ['Account number 99 1234 5678 51.10 due 1 June', '99 1234 5678'],
    ['Account 99 1234 5678 1,048.20', '99 1234 5678'],
    ['Account 99 1234 5678 1.048,20 EUR', '99 1234 5678'],
    ['Account 99 1234 5678 GBP48.20', '99 1234 5678'],
    ['Customer number 1048.20', null],
    ['Account number 850.012.34.56', '850.012.34.56'],
    ['Account number 99 12.34-56', '99 12.34-56'],
  ])('ends where an amount begins: %j', (text, expected) => {
    expect(numberOn(text)).toBe(expected);
  });

  it('is looked for in a long run of digits without delay', () => {
    expect(numberOn(`Account 1 ${'1'.repeat(100_000)}é`)).toBeNull();
  });
});

it.each([
  ['Fast Fiber  Internet 500 Mbps and home phone', 'Internet'],
  ['Electricity used 240 kWh. Electricity charge 61.20', 'Electricity'],
  ['Gas used, electricity used', 'Gas and electricity'],
  // The name of the company says nothing about the service.
  ['British Gas\nElectricity bill', 'Electricity'],
  ['Thames Water\nWater supply and sewerage', 'Water'],
  ['Thank you for your order', undefined],
])('the service of %j is %j', (text, expected) => {
  expect(serviceOn(text)?.value).toBe(expected);
});

const EMPTY: FieldRead<string> = { state: 'empty' };
const LOCKED: FieldRead<string> = { state: 'locked' };
const holds = (v: string): FieldRead<string> => ({ state: 'value', v });
const account = (id: string, number: FieldRead<string>, serviceType = '', name = id) =>
  ({ id, name, serviceType, folderId: null, notes: '', number }) satisfies KnownAccount;

describe('the account of a bill', () => {
  const power = account('power', holds('99 1234'), 'Electricity');
  const cabin = account('cabin', holds('99 5678'), 'Electricity');
  const web = account('web', EMPTY, 'Broadband');

  it.each([
    ['that has its number, however it is spelt', [power, cabin], '99-5678', null, { id: 'cabin' }],
    ['that has its number, for whatever service', [power, web], '991234', 'Gas', { id: 'power' }],
    ['for its service that has no number yet', [power, web], '77001', 'Internet', { id: 'web' }],
    ['for its service, when it has no number', [power, web], null, 'internet', { id: 'web' }],
    [
      'with the service in its name',
      [account('a', EMPTY, '', 'Power at home, electricity')],
      '55501',
      'Electricity',
      { id: 'a' },
    ],
    ['is a new one with another number', [power], '99 5678', 'Electricity', 'new'],
    ['is a new one for another service', [power], null, 'Water', 'new'],
    ['is a new one when there is none', [], '99 1234', null, 'new'],
    ['is open between two for the same service', [power, cabin], null, 'Electricity', 'unsure'],
    ['is open while a number is locked', [account('a', LOCKED)], '99 1234', null, 'unsure'],
    ['is open when only one without a number could be it', [web], '99 1234', null, 'unsure'],
  ] as const)('%s', (_, accounts, number, service, expected) => {
    expect(matchAccount(accounts, { number, service })).toEqual(expected);
  });

  it('is told by the service when two have one number', () => {
    const gas = account('gas', holds('99 1234'), 'Gas');
    const said = { number: '99 1234', service: 'Gas' };
    expect(matchAccount([power, gas], said)).toEqual({ id: 'gas' });
    expect(matchAccount([power, gas], { ...said, service: null })).toBe('unsure');
  });
});
