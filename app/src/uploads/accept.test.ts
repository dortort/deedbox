import { MAX_FILE_BYTES } from '@deedbox/registry/validators.ts';
import { describe, expect, it } from 'vitest';
import { ACCEPT, refusalOf, withType } from './accept.ts';

const file = (name: string, type = '', size = 1) => ({ name, type, size });

describe('refusalOf', () => {
  it.each([
    ['Policy.pdf', 'application/pdf'],
    ['PHOTO.JPG', 'image/jpeg'],
    ['photo.heic', ''],
    ['Letter.docx', ''],
    ['list.csv', 'application/vnd.ms-excel'],
    ['a.b.xlsx', ''],
    ['scan', 'application/pdf'],
  ])('takes %s', (name, type) => {
    expect(refusalOf(file(name, type))).toBeNull();
  });

  it.each([
    ['photos.zip', 'application/zip'],
    ['film.mp4', 'video/mp4'],
    ['setup.exe', ''],
    ['policy.pdf.exe', 'application/pdf'],
    ['page.html', 'text/html'],
    ['drawing.svg', 'image/svg+xml'],
    ['folder', ''],
  ])('refuses %s', (name, type) => {
    expect(refusalOf(file(name, type))).toBe('type');
  });

  it('refuses what is over the limit', () => {
    expect(refusalOf(file('a.pdf', '', MAX_FILE_BYTES))).toBeNull();
    expect(refusalOf(file('a.pdf', '', MAX_FILE_BYTES + 1))).toBe('size');
  });
});

it('offers every accepted ending to a file input', () => {
  expect(ACCEPT.split(',')).toEqual(expect.arrayContaining(['.pdf', '.jpeg', '.heic', '.docx']));
});

it('withType fills in a type that the browser does not know, and nothing else', async () => {
  const unknown = withType(new File(['x'], 'photo.heic', { lastModified: 5 }));
  expect(unknown).toMatchObject({ name: 'photo.heic', type: 'image/heic', lastModified: 5 });
  expect(await unknown.text()).toBe('x');
  const known = new File(['x'], 'list.csv', { type: 'application/vnd.ms-excel' });
  expect(withType(known)).toBe(known);
});
