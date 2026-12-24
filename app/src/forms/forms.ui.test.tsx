import type { FieldDef, FieldKind } from '@deedbox/registry';
import { signal } from '@preact/signals';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expectAccessible, mount } from '../../test/ui.tsx';
import { requestUnlock } from '../vault/fieldLock.ts';
import type { FieldValue } from '../vault/formats.ts';
import { FieldInput } from './FieldInput.tsx';
import { FieldReadView, FieldValueView } from './FieldValueView.tsx';

afterEach(() => {
  requestUnlock.value = null;
});

const options = [{ value: 'monthly', label: 'Monthly' }];
const field = (kind: FieldKind, rest: Partial<FieldDef> = {}): FieldDef => ({
  key: kind,
  label: `The ${kind}`,
  kind,
  ...(kind === 'select' && { options }),
  ...rest,
});
const KINDS: FieldKind[] = [
  'text',
  'multiline',
  'date',
  'money',
  'number',
  'percent',
  'boolean',
  'select',
  'list',
  'country',
  'address',
  'phone',
  'email',
  'url',
  'shares',
];

/** Keeps the value like a form does, and shows what it was given. */
function show(def: FieldDef, first: FieldValue | null = null) {
  const value = signal<FieldValue | null>(first);
  const onProblem = vi.fn();
  const Form = () => (
    <>
      <FieldInput
        def={def}
        value={value.value}
        currency="EUR"
        onChange={(next) => (value.value = next)}
        onProblem={onProblem}
      />
      <button type="button">After</button>
    </>
  );
  mount(<Form />);
  return { value, onProblem };
}
const leave = () => userEvent.click(page.getByRole('button', { name: 'After' }));

describe('FieldInput', () => {
  it('has a named control for every kind, in both themes', async () => {
    mount(
      <>
        {KINDS.map((kind) => (
          <FieldInput key={kind} def={field(kind)} value={null} onChange={() => {}} />
        ))}
        <FieldInput
          def={field('text', { label: 'Secret', sensitive: true })}
          value="S-1"
          onChange={() => {}}
        />
      </>,
    );
    for (const kind of KINDS) {
      const isGroup = ['money', 'address', 'shares'].includes(kind);
      const named = isGroup
        ? page.getByRole('group', { name: `The ${kind}` })
        : page.getByLabelText(`The ${kind}`, { exact: true });
      await expect.element(named.first()).toBeVisible();
    }
    await expectAccessible();
  });

  it('gives only values that fit, and explains the rest on leaving', async () => {
    const { value, onProblem } = show(field('percent'), 20);
    const control = page.getByLabelText('The percent');
    await userEvent.fill(control, '120');
    expect(value.value).toBe(20);
    expect(onProblem).toHaveBeenLastCalledWith(true);
    expect(page.getByRole('alert').query()).toBeNull();
    await leave();
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('Enter a percentage from 0 to 100.');
    await expect.element(control).toHaveValue('120');
    await userEvent.fill(control, '12.50');
    expect(value.value).toBe(12.5);
    expect(onProblem).toHaveBeenLastCalledWith(false);
    await expect.element(control).toHaveValue('12.50');
    await leave();
    await expect.element(control).toHaveValue('12.5');
    await userEvent.clear(control);
    expect(value.value).toBeNull();
  });

  it('an amount keeps the currency that was chosen before it', async () => {
    const { value } = show(field('money'));
    const currency = page.getByRole('combobox', { name: 'Currency' });
    await expect.element(currency).toHaveValue('EUR');
    await userEvent.fill(currency, 'british pou');
    await userEvent.keyboard('{Enter}');
    expect(value.value).toBeNull();
    await userEvent.fill(page.getByLabelText('Amount'), '1,250.5');
    expect(value.value).toEqual({ amount: '1250.5', currency: 'GBP' });
    await leave();
    await expect.element(page.getByLabelText('Amount')).toHaveValue('1250.50');
    await userEvent.fill(page.getByLabelText('Amount'), 'lots');
    await leave();
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('Enter a number, for example 1,250.50.');
  });

  it('puts an address together', async () => {
    const { value } = show(field('address'));
    await userEvent.fill(page.getByLabelText('Street address'), '12 Mill Lane\nFlat 2');
    await userEvent.fill(page.getByLabelText('Town or city'), 'Oxford');
    await userEvent.fill(page.getByLabelText('State or region'), 'Oxon');
    await userEvent.fill(page.getByLabelText('Postcode'), 'OX1 2AB');
    await userEvent.fill(page.getByRole('combobox', { name: 'Country' }), 'united king');
    await userEvent.keyboard('{Enter}');
    expect(value.value).toEqual({
      lines: ['12 Mill Lane', 'Flat 2'],
      city: 'Oxford',
      region: 'Oxon',
      postcode: 'OX1 2AB',
      country: 'GB',
    });
  });

  it('adds and removes people with shares by keyboard', async () => {
    const { value } = show(field('shares'), [{ name: 'Ann', pageId: 'p1', percent: 50 }]);
    page.getByRole('button', { name: 'Add a person' }).element().focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard('Bob{Tab}1200');
    expect(value.value).toContainEqual({ name: 'Bob', percent: 12 });
    await leave();
    await expect.element(page.getByRole('alert')).toBeVisible();
    await userEvent.fill(page.getByLabelText('Share in percent').nth(1), '12.5');
    expect(value.value).toEqual([
      { name: 'Ann', pageId: 'p1', percent: 50 },
      { name: 'Bob', percent: 12.5 },
    ]);
    page.getByRole('button', { name: 'Remove Ann' }).element().focus();
    await userEvent.keyboard('{Enter}');
    expect(value.value).toEqual([{ name: 'Bob', percent: 12.5 }]);
    await expect.element(page.getByLabelText('Name')).toHaveFocus();
  });

  it.each<[FieldKind, string, FieldValue]>([
    ['boolean', 'No', false],
    ['select', 'Monthly', 'monthly'],
  ])('%s is a choice that can be taken back', async (kind, label, expected) => {
    const { value } = show(field(kind));
    const control = page.getByLabelText(`The ${kind}`);
    await userEvent.selectOptions(control, label);
    expect(value.value).toBe(expected);
    await userEvent.selectOptions(control, 'Choose…');
    expect(value.value).toBeNull();
  });

  it('takes no words for a web address', async () => {
    const { value } = show(field('url'));
    await userEvent.fill(page.getByLabelText('The url'), 'ask the bank');
    await leave();
    expect(value.value).toBeNull();
    await expect.element(page.getByLabelText('The url')).toHaveAttribute('aria-invalid', 'true');
  });

  it('warns about a number that cannot be right, and still takes it', async () => {
    const { value } = show(field('text', { validator: 'vin' }));
    await userEvent.fill(page.getByLabelText('The text'), 'ABC');
    expect(value.value).toBe('ABC');
    await expect.element(page.getByText(/vehicle identification number/)).toBeVisible();
    await userEvent.fill(page.getByLabelText('The text'), '1hgcm82633a004352');
    expect(value.value).toBe('1HGCM82633A004352');
    await expect.element(page.getByText(/vehicle identification number/)).not.toBeInTheDocument();
  });

  it('hides a stored secret until it is changed, and keeps the focus when it is emptied', async () => {
    const { value } = show(field('text', { sensitive: true }), 'S-123');
    expect(document.body.textContent).not.toContain('S-123');
    await userEvent.click(page.getByRole('button', { name: 'Change The text' }));
    const control = page.getByRole('textbox', { name: 'The text' });
    await expect.element(control).toHaveFocus();
    await expect.element(control).toHaveValue('S-123');
    await userEvent.clear(control);
    expect(value.value).toBeNull();
    await expect.element(control).toHaveFocus();
    await userEvent.keyboard('S-9');
    expect(value.value).toBe('S-9');
  });

  it('does not hide a new secret while it is typed', async () => {
    const { value } = show(field('text', { sensitive: true }));
    await userEvent.fill(page.getByLabelText('The text'), 'S-9');
    expect(value.value).toBe('S-9');
    await expect.element(page.getByLabelText('The text')).toHaveValue('S-9');
  });
});

describe('FieldValueView', () => {
  it.each<[FieldKind, string, string]>([
    ['phone', '+44 (0)20 7946', 'tel:+440207946'],
    ['email', 'ann@example.com', 'mailto:ann@example.com'],
    ['url', 'https://www.example.com/', 'https://www.example.com/'],
  ])('%s is a link', async (kind, value, href) => {
    mount(<FieldValueView def={field(kind)} value={value} />);
    await expect.element(page.getByRole('link')).toHaveAttribute('href', href);
  });

  it('never links to what is no web address', () => {
    const root = mount(<FieldValueView def={field('url')} value="javascript:alert(1)" />);
    expect(root.querySelector('a')).toBeNull();
    expect(root.textContent).toBe('javascript:alert(1)');
  });

  it.each([
    'javascript:0/(alert(1),1)',
    'data:80/x',
    'intent:80#Intent;scheme=x;end',
    'JavaScript:8/%0aalert(1)',
  ])('makes a web address of %s, and not what it says', async (value) => {
    mount(<FieldValueView def={field('url')} value={value} />);
    const link = page.getByRole('link').element() as HTMLAnchorElement;
    expect(link.protocol).toBe('https:');
  });

  it('gives the parts of a list and of an address their own lines', () => {
    const list = mount(<FieldValueView def={field('list')} value={['Bob', 'Rob']} />);
    expect(list.querySelectorAll('li')).toHaveLength(2);
    const value = { lines: ['1 A St'], city: 'Bonn', region: '', postcode: '53111', country: 'DE' };
    const address = mount(<FieldValueView def={field('address')} value={value} />);
    expect(address.innerText).toBe('1 A St\n53111 Bonn\nGermany');
  });

  it('masks a sensitive value until it is asked for', async () => {
    const def = field('text', { sensitive: true });
    mount(<FieldValueView def={def} value="S-123" />);
    expect(page.getByText('S-123').query()).toBeNull();
    await userEvent.click(page.getByRole('button', { name: 'Show The text' }));
    await expect.element(page.getByText('S-123')).toBeVisible();
  });

  it('a sealed value says Locked and offers to unlock when that is possible', async () => {
    mount(<FieldReadView def={field('text')} read={{ state: 'locked' }} />);
    await expect.element(page.getByText('Locked')).toBeVisible();
    expect(page.getByRole('button').query()).toBeNull();
    const unlock = vi.fn(async () => true);
    requestUnlock.value = unlock;
    await userEvent.click(page.getByRole('button', { name: 'Unlock The text' }));
    expect(unlock).toHaveBeenCalledOnce();
    await expectAccessible();
  });

  it('shows nothing for an empty field', () => {
    const root = mount(<FieldReadView def={field('text')} read={{ state: 'empty' }} />);
    expect(root.textContent).toBe('');
  });
});
