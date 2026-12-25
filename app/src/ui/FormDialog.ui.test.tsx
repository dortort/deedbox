import { useState } from 'preact/hooks';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expectAccessible, mount } from '../../test/ui.tsx';
import { hasTyped, isSetAside } from '../core/unsaved.ts';
import { FormDialog } from './FormDialog.tsx';
import { TextInput } from './TextInput.tsx';

const save = () => page.getByRole('button', { name: 'Save' });

it('submits with Enter, says what went wrong and can be tried again', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const onSubmit = vi.fn<() => Promise<void>>().mockRejectedValueOnce(new Error('offline'));
  mount(
    <FormDialog
      title="Account"
      submit="Save"
      failed="It was not saved."
      onSubmit={onSubmit}
      onClose={() => {}}
    >
      <label>
        Name <input />
      </label>
    </FormDialog>,
  );
  await userEvent.click(page.getByRole('textbox'));
  await userEvent.keyboard('{Enter}');
  await expect.element(page.getByRole('alert')).toHaveTextContent('It was not saved.');
  await expectAccessible();
  await userEvent.click(save());
  await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
  expect(onSubmit).toHaveBeenCalledTimes(2);
  warn.mockRestore();
});

it('shows what went wrong also when the form is taller than the window', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  await page.viewport(360, 480);
  const onSubmit = vi.fn(() => Promise.reject(new Error('offline')));
  mount(
    <FormDialog
      title="Account"
      submit="Save"
      failed="It was not saved."
      onSubmit={onSubmit}
      onClose={() => {}}
    >
      {Array.from({ length: 12 }, (_, i) => (
        <TextInput key={i} label={`Field ${i}`} value="" onChange={() => {}} />
      ))}
    </FormDialog>,
  );
  const body = page.getByRole('textbox').first().element().closest('form')?.parentElement;
  const alert = page.getByRole('alert');
  for (const attempt of [1, 2]) {
    body?.scrollTo(0, 0);
    await userEvent.click(save());
    await expect.poll(() => onSubmit.mock.calls.length).toBe(attempt);
    await expect.element(alert).toBeInViewport({ ratio: 1 });
  }
  await expect.element(alert).toHaveTextContent('It was not saved.');
  await expect.element(save()).toHaveFocus();
  await page.viewport(1024, 768);
  warn.mockRestore();
});

it('does not submit what is not valid, nor twice at once', async () => {
  const onSubmit = vi.fn(() => new Promise<void>(() => {}));
  const validate = vi.fn(() => true).mockReturnValueOnce(false);
  const props = { title: 'Account', submit: 'Save', failed: '', onClose: () => {} };
  mount(
    <FormDialog {...props} validate={validate} onSubmit={onSubmit}>
      <input aria-label="Name" />
    </FormDialog>,
  );
  await userEvent.click(save());
  expect(onSubmit).not.toHaveBeenCalled();
  await userEvent.click(save());
  await expect.element(save()).toHaveAttribute('aria-disabled', 'true');
  await userEvent.click(page.getByRole('textbox'));
  await userEvent.keyboard('{Enter}');
  expect(onSubmit).toHaveBeenCalledTimes(1);
});

it('offers a step back in place of Cancel', async () => {
  const run = vi.fn();
  const onClose = vi.fn();
  const props = { title: 'Account', submit: 'Save', failed: '', onSubmit: async () => {}, onClose };
  mount(
    <FormDialog {...props} back={{ label: 'Back', run }}>
      <input aria-label="Name" />
    </FormDialog>,
  );
  expect(page.getByRole('button', { name: 'Cancel' }).query()).toBeNull();
  await userEvent.click(page.getByRole('button', { name: 'Back' }));
  expect(run).toHaveBeenCalledOnce();
  expect(onClose).not.toHaveBeenCalled();
});

it('leads to the first field that is not valid', async () => {
  function Host() {
    const [isTried, setTried] = useState(false);
    const error = isTried ? 'Fill this in.' : null;
    const validate = () => {
      setTried(true);
      return false;
    };
    const props = { title: 'Account', submit: 'Save', failed: '', onSubmit: async () => {} };
    return (
      <FormDialog {...props} validate={validate} onClose={() => {}}>
        <TextInput label="Notes" value="" onChange={() => {}} />
        <TextInput label="Name" value="" onChange={() => {}} error={error} />
        <TextInput label="Number" value="" onChange={() => {}} error={error} />
      </FormDialog>
    );
  }
  mount(<Host />);
  const name = page.getByRole('textbox', { name: 'Name' });
  await userEvent.click(save());
  await expect.element(name).toHaveFocus();
  await userEvent.click(save());
  await expect.element(name).toHaveFocus();
});

describe('what is typed and not saved yet', () => {
  const name = page.getByRole('textbox', { name: 'Name' });
  const dialog = page.getByRole('dialog');
  function Opener(p: { secret?: true; onSubmit?: () => Promise<void> }) {
    const [isOpen, setOpen] = useState(false);
    const [value, setValue] = useState('');
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          Edit
        </button>
        {isOpen && (
          <FormDialog
            {...p}
            title="Account"
            submit="Save"
            failed=""
            onSubmit={p.onSubmit ?? (async () => {})}
            onClose={() => setOpen(false)}
          >
            <TextInput label="Name" value={value} onChange={setValue} />
          </FormDialog>
        )}
      </>
    );
  }
  const type = async () => {
    await userEvent.click(page.getByRole('button', { name: 'Edit' }));
    expect(hasTyped.value).toBe(false);
    await userEvent.fill(name, 'Ann');
  };
  afterEach(() => {
    isSetAside.value = false;
  });

  it('counts until it is saved or given up', async () => {
    mount(<Opener />);
    await type();
    expect(hasTyped.value).toBe(true);
    await userEvent.click(save());
    await expect.poll(() => hasTyped.value).toBe(false);
    await userEvent.fill(name, 'Anna');
    expect(hasTyped.value).toBe(true);
    await userEvent.keyboard('{Escape}');
    await expect.element(dialog).not.toBeInTheDocument();
    expect(hasTyped.value).toBe(false);
  });

  it('stays while the app is set aside, and the focus finds back', async () => {
    mount(<Opener />);
    await type();
    isSetAside.value = true;
    await expect.poll(() => document.querySelector('dialog')?.open).toBe(false);
    isSetAside.value = false;
    await expect.element(dialog).toBeVisible();
    await expect.element(name).toHaveValue('Ann');
    await userEvent.keyboard('{Escape}');
    await expect.element(page.getByRole('button', { name: 'Edit' })).toHaveFocus();
  });

  it('does not count and does not stay when it is a secret', async () => {
    mount(<Opener secret />);
    await type();
    expect(hasTyped.value).toBe(false);
    isSetAside.value = true;
    await expect.element(name).not.toBeInTheDocument();
  });
});
