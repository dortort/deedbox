import { beforeEach, describe, expect, it, vi } from 'vitest';
import { randomBytes } from './crypto.ts';
import type { Bytes } from './crypto.ts';
import {
  checkDbx,
  MAX_LOCKED_BYTES,
  newPassphrase,
  openDbx,
  sealDbx,
  tidyPassphrase,
} from './dbx.ts';

const PASSPHRASE = 'K7QM-2XVD-9RTB-4HNC-W3ZE';
const will = { name: 'Last will.pdf', type: 'application/pdf', bytes: randomBytes(5000) };
const problem = (kind: string) => ({ name: 'DbxError', problem: kind });

let sealed: Bytes;
const derive = vi.spyOn(crypto.subtle, 'deriveKey');

beforeEach(async () => {
  sealed ??= await sealDbx(will, PASSPHRASE);
  derive.mockClear();
});

/** The sealed file with some bytes changed. */
function changed(at: number, ...bytes: number[]): Blob {
  const copy = sealed.slice();
  copy.set(bytes, at);
  return new Blob([copy]);
}
const flipped = (at: number) => changed(at, (sealed[at] ?? 0) ^ 1);
const iterations = (count: number) => {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, count);
  return changed(20, ...bytes);
};

describe('a locked file', () => {
  it('opens with its passphrase', async () => {
    expect(await openDbx(new Blob([sealed]), PASSPHRASE)).toEqual(will);
  });

  it('shows neither its name nor its type, and is another one each time', async () => {
    const text = new TextDecoder('latin1').decode(sealed);
    expect(text.startsWith('DBX1')).toBe(true);
    expect(text).not.toMatch(/will|pdf/i);
    const again = await sealDbx(will, PASSPHRASE);
    expect(again.slice(4, 20)).not.toEqual(sealed.slice(4, 20));
    expect(again.slice(24, 36)).not.toEqual(sealed.slice(24, 36));
  });

  it('has the published header', () => {
    expect(new DataView(sealed.buffer).getUint32(20)).toBe(600_000);
    const details = { name: will.name, type: will.type, size: 5000 };
    expect(sealed.length).toBe(36 + 4 + JSON.stringify(details).length + 5000 + 16);
  });

  it.each([
    ['an empty file', { name: 'a', type: '', bytes: new Uint8Array(0) }],
    [
      'a long name',
      { name: `${'Ünïcødé 遺言 '.repeat(2000)}.pdf`, type: 'x/y', bytes: randomBytes(3) },
    ],
  ])('keeps %s', async (_, file) => {
    expect(await openDbx(new Blob([await sealDbx(file, 'p')]), 'p')).toEqual(file);
  });

  it('refuses a wrong passphrase', async () => {
    const wrong = openDbx(new Blob([sealed]), 'K7QM-2XVD-9RTB-4HNC-W3ZF');
    await expect(wrong).rejects.toMatchObject(problem('passphrase'));
  });

  it.each([
    ['the salt', 4],
    ['the iterations', 23],
    ['the IV', 24],
    ['the name', 45],
    ['the content', 3000],
    ['the end', 5100],
  ])('refuses a change to %s', async (_, at) => {
    const opened = openDbx(flipped(at), PASSPHRASE);
    await expect(opened).rejects.toMatchObject(problem('passphrase'));
  });

  it.each([
    [
      'another kind of file',
      () => new Blob(['%PDF-1.7 and so on, for long enough to be one']),
      'not-dbx',
    ],
    ['an empty file', () => new Blob([]), 'not-dbx'],
    ['a newer format', () => flipped(3), 'not-dbx'],
    ['a file that was cut off', () => new Blob([sealed.slice(0, 50)]), 'damaged'],
    ['too few iterations', () => iterations(599_999), 'damaged'],
    ['too many iterations', () => iterations(5_000_001), 'damaged'],
    [
      'a file that is too large',
      () =>
        ({
          size: MAX_LOCKED_BYTES * 2,
          slice: () => new Blob([sealed.slice(0, 36)]),
        }) as unknown as Blob,
      'too-large',
    ],
  ])('refuses %s before it spends time on the passphrase', async (_, file, kind) => {
    await expect(openDbx(file(), PASSPHRASE)).rejects.toMatchObject(problem(kind));
    expect(derive).not.toHaveBeenCalled();
  });

  it('accepts more iterations of a later version', async () => {
    expect((await checkDbx(iterations(5_000_000))).iterations).toBe(5_000_000);
  });

  it('refuses to lock what a phone could not open', async () => {
    const bytes = { length: MAX_LOCKED_BYTES + 1 } as Bytes;
    await expect(sealDbx({ ...will, bytes }, 'p')).rejects.toMatchObject(problem('too-large'));
    expect(derive).not.toHaveBeenCalled();
  });
});

describe('details that do not fit', () => {
  /** Locked with the right passphrase, but not by Deedbox. */
  async function made(length: number, json: string): Promise<Blob> {
    const header = sealed.slice(0, 36);
    const { deriveKey } = await import('./crypto.ts');
    const key = await deriveKey(PASSPHRASE, header.slice(4, 20), 600_000);
    const text = new TextEncoder().encode(json);
    const plain = new Uint8Array(4 + text.length);
    new DataView(plain.buffer).setUint32(0, length);
    plain.set(text, 4);
    const how = { name: 'AES-GCM', iv: header.slice(24, 36), additionalData: header };
    return new Blob([header, await crypto.subtle.encrypt(how, key, plain)]);
  }

  it.each([
    ['a length beyond the end', 4_000_000_000, '{}'],
    ['no JSON', 3, 'abc'],
    ['another size', 32, '{"name":"a","type":"b","size":9}'],
    ['a name that is none', 32, '{"name":123,"type":"b","size":0}'],
  ])('are refused: %s', async (_, length, json) => {
    const opened = openDbx(await made(length, json), PASSPHRASE);
    await expect(opened).rejects.toMatchObject(problem('damaged'));
  });
});

describe('a passphrase', () => {
  it('has 20 signs in groups, none like another', () => {
    const many = Array.from({ length: 50 }, newPassphrase);
    expect(new Set(many).size).toBe(50);
    for (const one of many)
      expect(one).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){4}[0-9A-HJKMNP-TV-Z]{4}$/);
  });

  it.each([
    ['k7qm2xvd9rtb4hncw3ze', PASSPHRASE],
    [' K7QM 2XVD 9RTB 4HNC W3ZE ', PASSPHRASE],
    ['K7QM–2XVD–9RTB–4HNC–W3ZE', PASSPHRASE],
    ['OIL0-0000-0000-0000-000o', '0110-0000-0000-0000-0000'],
    [' too short ', 'too short'],
  ])('is understood as typed: %s', (typed, meant) => {
    expect(tidyPassphrase(typed)).toBe(meant);
  });
});
