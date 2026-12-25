import { t } from './strings.ts';
import { toast } from './toasts.tsx';

/** Says whether it worked. True when it is in the clipboard now. */
export async function copy(
  text: string,
  { done = t('copied') }: { done?: string } = {},
): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
    return true;
  } catch {
    toast(t('copyFailed'));
    return false;
  }
}
