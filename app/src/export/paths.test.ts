import { describe, expect, it } from 'vitest';
import { createPaths } from './paths.ts';

const fileName = (name: string) => createPaths().file('', name, 'Unnamed');

describe('a name', () => {
  it.each([
    ['Policy 2027.pdf', 'Policy 2027.pdf'],
    ['Home / flood\u00a0 2', 'Home flood 2'],
    ['../../etc/passwd', '.. .. etc passwd'],
    [String.raw`..\x.exe`, '.. x.exe'],
    ['Invoice 3/2027.pdf', 'Invoice 3 2027.pdf'],
    ['', 'Unnamed'],
    ['..', 'Unnamed'],
    ['Will. ', 'Will'],
    ['Con', '_Con'],
    ['nul.tar.gz', '_nul.tar.gz'],
    ['COM1.txt', '_COM1.txt'],
    ['Contacts.pdf', 'Contacts.pdf'],
    ['Cafe\u0301.pdf', 'Caf\u00e9.pdf'],
  ])('%j becomes %j', (name, clean) => {
    expect(fileName(name)).toBe(clean);
  });

  it('that is too long keeps its ending, and no character is cut in two', () => {
    const long = fileName(`${'保険証券'.repeat(60)}.pdf`);
    expect(long).toMatch(/^[保険証券]+\.pdf$/);
    expect(new TextEncoder().encode(long).length).toBeLessThanOrEqual(180);
    expect(fileName(`${'x'.repeat(178)} . y`)).toBe('x'.repeat(178));
  });
});

describe('what is side by side', () => {
  it('has names that differ on systems that ignore capitals and accents of two parts', () => {
    const paths = createPaths();
    const add = (name: string) => paths.file('Home', name, 'Unnamed');
    expect([add('Scan.pdf'), add('scan.PDF'), add('Scan.pdf'), add('Scan (2).pdf')]).toEqual([
      'Home/Scan.pdf',
      'Home/scan (2).PDF',
      'Home/Scan (3).pdf',
      'Home/Scan (2) (2).pdf',
    ]);
    expect([add('é'), add('e\u0301')]).toEqual(['Home/é', 'Home/é (2)']);
  });

  it('is told apart also when one is a folder', () => {
    const paths = createPaths();
    expect(paths.file('Home', 'Papers', 'Unnamed')).toBe('Home/Papers');
    expect(paths.folder('Home', 'papers', 'Unnamed')).toBe('Home/papers (2)');
  });

  it('may have the name of something in another folder', () => {
    const paths = createPaths();
    const home = paths.folder('Insurance', 'Home', 'Unnamed');
    const other = paths.folder('Insurance', 'Home', 'Unnamed');
    expect([home, other]).toEqual(['Insurance/Home', 'Insurance/Home (2)']);
    expect(paths.file(home, 'a.pdf', 'Unnamed')).toBe('Insurance/Home/a.pdf');
    expect(paths.file(other, 'a.pdf', 'Unnamed')).toBe('Insurance/Home (2)/a.pdf');
  });

  it('stays apart when only what was cut off differs', () => {
    const paths = createPaths();
    const names = ['1', '2'].map((n) => paths.file('', `${'x'.repeat(300)}${n}.pdf`, 'Unnamed'));
    expect(new Set(names).size).toBe(2);
  });

  it('does not take a dot in the name of a folder for an ending', () => {
    const paths = createPaths();
    paths.folder('', 'St. Mary', 'Unnamed');
    expect(paths.folder('', 'St. Mary', 'Unnamed')).toBe('St. Mary (2)');
  });
});
