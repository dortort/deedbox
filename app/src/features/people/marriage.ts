import type { Page } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { connect } from '../../vault/ops/connections.ts';
import { createPage } from '../../vault/ops/pages.ts';
import { t } from './strings.ts';

export const MARRIAGE = 'family.marriage';

/** Can be repeated with the same ID after an interruption. */
export async function addMarriage(
  v: OpenVault,
  i: { id: string; spouses: readonly [Page, Page]; kind: string; date: string },
): Promise<void> {
  const [a, b] = i.spouses;
  await createPage(v, {
    id: i.id,
    type: MARRIAGE,
    title: t('marriageTitle', { a: a.title, b: b.title }),
    fields: {
      spouses: [a.title, b.title],
      status: 'current',
      ...(i.kind && { kind: i.kind }),
      ...(i.date && { marriageDate: i.date }),
    },
  });
  for (const { id } of i.spouses) await connect(v, i.id, id, { label: t('spouse') });
}
