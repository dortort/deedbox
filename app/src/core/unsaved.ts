import { computed, signal } from '@preact/signals';

const forms = signal(0);
const jobs = signal(0);

/** Whether a form holds something that is stored nowhere yet. */
export const hasTyped = computed(() => forms.value > 0);

/** Whether closing the page now would lose something. */
export const wouldLose = computed(() => forms.value + jobs.value > 0);

/** True while the app is out of sight and kept as it is, for the sake of such a form. */
export const isSetAside = signal(false);

/** Until the function that it gives is called, there is something typed to lose. */
export function holdTyped(): () => void {
  forms.value += 1;
  return () => {
    forms.value -= 1;
  };
}

/** For work that a closed page would leave half done, and that nothing takes up again. */
export async function whileWorking<T>(run: () => Promise<T>): Promise<T> {
  jobs.value += 1;
  try {
    return await run();
  } finally {
    jobs.value -= 1;
  }
}
