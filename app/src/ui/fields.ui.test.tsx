import { useState } from 'preact/hooks';
import { expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expectAccessible, mount } from '../../test/ui.tsx';
import { Checkbox } from './Checkbox.tsx';
import { Combobox } from './Combobox.tsx';
import type { ComboboxProps } from './Combobox.tsx';
import { DateInput } from './DateInput.tsx';
import { RadioCards } from './RadioCards.tsx';
import { Select } from './Select.tsx';
import { TextArea } from './TextArea.tsx';
import { TextInput } from './TextInput.tsx';

const nothing = () => {};

it('ties label, help and error to the control', async () => {
  mount(
    <TextInput
      label="Name"
      help="As on the deed"
      error="Too long"
      value="Ann"
      onChange={nothing}
    />,
  );
  const input = page.getByLabelText('Name');
  await expect.element(input).toHaveAccessibleDescription('As on the deed Too long');
  await expect.element(input).toBeInvalid();
  await expect.element(page.getByRole('alert')).toHaveTextContent('Too long');
});

it('text controls report every keystroke and pass native attributes on', async () => {
  const typed = vi.fn();
  const written = vi.fn();
  mount(
    <>
      <TextInput label="Email" type="email" autocomplete="email" value="" onChange={typed} />
      <TextArea label="Notes" hideLabel value="" onChange={written} />
    </>,
  );
  const email = page.getByRole('textbox', { name: 'Email' });
  await userEvent.type(email, 'ab');
  await userEvent.fill(page.getByLabelText('Notes'), 'Gate code');
  expect(typed).toHaveBeenLastCalledWith('ab');
  expect(typed).toHaveBeenCalledTimes(2);
  expect(written).toHaveBeenLastCalledWith('Gate code');
  await expect.element(email).toHaveAttribute('autocomplete', 'email');
  await expect.element(email).toHaveAttribute('type', 'email');
});

it('Select offers an empty choice until a required value is set', async () => {
  const options = [
    { value: 'a', label: 'Alpha' },
    { value: 'b', label: 'Beta' },
  ];
  const onChange = vi.fn();
  const root = mount(
    <Select label="Kind" required value="" options={options} onChange={onChange} />,
  );
  expect(root.querySelectorAll('option')).toHaveLength(3);
  await userEvent.selectOptions(page.getByLabelText('Kind'), 'Beta');
  expect(onChange).toHaveBeenCalledWith('b');

  mount(<Select label="Kind" required value="b" options={options} onChange={onChange} />, root);
  expect(root.querySelectorAll('option')).toHaveLength(2);
  await expect.element(page.getByLabelText('Kind')).toHaveValue('b');
});

it('Checkbox toggles from its label', async () => {
  const onChange = vi.fn();
  mount(<Checkbox label="Archived" help="Hidden from lists" checked={false} onChange={onChange} />);
  await userEvent.click(page.getByText('Archived'));
  expect(onChange).toHaveBeenCalledWith(true);
  await expect
    .element(page.getByRole('checkbox', { name: 'Archived' }))
    .toHaveAccessibleDescription('Hidden from lists');
});

it('RadioCards is one named group, with the explanations in it', async () => {
  const onChange = vi.fn();
  const options = [
    { value: 'all', label: 'All', help: 'Everything there is' },
    { value: 'some', label: 'Some', help: 'What you choose' },
  ] as const;
  const root = mount(
    <RadioCards legend="Access" value="all" options={options} onChange={onChange} />,
  );
  const group = page.getByRole('group', { name: 'Access' });
  await expect.element(group.getByRole('radio', { name: /^All/ })).toBeChecked();
  await userEvent.click(group.getByText('What you choose'));
  expect(onChange).toHaveBeenLastCalledWith('some');
  await expectAccessible(root);
});

it('DateInput keeps the stored date while a new one is half typed', async () => {
  const onChange = vi.fn();
  mount(<DateInput label="Expires" value="2027-03-31" onChange={onChange} />);
  const input = page.getByLabelText('Expires').element() as HTMLInputElement;
  input.focus();
  await userEvent.keyboard('{Backspace}');
  await userEvent.tab();
  await userEvent.tab();
  await userEvent.tab();
  await userEvent.tab();
  expect(input.validity.badInput).toBe(true);
  expect(onChange).not.toHaveBeenCalled();
  await expect.element(page.getByText('Enter a full date.')).toBeVisible();

  await userEvent.fill(page.getByLabelText('Expires'), '2028-01-02');
  expect(onChange).toHaveBeenLastCalledWith('2028-01-02');
  await expect.element(page.getByText('Enter a full date.')).not.toBeInTheDocument();
});

const people = [
  { value: '1', label: 'Zoë Archer', hint: 'Family' },
  { value: '2', label: 'Bob Stone' },
  { value: '3', label: 'Zack Miles' },
];

function People(p: Partial<ComboboxProps>) {
  const [value, setValue] = useState<string | null>(null);
  return (
    <Combobox
      label="Person"
      options={people}
      value={value}
      {...p}
      onChange={(next) => {
        setValue(next);
        p.onChange?.(next);
      }}
    />
  );
}

it('Combobox filters without regard to accents and chooses with the keyboard', async () => {
  const onChange = vi.fn();
  mount(<People onChange={onChange} />);
  const input = page.getByRole('combobox', { name: 'Person' });
  await userEvent.fill(input, 'z');
  expect(page.getByRole('option').elements()).toHaveLength(2);
  await userEvent.keyboard('{ArrowDown}');
  const active = input.element().getAttribute('aria-activedescendant');
  expect(document.getElementById(active ?? '')?.textContent).toBe('Zack Miles');
  await userEvent.fill(input, 'zoe');
  await userEvent.keyboard('{Enter}');
  expect(onChange).toHaveBeenLastCalledWith('1');
  await expect.element(input).toHaveValue('Zoë Archer');
  await expect.element(input).toHaveAttribute('aria-expanded', 'false');
});

it('Combobox has no options while it is closed, because a form can hold many long lists', async () => {
  const root = mount(<People />);
  expect(root.querySelectorAll('[role=option]')).toHaveLength(0);
  await userEvent.click(page.getByRole('combobox', { name: 'Person' }));
  expect(root.querySelectorAll('[role=option]').length).toBeGreaterThan(1);
});

it('Combobox chooses with the mouse, gives up a search on Escape and clears when emptied', async () => {
  const onChange = vi.fn();
  mount(<People onChange={onChange} />);
  const input = page.getByRole('combobox', { name: 'Person' });
  await userEvent.click(input);
  await userEvent.click(page.getByRole('option', { name: 'Bob Stone' }));
  await expect.element(input).toHaveValue('Bob Stone');

  await userEvent.fill(input, 'nobody');
  await expect.element(page.getByRole('status')).toHaveTextContent('No matches');
  await userEvent.keyboard('{Escape}');
  await expect.element(input).toHaveValue('Bob Stone');
  expect(onChange).toHaveBeenCalledTimes(1);

  await userEvent.clear(input);
  await userEvent.tab();
  expect(onChange).toHaveBeenLastCalledWith(null);
});

it('every field passes axe in both themes, with the list of the combobox open', async () => {
  mount(
    <form>
      <TextInput
        label="Name"
        help="Help"
        error="Wrong"
        value=""
        placeholder="Ann"
        onChange={nothing}
      />
      <TextInput label="Read only" optional readOnly value="x" onChange={nothing} />
      <TextArea label="Notes" value="" onChange={nothing} />
      <Select label="Kind" value="" options={[]} onChange={nothing} />
      <DateInput label="Expires" value="" onChange={nothing} />
      <Checkbox label="Archived" help="Hidden" checked onChange={nothing} />
      <People />
    </form>,
  );
  await userEvent.click(page.getByRole('combobox', { name: 'Person' }));
  await expectAccessible();
});
