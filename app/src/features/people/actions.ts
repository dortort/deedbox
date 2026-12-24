import type { Page } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { attempt } from '../../shell/attempt.ts';
import { toast } from '../../shell/toasts.tsx';
import { convert } from './convert.ts';
import { t } from './strings.ts';

export async function moveTo(
  v: OpenVault,
  { id, title }: Page,
  category: 'family' | 'contacts',
): Promise<void> {
  const back = category === 'family' ? 'contacts' : 'family';
  if (!(await attempt(() => convert(v, id, category), t('moveFailed')))) return;
  toast(t(category === 'family' ? 'movedToFamily' : 'movedToContacts', { name: title }), {
    action: {
      label: t('undo'),
      run: () => void attempt(() => convert(v, id, back), t('moveFailed')),
    },
  });
}
