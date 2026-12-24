import { extractionsOf } from '../inbox/extraction.ts';
import { LEFT_OUT, openField } from '../inbox/plan.ts';
import type { Field } from '../inbox/plan.ts';
import { isNeverSent } from '../suggest/secrets.ts';
import type { FieldDef } from '@deedbox/registry';
import { live } from '../sync/registers.ts';
import { openSealed } from '../vault/fieldLock.ts';
import type { Page, VaultFile } from '../vault/model.ts';
import type { OpenVault } from '../vault/open.ts';
import { HIDDEN, hideLong, hideNumbers, hiderOf, isDistinct, secretsOf } from './hidden.ts';

export interface Cover {
  /** For a name or another short text, of which something should be left. */
  name(text: string): string;
  /** For what people and companies have written: a note, a summary or a page of a document. */
  prose(text: string): string;
  /** For a phone number or an address, which has long numbers of its own. */
  contact(text: string): string;
  /** Whether nothing of it may be shown, as it is about passwords or codes, or a Family summary. */
  isSecret: boolean;
  /** Whether some sensitive values are locked, so that copies of them cannot be found. */
  isLocked: boolean;
}

export interface Covers {
  /** Call it before each result, as the household can change and be locked at any time. */
  prepare(): Promise<void>;
  ofPage(page: Page | undefined): Cover;
  ofFile(file: VaultFile): Cover;
}

interface Known {
  secrets: string[];
  isLocked: boolean;
}

const textsOf = ({ value }: Field) =>
  [value].flat().filter((one): one is string => typeof one === 'string');

function coverWith(
  known: readonly Known[],
  hideElsewhere: (text: string) => string,
  isSecret: boolean,
): Cover {
  const hide = hiderOf(known.flatMap((one) => one.secrets));
  const isLocked = known.some((one) => one.isLocked);
  const covered = (text: string) => hideElsewhere(hide(hideNumbers(text)));
  return {
    name: (text) => (isLocked ? hideLong(covered(text)) : covered(text)),
    prose: (text) => (text && (isSecret || isLocked) ? HIDDEN : covered(text)),
    contact: covered,
    isSecret,
    isLocked,
  };
}

const TYPED = new Set<FieldDef['kind']>(['text', 'multiline', 'list', 'url']);
const CONTACT = new Set<FieldDef['kind']>(['phone', 'email', 'address']);

/** A value that is not sensitive itself, but may repeat one that is. */
export function coverValue(cover: Cover, { kind }: FieldDef, text: string): string {
  if (TYPED.has(kind)) return cover.name(text);
  return CONTACT.has(kind) ? cover.contact(text) : hideNumbers(text);
}

/**
 * The sensitive values that the texts about a record or a file may repeat. For a file these are
 * the ones of every record it belongs to, and those somebody has yet to file with it. Values that
 * can be told from other words count everywhere.
 */
export function createCovers(v: OpenVault): Covers {
  const { model } = v;
  let locked = new Set<string>();
  let linked = new Map<string, Page[]>();
  let waiting = new Map<string, Known>();
  let hideElsewhere = hiderOf([]);
  const opened = new Map<string, Promise<Field | null>>();

  const open = (fileId: string, field: Field) => {
    if (!field.e) return Promise.resolve(field);
    const { c } = field.e;
    let opening = opened.get(c);
    if (!opening) opened.set(c, (opening = openField(fileId, field)));
    return opening;
  };

  async function suggested(fileId: string, given: readonly Field[]): Promise<Known> {
    const fields = await Promise.all(
      given.filter(({ sensitive }) => sensitive).map((field) => open(fileId, field)),
    );
    return {
      secrets: fields.flatMap((field) => (field ? textsOf(field) : [])),
      isLocked: fields.some((field) => field === null || field.warning === LEFT_OUT),
    };
  }

  const ofPages = (pages: readonly Page[]) =>
    pages.map((page) => ({ secrets: secretsOf(page), isLocked: locked.has(page.id) }));

  return {
    async prepare() {
      const pages = [...model.pages.peek().values()];
      const isOpen = await Promise.all(pages.map(openSealed));
      locked = new Set(pages.filter((_, i) => !isOpen[i]).map(({ id }) => id));
      hideElsewhere = hiderOf(pages.flatMap((page) => secretsOf(page)).filter(isDistinct));
      linked = new Map();
      for (const page of pages) {
        for (const fileId of Object.keys(live(page.doc.files))) {
          linked.set(fileId, [...(linked.get(fileId) ?? []), page]);
        }
      }
      const extractions = [...extractionsOf(v)].map(async ([fileId, { doc }]) => {
        const fields = [...(doc.suggestion?.v?.fields ?? []), ...(doc.accepted?.v?.fields ?? [])];
        return [fileId, await suggested(fileId, fields)] as const;
      });
      waiting = new Map(await Promise.all(extractions));
    },
    ofPage: (page) =>
      coverWith(ofPages(page ? [page] : []), hideElsewhere, page?.category === 'passwords'),
    ofFile(file) {
      const { id, pageId } = file;
      const home = model.pages.peek().get(pageId ?? '');
      const pages = [...new Set([...(home ? [home] : []), ...(linked.get(id) ?? [])])];
      const suggestion = waiting.get(id);
      const known = [...ofPages(pages), ...(suggestion ? [suggestion] : [])];
      return coverWith(known, hideElsewhere, isNeverSent(v, file));
    },
  };
}
