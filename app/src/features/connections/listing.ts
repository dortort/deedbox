import { connectionsOf } from '../../vault/ops/connections.ts';
import type { Connection } from '../../vault/ops/connections.ts';
import { proposeConnections } from '../../vault/ops/connectionsMatch.ts';
import type { ConnectionProposal } from '../../vault/ops/connectionsMatch.ts';
import { isDismissed } from '../../vault/ops/dismiss.ts';
import type { Page } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';

export interface Linked {
  id: string;
  /** Null when it was deleted or is not shared with this person. */
  page: Page | null;
  connection: Connection;
}

const byTitle = (a: Page | null, b: Page | null) =>
  a && b ? a.title.localeCompare(b.title) : Number(!a) - Number(!b);

/** By title, with the hidden ones last. */
export function linkedPages(v: OpenVault, pageId: string): Linked[] {
  const pages = v.model.pages.value;
  return [...connectionsOf(pages, pageId)]
    .flatMap(([id, connection]) =>
      connection ? [{ id, page: pages.get(id) ?? null, connection }] : [],
    )
    .toSorted((a, b) => byTitle(a.page, b.page));
}

/** The same from either side, so that dismissing it on one record is enough. */
export function suggestionId(a: string, b: string): string {
  return `connect:${[a, b].toSorted().join(':')}`;
}

export function openProposals(
  v: OpenVault,
  pageId: string,
): (ConnectionProposal & { page: Page })[] {
  const pages = v.model.pages.value;
  return proposeConnections(pages, pageId)
    .filter((proposal) => !isDismissed(v, suggestionId(pageId, proposal.pageId)))
    .flatMap((proposal) => {
      const page = pages.get(proposal.pageId);
      return page ? [{ ...proposal, page }] : [];
    })
    .toSorted((a, b) => byTitle(a.page, b.page));
}
