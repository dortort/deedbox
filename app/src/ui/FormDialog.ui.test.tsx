import { useState } from 'preact/hooks';
import { expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expectAccessible, mount } from '../../test/ui.tsx';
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
