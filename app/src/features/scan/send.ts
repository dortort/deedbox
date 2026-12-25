import { signal } from '@preact/signals';
import { today } from '../../core/dates.ts';
import { formatDate } from '../../i18n/format.ts';
import { replaceScan } from '../../inbox/replace.ts';
import { assemble } from '../../scan/assemble.ts';
import type { ScanDraft } from '../../scan/draft.ts';
import { attempt } from '../../shell/attempt.ts';
import { navigate, route } from '../../shell/router.ts';
import { toast } from '../../shell/toasts.tsx';
import { enqueue } from '../../uploads/queue.ts';
import type { OpenVault } from '../../vault/open.ts';
import { t } from './strings.ts';
import { placeOf } from './target.ts';
import type { Target } from './target.ts';

/** The page that is being prepared, or 0 once all are and the document is on its way. */
export const sending = signal<{ v: OpenVault; page: number } | null>(null);

export const defaultName = (v: OpenVault): string =>
  t('defaultName', { date: formatDate(today(v.app.clock.now())) });

const PDF = 'application/pdf';

/** Saves the document, and lets go of the pages once Drive has it. It goes on when the screen closes. */
export async function send(v: OpenVault, scan: ScanDraft, target: Target): Promise<void> {
  if (sending.peek()) return;
  const { name: typed, look } = scan.choices.peek();
  const title = typed.trim().replace(/\.pdf$/i, '') || defaultName(v);
  const say = (page: number) => (sending.value = { v, page });
  const session = v.app.auth.session();
  say(1);
  try {
    await attempt(async () => {
      const pages = scan.pages.peek();
      const pdf = await assemble({ title, look, pages, onPage: say }, session);
      say(0);
      const file = new File([pdf], `${title}.pdf`, { type: PDF });
      const saved = await save(v, file, target);
      // Somebody has given the upload up, so the pages are still wanted.
      if (!saved) return;
      await scan.clear();
      if (v.app.vault.peek() !== v) return;
      toast(saved.message);
      if (route.peek().path === '/scan') navigate(saved.href);
    }, t('failed'));
  } finally {
    sending.value = null;
  }
}

async function save(
  v: OpenVault,
  file: File,
  target: Target,
): Promise<{ message: string; href: string } | null> {
  if ('dest' in target) {
    const { dest, docType } = target;
    const [id] = await enqueue(v, dest, [file], { source: 'scan', ...(docType && { docType }) });
    if (id === undefined) return null;
    const href = dest.to === 'inbox' ? '/inbox' : `/p/${dest.pageId}`;
    return { message: t('saved', { name: file.name, place: placeOf(v, dest) }), href };
  }
  if (!target.file) return null;
  await replaceScan(v, target.file, file, () => {});
  return { message: t('replaced'), href: `/inbox/${target.replace}` };
}
