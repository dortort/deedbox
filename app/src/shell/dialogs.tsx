import { signal } from '@preact/signals';
import type { ComponentType, VNode } from 'preact';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import type { ConfirmOptions } from '../ui/ConfirmDialog.tsx';
import { Lazy } from './Lazy.tsx';

interface OpenDialog {
  key: number;
  /** Closes it as if the person had. */
  cancel: () => void;
  render: () => VNode;
}

const stack = signal<readonly OpenDialog[]>([]);
let lastKey = 0;

function push<R>(
  cancelled: R,
  resolve: (result: R) => void,
  render: (finish: (result: R) => void) => VNode,
): void {
  lastKey += 1;
  const key = lastKey;
  const finish = (result: R) => {
    stack.value = stack.value.filter((dialog) => dialog.key !== key);
    resolve(result);
  };
  const cancel = () => finish(cancelled);
  stack.value = [...stack.value, { key, cancel, render: () => render(finish) }];
}

/** `close` takes the result. Closing without one gives null. */
type Closable = { close: (result: never) => void };
type ResultOf<P> = P extends { close: (result: infer R) => void } ? NonNullable<R> : never;

/** The component renders a `Dialog` and gets `close(result | null)` beside its own props. */
export function openDialog<P extends Closable>(
  load: () => Promise<{ default: ComponentType<P> }>,
  props: Omit<P, 'close'>,
): Promise<ResultOf<P> | null> {
  return new Promise((resolve) => {
    push<ResultOf<P> | null>(null, resolve, (close) => (
      <Lazy load={load} props={{ ...props, close } as unknown as P} fallback={<></>} />
    ));
  });
}

export function confirm(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    push<boolean>(false, resolve, (finish) => (
      <ConfirmDialog {...options} onConfirm={() => finish(true)} onCancel={() => finish(false)} />
    ));
  });
}

/** What is open belongs to a household, so it goes when the household is closed. */
export function closeDialogs(): void {
  for (const dialog of stack.peek()) dialog.cancel();
}

export function DialogHost(): VNode {
  return (
    <>
      {stack.value.map((dialog) => (
        <dialog.render key={dialog.key} />
      ))}
    </>
  );
}
