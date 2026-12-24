import { expect, it } from 'vitest';
import { findNames, hashName } from './check-names.ts';

const banned = new Set([hashName('Zebra Vault'), hashName('Quokka')]);

it.each([
  'Try Zebra Vault today',
  'zebra vault',
  'ZebraVault',
  'const zebraVaultCount = 1;',
  'zebra-vault',
  'zebra\nvault',
  'ZEBRA_VAULT',
  'the Quokka',
])('finds the name in %j', (text) => {
  expect(findNames(text, banned)).toEqual([1]);
});

it.each(['a zebra in a vault', 'vault zebra', 'quokkas'])('leaves %j alone', (text) => {
  expect(findNames(text, banned)).toEqual([]);
});

it('names the line', () => {
  expect(findNames('one\ntwo\nQuokka', banned)).toEqual([3]);
});
