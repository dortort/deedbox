import type { FieldDef } from '@deedbox/registry';
import { coverValue, createCovers } from '../../ask/cover.ts';
import type { Cover } from '../../ask/cover.ts';
import { HIDDEN } from '../../ask/hidden.ts';
import { valueText } from '../../forms/values.ts';
import type { PdfRun } from '../../pdf/doc.ts';
import { openSealed, readAccountNumber, readField } from '../../vault/fieldLock.ts';
import type { FieldRead } from '../../vault/fieldLock.ts';
import type { FieldValue } from '../../vault/formats.ts';
import type { Page, VaultFile } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { t } from './strings.ts';

export interface Contents {
  /** Whether sensitive details are printed. Without them, their copies in other texts go too. */
  sensitive: boolean;
  /** Prints whatever belongs behind the lock of the household as "Locked", also while it is open. */
  keepLocked: boolean;
}

type Words = Pick<Cover, 'name' | 'prose' | 'contact'>;

/** Every value and text of the household, as the summary may show it. */
export interface Texts {
  field(page: Page, def: FieldDef): PdfRun[];
  /** One text out of a value that is not sensitive itself, but may repeat one that is. */
  part(page: Page, def: FieldDef, text: string): string;
  accountNumber(page: Page, accountId: string): PdfRun[];
  ofPage(page: Page | undefined): Words;
  ofFile(file: VaultFile): Words;
  /** Whether any detail came out as "Locked". */
  hasLocked(): boolean;
}

const same = (text: string) => text;
const plain: Words = { name: same, prose: same, contact: same };
const readable = (text: string) => text.replaceAll(HIDDEN, t('leftOutText'));

const translated = ({ contact, name, prose }: Words): Words => ({
  name: (text) => readable(name(text)),
  prose: (text) => readable(prose(text)),
  contact: (text) => readable(contact(text)),
});

/** Opens what is sealed first, as far as this device can. */
export async function createTexts(v: OpenVault, o: Contents): Promise<Texts> {
  const covers = o.sensitive ? null : createCovers(v);
  if (covers) await covers.prepare();
  else await Promise.all([...v.model.pages.peek().values()].map(openSealed));
  const staysLocked = o.keepLocked && v.model.locked.peek();
  let locked = false;

  function secret<T>(read: FieldRead<T>, textOf: (value: T) => string): PdfRun[] {
    if (read.state === 'empty') return [];
    if (!o.sensitive) return [{ text: t('leftOut'), italic: true }];
    if (read.state === 'locked' || staysLocked) {
      locked = true;
      return [{ text: t('locked'), italic: true }];
    }
    return [{ text: `${textOf(read.v)} ` }, { text: `(${t('flag')})`, italic: true }];
  }

  const ofPage = (page: Page | undefined) => (covers ? translated(covers.ofPage(page)) : plain);
  const part = (page: Page, def: FieldDef, text: string) =>
    covers ? readable(coverValue(covers.ofPage(page), def, text)) : text;
  return {
    ofPage,
    part,
    ofFile: (file) => (covers ? translated(covers.ofFile(file)) : plain),
    accountNumber: (page, id) => secret(readAccountNumber(page, id), (number) => number),
    field(page, def) {
      const read: FieldRead<FieldValue> = readField(page, def.key);
      if (def.sensitive) return secret(read, (value) => valueText(def, value));
      if (read.state !== 'value') return [];
      return [{ text: part(page, def, valueText(def, read.v)) }];
    },
    hasLocked: () => locked,
  };
}
