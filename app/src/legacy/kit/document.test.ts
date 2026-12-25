import { describe, expect, it } from 'vitest';
import type { PdfBlock } from '../../pdf/doc.ts';
import { kitDoc } from './document.ts';
import type { Kit } from './document.ts';

const kit: Kit = {
  owner: 'Sam Rivers',
  household: 'Rivers household',
  name: 'Cleo Rivers',
  email: 'cleo@example.com',
  hasAccess: false,
  waitMonths: 6,
  isShared: false,
  isLocked: false,
  app: 'https://deedbox.test/app/#/',
  madeAt: '2027-03-01T09:00:00.000Z',
};

const textOf = (block: PdfBlock): string[] => {
  if (block.kind === 'heading') return [block.text];
  if (block.kind === 'paragraph') return [block.runs.map(({ text }) => text).join('')];
  if (block.kind === 'list') {
    return block.items.map((runs) => runs.map(({ text }) => text).join(''));
  }
  return [];
};
const linksIn = (blocks: PdfBlock[]) =>
  blocks.flatMap((block) =>
    block.kind === 'list' ? block.items.flat().flatMap(({ link }) => link ?? []) : [],
  );

/** The page of the owner and the one to hand over. */
function pagesOf(o: Partial<Kit> = {}) {
  const { blocks } = kitDoc({ ...kit, ...o });
  const cut = blocks.findIndex(({ kind }) => kind === 'pageBreak');
  const parts = [blocks.slice(0, cut), blocks.slice(cut + 1)] as const;
  const [owner, person] = parts.map((part) => part.flatMap(textOf).join('\n'));
  return { owner, person, links: linksIn(blocks) };
}

describe('for a household in My Drive', () => {
  it('tells the owner what to set up at Google, and the other how to get the download', () => {
    const { links, owner, person } = pagesOf();
    expect(owner).toContain('For Sam Rivers: what to set up');
    expect(owner).toContain('at myaccount.google.com/inactive. Check that Google waits 6 months');
    expect(owner).toContain('Add Cleo Rivers there, with the address cleo@example.com');
    expect(owner).toContain('Leave the choice to delete your account off');
    expect(owner).toContain('probably not in the download');
    expect(person).toContain('For Cleo Rivers: how to get the documents');
    expect(person).toContain('not been used for 6 months, Google sends you an email');
    expect(person).toContain('within 3 months of the email');
    expect(person).toContain('Look for the folder “Rivers household”');
    expect(person).toContain('Start with the file “Family summary.pdf”');
    expect(person).toContain('household of your own at deedbox.test/app and');
    expect(links).toEqual([
      'https://myaccount.google.com/inactive',
      'https://deedbox.test/app/#/',
      'https://support.google.com/accounts/troubleshooter/6357590',
    ]);
  });

  it('names the choices while nobody has said how long Google waits', () => {
    const { owner, person } = pagesOf({ waitMonths: null });
    expect(owner).toContain('3 months, 6 months, 12 months, or 18 months');
    expect(person).toContain('the time that Sam Rivers has set');
  });

  it('asks for the recovery sheet only when fields are locked', () => {
    const open = pagesOf();
    expect(`${open.owner}${open.person}`).not.toMatch(/recovery sheet|Locked/);
    const { owner, person } = pagesOf({ isLocked: true });
    expect(owner).toContain('Put the recovery sheet with this kit');
    expect(person).toContain('The download has them in encrypted form');
  });
});

describe('for a household in a shared drive', () => {
  it('has other advice, because Google does not release it', () => {
    const { links, owner, person } = pagesOf({ isShared: true, waitMonths: null });
    expect(owner).toContain('Inactive Account Manager does not cover it');
    expect(owner).toContain('give Cleo Rivers Full access to the household');
    expect(owner).toContain('ask its administrator');
    expect(person).toContain('Sign in at drive.google.com with cleo@example.com');
    expect(person).toContain('Start with the file “Family summary.pdf”');
    expect(`${owner}${person}`).not.toMatch(/download|recovery sheet/);
    expect(links).toEqual(['https://deedbox.test/app/#/']);
  });

  it('says what to check once they have access, and how locked fields open', () => {
    const { owner, person } = pagesOf({ isShared: true, hasAccess: true, isLocked: true });
    expect(owner).toContain('Cleo Rivers has access to the household already');
    expect(owner).toContain('Put the recovery sheet with this kit');
    expect(person).toContain('In Deedbox you can unlock them with the recovery sheet');
  });
});
