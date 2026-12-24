import type { Json } from '../../core/json.ts';
import { live, merge } from '../../sync/registers.ts';
import type { Register } from '../formats.ts';
import type { Page } from '../model.ts';
import type { OpenVault } from '../open.ts';
import { noAccess, writePage } from './record.ts';

export interface Connection {
  auto: boolean;
  label?: string;
}

type Side = Register<Connection> | undefined;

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

function valueOf(side: Side): Connection | null {
  return side && !side.del ? side.v : null;
}

/** Of two sides that differ, the one written later counts. */
export function laterSide(a: Side, b: Side): Side {
  return merge(a as Json | undefined, b as Json | undefined) as Side;
}

/** Null when it was removed. */
export function resolveSides(a: Side, b: Side): Connection | null {
  return valueOf(laterSide(a, b));
}

/** By the ID of the other page, with null for the connections that somebody has removed. */
export function connectionsOf(
  pages: ReadonlyMap<string, Page>,
  pageId: string,
): Map<string, Connection | null> {
  const own = pages.get(pageId)?.doc.connections ?? {};
  const others = [...pages.values()].filter(({ doc }) => doc.connections[pageId]);
  const ids = new Set([...Object.keys(own), ...others.map(({ id }) => id)]);
  return new Map(
    [...ids].map((id) => [id, resolveSides(own[id], pages.get(id)?.doc.connections[pageId])]),
  );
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
  const editable = sides(v, a, b);
  let connected = editable.filter(([page, other]) => live(page.doc.connections)[other]);
  if (connected.length === 0) {
    const connection = connectionsOf(v.model.pages.peek(), a).get(b);
    if (!connection) return;
    // Only the side that this person cannot write has it. A removal has to stand on the other one,
    // and only what is there can be removed.
    for (const [page, other] of editable) {
      await writePage(v, page.id, (e) => e.connection(other, connection));
    }
    connected = editable;
  }
  for (const [page, other] of connected) {
    await writePage(v, page.id, (e) => e.connection(other, null));
  }
  v.log({ type: 'connection.remove', page: a, data: { id: b } });
}
