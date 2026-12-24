import { extractionsOf } from '../inbox/extraction.ts';
import { LEFT_OUT, openField } from '../inbox/plan.ts';
import type { Field } from '../inbox/plan.ts';
import { live } from '../sync/registers.ts';
import { openSealed } from '../vault/fieldLock.ts';
import type { Page, VaultFile } from '../vault/model.ts';
import type { OpenVault } from '../vault/open.ts';
import { readTags } from '../vault/tags.ts';
import { HIDDEN, hide, hideLong, hideNumbers, secretsOf } from './hidden.ts';

export interface Cover {
  /** For a name or another short text, of which something should be left. */
  name(text: string): string;
  /** For what people and companies have written: a note, a summary or a page of a document. */
  prose(text: string): string;
  /** Whether nothing of it may be shown, as it is about passwords or codes. */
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

function coverWith(known: readonly Known[], isSecret: boolean): Cover {
  const secrets = known.flatMap((one) => one.secrets);
  const isLocked = known.some((one) => one.isLocked);
  const covered = (text: string) => hide(hideNumbers(text), secrets);
  return {
    name: (text) => (isLocked ? hideLong(covered(text)) : covered(text)),
    prose: (text) => (text && (isSecret || isLocked) ? HIDDEN : covered(text)),
    isSecret,
    isLocked,
  };
}

/**
 * The sensitive values that the texts about a record or a file may repeat. For a file these are
 * the ones of every record it belongs to, and those somebody has yet to file with it.
 */
export function createCovers(v: OpenVault): Covers {
  const { model } = v;
  let locked = new Set<string>();
  let linked = new Map<string, Page[]>();
  let waiting = new Map<string, Known>();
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
    ofPage: (page) => coverWith(ofPages(page ? [page] : []), page?.category === 'passwords'),
    ofFile({ id, item, pageId }) {
      const home = model.pages.peek().get(pageId ?? '');
      const pages = [...new Set([...(home ? [home] : []), ...(linked.get(id) ?? [])])];
      const tag = home ? undefined : readTags(item.appProperties)?.cat;
      const isSecret = [tag, ...pages.map(({ category }) => category)].includes('passwords');
      const suggestion = waiting.get(id);
      return coverWith([...ofPages(pages), ...(suggestion ? [suggestion] : [])], isSecret);
    },
  };
}
