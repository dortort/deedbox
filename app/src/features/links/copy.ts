import { toast } from '../../shell/toasts.tsx';
import { t } from './strings.ts';

/** True when it is in the clipboard now. */
export async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    toast(t('copied'));
    return true;
  } catch {
    toast(t('copyFailed'));
    return false;
  }
}
