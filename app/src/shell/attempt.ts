import { toast } from './toasts.tsx';

/** For work that starts with a click and has no place of its own to show a failure. */
export async function attempt(work: () => Promise<unknown>, failed: string): Promise<boolean> {
  try {
    await work();
    return true;
  } catch (error) {
    console.warn(error);
    toast(failed);
    return false;
  }
}
