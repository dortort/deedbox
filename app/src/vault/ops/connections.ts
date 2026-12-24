import { live } from '../../sync/registers.ts';
import type { Page } from '../model.ts';
import type { OpenVault } from '../open.ts';
import { noAccess, writePage } from './record.ts';

/** The sides this person can write. The job that repairs connections completes the others. */
function sides(v: OpenVault, a: string, b: string): [page: Page, other: string][] {
  if (a === b) throw new RangeError('a page cannot be connected to itself');
  const pages = v.model.pages.peek();
  const found = [
    [pages.get(a), b],
    [pages.get(b), a],
  ] as const;
  const editable = found.flatMap(([page, other]): [Page, string][] =>
    page?.can.canEdit ? [[page, other]] : [],
  );
  if (editable.length === 0) throw noAccess('neither page can be edited');
  return editable;
}

/** An automatic connection never replaces one that a person has made or removed. */
export async function connect(
  v: OpenVault,
  a: string,
  b: string,
  o: { auto?: boolean; label?: string } = {},
): Promise<void> {
  const { auto = false, label } = o;
  const both = sides(v, a, b);
  const before = both.map(([page, other]) => page.doc.connections[other]);
  if (auto && before.some((register) => register && (register.del || !register.v?.auto))) return;
  const connection = { auto, ...(label !== undefined && { label }) };
  for (const [page, other] of both) {
    await writePage(v, page.id, (e) => e.connection(other, connection));
  }
  if (before.some((register) => register && !register.del)) return;
  v.log({ type: 'connection.add', page: a, data: { id: b } });
}

export async function disconnect(v: OpenVault, a: string, b: string): Promise<void> {
  const connected = sides(v, a, b).filter(([page, other]) => live(page.doc.connections)[other]);
  for (const [page, other] of connected) {
    await writePage(v, page.id, (e) => e.connection(other, null));
  }
  if (connected.length > 0) v.log({ type: 'connection.remove', page: a, data: { id: b } });
}
