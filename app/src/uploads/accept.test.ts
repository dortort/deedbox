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

it.each([
  ['photo.heic', '', 'image/heic'],
  ['list.csv', 'application/vnd.ms-excel', 'text/csv'],
  ['Statement.pdf', 'text/html', 'application/pdf'],
])('withType goes by the name: %s of type "%s" is %s', async (name, type, mime) => {
  const typed = withType(new File(['x'], name, { type, lastModified: 5 }));
  expect(typed).toMatchObject({ name, type: mime, lastModified: 5 });
  expect(await typed.text()).toBe('x');
});

it('withType leaves a file alone whose type is right, or that says nothing by its name', () => {
  for (const name of ['Policy.pdf', 'Policy']) {
    const known = new File(['x'], name, { type: 'application/pdf' });
    expect(withType(known)).toBe(known);
  }
});
