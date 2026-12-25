import { expect, it } from 'vitest';
import { CodeError, GROUPS, groupsOf, isGroup, newCode, readCode } from './fieldLockCode.ts';

const problem = (kind: string) => ({ name: 'CodeError', problem: kind });

it('a code has 160 bits and is printed in groups that can be told apart', async () => {
  const code = await newCode();
  expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){8}[0-9A-HJKMNP-TV-Z]{4}$/);
  expect(groupsOf(code)).toHaveLength(GROUPS);
  expect(await readCode(code)).toHaveLength(20);
  expect(await newCode()).not.toBe(code);
});

it('reads what was typed carelessly from the sheet', async () => {
  // The first code whose signs include those that people mix up.
  let code = await newCode();
  while (!code.includes('0') || !code.includes('1')) code = await newCode();
  const secret = await readCode(code);
  const typed = code.toLowerCase().replaceAll('0', 'o').replaceAll('1', 'l');
  expect(await readCode(` ${typed.replaceAll('-', ' ')}\n`)).toEqual(secret);
  expect(await readCode(typed.replaceAll('-', '–'))).toEqual(secret);
});

it('tells a slip of the finger from the wrong code', async () => {
  const code = await newCode();
  const other = (sign: string) => (sign === '7' ? '8' : '7');
  for (const at of [0, 12, code.length - 1]) {
    const slipped = code.slice(0, at) + other(code[at] ?? '') + code.slice(at + 1);
    await expect(readCode(slipped)).rejects.toMatchObject(problem('mistyped'));
  }
  const [first, second, ...rest] = groupsOf(code);
  const swapped = [second, first, ...rest].join('-');
  await expect(readCode(swapped)).rejects.toMatchObject(problem('mistyped'));
  await expect(readCode(code.replace(/^./, 'U'))).rejects.toMatchObject(problem('mistyped'));
  await expect(readCode(code.slice(0, -5))).rejects.toMatchObject(problem('length'));
  await expect(readCode('')).rejects.toBeInstanceOf(CodeError);
});

it('compares one group', async () => {
  const code = await newCode();
  const [, , third = ''] = groupsOf(code);
  expect(isGroup(code, 2, ` ${third.toLowerCase()} `)).toBe(true);
  expect(isGroup(code, 2, third.slice(1))).toBe(false);
  expect(isGroup(code, 2, '')).toBe(false);
});
