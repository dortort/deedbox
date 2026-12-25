import type { ComponentChildren, VNode } from 'preact';
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { Banner } from './Banner.tsx';
import { Button } from './Button.tsx';
import { Dialog } from './Dialog.tsx';
import { t } from './strings.ts';
import styles from './FormDialog.module.css';

/** A form that saves something. It stays open when that fails, so that nothing has to be retyped. */
export function FormDialog(p: {
  title: string;
  size?: 'small' | 'medium' | 'large';
  submit: string;
  /** Said when `onSubmit` rejects. */
  failed: ComponentChildren;
  /** Marks what is missing and gives false when the form cannot be saved as it is. */
  validate?: () => boolean;
  onSubmit: () => Promise<void>;
  onClose: () => void;
  /** In place of Cancel, in a dialog of more than one step. */
  back?: { label: string; run: () => void };
  children: ComponentChildren;
}): VNode {
  const formId = useId();
  const [state, setState] = useState<'editing' | 'saving' | 'failed'>('editing');

  const formRef = useRef<HTMLFormElement>(null);
  const [refusals, setRefusals] = useState(0);
  useEffect(() => {
    // Its field may have scrolled out of sight.
    if (refusals > 0) {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid=true]')?.focus();
    }
  }, [refusals]);

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (state === 'saving') return;
    if (p.validate?.() === false) {
      setRefusals((n) => n + 1);
      return;
    }
    setState('saving');
    try {
      await p.onSubmit();
      setState('editing');
    } catch (error) {
      console.warn(error);
      setState('failed');
    }
  };

  return (
    <Dialog
      title={p.title}
      {...(p.size && { size: p.size })}
      onClose={p.onClose}
      actions={
        <>
          <Button onClick={p.back?.run ?? p.onClose}>{p.back?.label ?? t('cancel')}</Button>
          <Button type="submit" form={formId} variant="primary" busy={state === 'saving'}>
            {p.submit}
          </Button>
        </>
      }
    >
      <form
        ref={formRef}
        id={formId}
        class={styles.form}
        noValidate
        onSubmit={(event) => void submit(event)}
      >
        {p.children}
        {state === 'failed' && <Banner tone="danger">{p.failed}</Banner>}
      </form>
    </Dialog>
  );
}
