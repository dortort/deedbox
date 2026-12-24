import { describe, expect, it } from 'vitest';
import { changeTags, readTags, recordTags, tagQuery, writeTags } from './tags.ts';

const file = { kind: 'file', vault: 'v1', id: 'p1', status: 'filed' } as const;

describe('writeTags', () => {
  it('uses the names on Drive and leaves out what is not set', () => {
    expect(writeTags(file)).toEqual({
      'vf.kind': 'file',
      'vf.vault': 'v1',
      'vf.id': 'p1',
      'vf.status': 'filed',
    });
  });

  it('counts key and value together, in UTF-8 bytes', () => {
    const tags = { kind: 'file', vault: 'v1' } as const;
    expect(writeTags({ ...tags, msg: 'x'.repeat(118) })['vf.msg']).toHaveLength(118);
    expect(() => writeTags({ ...tags, msg: 'x'.repeat(119) })).toThrow(RangeError);
    expect(writeTags({ ...tags, msg: '\u00e9'.repeat(59) })['vf.msg']).toHaveLength(59);
    expect(() => writeTags({ ...tags, msg: '\u00e9'.repeat(60) })).toThrow(RangeError);
  });
});

describe('readTags', () => {
  it('reads back what was written, next to tags it does not know', () => {
    expect(readTags({ ...writeTags(file), other: 'x' })).toEqual(file);
    const summary = { kind: 'file', vault: 'v1', src: 'summary', hash: 'a-b_1' } as const;
    expect(readTags(writeTags(summary))).toEqual(summary);
  });

  it('is null for an item that is not of a household', () => {
    expect(readTags(undefined)).toBeNull();
    expect(readTags({ 'vf.kind': 'file' })).toBeNull();
    expect(readTags({ 'vf.vault': 'v1' })).toBeNull();
  });
});

describe('changeTags', () => {
  it('sets, replaces and removes, and leaves other tags alone', () => {
    const has = { ...writeTags({ ...file, cat: 'family' }), other: 'x' };
    const inbox = { kind: 'file', vault: 'v1', status: 'inbox', src: 'scan' } as const;
    expect(changeTags(has, inbox)).toEqual({
      'vf.id': null,
      'vf.cat': null,
      'vf.status': 'inbox',
      'vf.src': 'scan',
    });
    expect(changeTags({ ...writeTags(file), other: 'x' }, file)).toBeNull();
    expect(changeTags(undefined, { kind: 'file', vault: 'v1' })).toEqual({
      'vf.kind': 'file',
      'vf.vault': 'v1',
    });
  });
});

it('the tags of a record follow from its content', () => {
  const type = { v: 'family.pet', t: '', by: '' };
  const tags = { kind: 'record', vault: 'v1', id: 'p1', type: 'family.pet', cat: 'family' };
  expect(recordTags({ id: 'p1', type }, 'v1')).toEqual(tags);
  const unknown = { ...type, v: 'health.record' };
  expect(recordTags({ id: 'p1', type: unknown }, 'v1')).not.toHaveProperty('cat');
});

it('a query asks for every tag and escapes its value', () => {
  expect(tagQuery({ kind: 'page', id: "a'b\\c" })).toBe(
    "appProperties has { key='vf.kind' and value='page' } and " +
      String.raw`appProperties has { key='vf.id' and value='a\'b\\c' }`,
  );
});
