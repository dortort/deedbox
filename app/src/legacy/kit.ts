import { renderPdf } from '../pdf/render.ts';
import { appAddress } from '../summary/document/address.ts';
import { saveSummary } from '../summary/save.ts';
import type { OpenVault } from '../vault/open.ts';
import { timestamp } from '../vault/ops/record.ts';
import { agree, designeeOf, hasAccess } from './designee.ts';
import { kitDoc } from './kit/document.ts';

export interface KitOptions {
  /** Whether the Family summary shows account numbers, codes and passwords. */
  sensitive: boolean;
  /** How far the summary is, between 0 and 1. It takes nearly all of the time. */
  onProgress?: (fraction: number) => void;
}

function ownerName({ app }: OpenVault): string {
  const session = app.auth.state.peek();
  return session.status === 'signed-out' ? '' : session.account.name || session.account.email;
}

/**
 * The pages to print. They tell the reader to begin with the Family summary, so a new one is saved
 * first, and without it there is no kit.
 */
export async function makeKit(
  v: OpenVault,
  options: KitOptions,
  signal: AbortSignal = new AbortController().signal,
): Promise<Blob> {
  if (!designeeOf(v)) throw new Error('nobody is named');
  await saveSummary(v, options, signal);
  const designee = designeeOf(v);
  if (!designee) throw new Error('nobody is named any more');
  const { agreement, member } = designee;
  const madeAt = timestamp(v);
  const kit = await renderPdf(
    kitDoc({
      owner: ownerName(v),
      household: v.model.vault.peek()?.name.v ?? '',
      name: member.name || member.email,
      email: member.email,
      hasAccess: hasAccess(designee),
      waitMonths: agreement.waitMonths,
      isShared: v.driveId !== null,
      isLocked: v.model.locked.peek(),
      app: appAddress('/'),
      madeAt,
    }),
    signal,
  );
  signal.throwIfAborted();
  await agree(v, () => ({ kitPrintedAt: madeAt }));
  v.log({ type: 'member.legacy', data: { step: 'kit' } });
  return kit;
}
