import { t } from '../../checks/strings.ts';
import { toast } from '../../shell/toasts.tsx';

export async function copy(text: string, done: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    toast(t('copyFailed'));
  }
}
