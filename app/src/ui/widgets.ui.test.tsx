import { useState } from 'preact/hooks';
import brandLogo from '../../../brand/logo.svg?raw';
import { describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expectAccessible, mount } from '../../test/ui.tsx';
import { Avatar } from './Avatar.tsx';
import { Badge } from './Badge.tsx';
import { Banner } from './Banner.tsx';
import { Button, buttonClass } from './Button.tsx';
import { Card } from './Card.tsx';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { Dialog } from './Dialog.tsx';
import { Dropzone } from './Dropzone.tsx';
import { EmptyState } from './EmptyState.tsx';
import { Icon, iconName } from './Icon.tsx';
import { IconButton } from './IconButton.tsx';
import { Logo } from './Logo.tsx';
import { Masked } from './Masked.tsx';
import { Menu } from './Menu.tsx';
import { Progress } from './Progress.tsx';
import { SortableList } from './SortableList.tsx';
import { Spinner } from './Spinner.tsx';
import { Tabs } from './Tabs.tsx';
import { Toast } from './Toast.tsx';

const nothing = () => {};

it('a busy Button ignores clicks, also from a form, and keeps the focus', async () => {
  const onClick = vi.fn();
  const onSubmit = vi.fn((event: Event) => event.preventDefault());
  const form = (busy: boolean) => (
    <form onSubmit={onSubmit}>
      <Button type="submit" busy={busy} onClick={onClick}>
        Save
      </Button>
    </form>
  );
  const root = mount(form(false));
  const button = page.getByRole('button', { name: 'Save' });
  await userEvent.click(button);
  mount(form(true), root);
  await expect.element(button).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  expect(onClick).toHaveBeenCalledTimes(1);
  expect(onSubmit).toHaveBeenCalledTimes(1);
});

it('IconButton is named by its label', async () => {
  const onClick = vi.fn();
  mount(<IconButton icon="trash" label="Delete" onClick={onClick} />);
  await userEvent.click(page.getByRole('button', { name: 'Delete' }));
  expect(onClick).toHaveBeenCalledOnce();
});

it('Icon falls back to a folder for a name the set does not have', () => {
  expect(iconName('insurance')).toBe('insurance');
  expect(iconName('toString')).toBe('folder');
});

describe('Dialog', () => {
  function Host(p: { onClose?: () => void }) {
    const [open, setOpen] = useState(false);
    const close = () => {
      p.onClose?.();
      setOpen(false);
    };
    return (
      <>
        <Button onClick={() => setOpen(true)}>Open</Button>
        {open && (
          <Dialog title="Rename" onClose={close} actions={<Button onClick={close}>Done</Button>}>
            <Dropzone label="Choose" onFiles={nothing} />
          </Dialog>
        )}
      </>
    );
  }

  it('is modal, closes on Escape and gives the focus back', async () => {
    const onClose = vi.fn();
    mount(<Host onClose={onClose} />);
    const opener = page.getByRole('button', { name: 'Open' });
    await userEvent.click(opener);
    const dialog = page.getByRole('dialog', { name: 'Rename' });
    await expect.element(dialog).toBeVisible();
    expect(dialog.element().matches(':modal')).toBe(true);
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
    await expect.element(dialog).not.toBeInTheDocument();
    await expect.element(opener).toHaveFocus();
  });

  it('stays open when a file picker inside it is cancelled', async () => {
    const onClose = vi.fn();
    const root = mount(<Host onClose={onClose} />);
    await userEvent.click(page.getByRole('button', { name: 'Open' }));
    root.querySelector('input')?.dispatchEvent(new Event('cancel', { bubbles: true }));
    expect(onClose).not.toHaveBeenCalled();
  });
});

it('ConfirmDialog starts on the harmless choice when the other one is dangerous', async () => {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  mount(
    <ConfirmDialog
      title="Delete Passport?"
      body="It stays in the Drive trash for 30 days."
      confirm="Move to trash"
      danger
      onConfirm={onConfirm}
      onCancel={onCancel}
    />,
  );
  await expect.element(page.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  await expectAccessible();
  await userEvent.click(page.getByRole('button', { name: 'Move to trash' }));
  expect(onConfirm).toHaveBeenCalledOnce();
  await userEvent.keyboard('{Escape}');
  expect(onCancel).toHaveBeenCalledOnce();
});

describe('Menu', () => {
  it('opens, moves and selects with the keyboard', async () => {
    const chosen = vi.fn();
    mount(
      <Menu
        label="Actions"
        items={[
          { id: 'a', label: 'Rename', icon: 'edit', onSelect: () => chosen('a') },
          { id: 'b', label: 'Sorted', checked: true, onSelect: () => chosen('b') },
          { id: 'c', label: 'Delete', danger: true, onSelect: () => chosen('c') },
        ]}
      />,
    );
    const button = page.getByRole('button', { name: 'Actions' });
    (button.element() as HTMLElement).focus();
    await userEvent.keyboard('{ArrowDown}');
    await expect.element(page.getByRole('menuitem', { name: 'Rename' })).toHaveFocus();
    await expect.element(button).toHaveAttribute('aria-expanded', 'true');
    await expectAccessible();

    await userEvent.keyboard('{Escape}');
    await expect.element(button).toHaveFocus();
    await expect.element(button).toHaveAttribute('aria-expanded', 'false');

    await userEvent.keyboard('{Enter}');
    await expect.element(page.getByRole('menuitem', { name: 'Rename' })).toHaveFocus();
    await userEvent.keyboard('{ArrowUp}');
    await expect.element(page.getByRole('menuitem', { name: 'Delete' })).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(chosen.mock.calls).toEqual([['c']]);
    await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
  });

  it('takes a key that comes before the focus has moved into it', async () => {
    mount(
      <Menu
        label="Actions"
        items={[
          { id: 'a', label: 'Rename', onSelect: nothing },
          { id: 'b', label: 'Delete', onSelect: nothing },
        ]}
      />,
    );
    const button = page.getByRole('button', { name: 'Actions' });
    const element = button.element() as HTMLElement;
    element.focus();
    element.click();
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    await expect.element(button).toHaveAttribute('aria-expanded', 'true');
    await expect.element(page.getByRole('menuitem', { name: 'Delete' })).toHaveFocus();
  });

  it('stays inside the window at the bottom right corner', async () => {
    const root = mount(
      <Menu label="Corner" items={[{ id: 'a', label: 'One', onSelect: nothing }]} />,
    );
    root.style.position = 'fixed';
    root.style.right = '0';
    root.style.bottom = '0';
    await userEvent.click(page.getByRole('button', { name: 'Corner' }));
    const menu = page.getByRole('menu').element().getBoundingClientRect();
    const button = page.getByRole('button', { name: 'Corner' }).element().getBoundingClientRect();
    expect(menu.right).toBeLessThanOrEqual(innerWidth);
    expect(menu.bottom).toBeLessThanOrEqual(button.top);
    expect(menu.height).toBeGreaterThan(30);
  });

  it('stays where it is scrolled to when it is taller than the window', async () => {
    const items = Array.from({ length: 60 }, (_, i) => ({
      id: `${i}`,
      label: `Entry ${i + 1}`,
      onSelect: nothing,
    }));
    mount(<Menu label="Long" items={items} />);
    await userEvent.click(page.getByRole('button', { name: 'Long' }));
    await expect
      .element(page.getByRole('menuitem', { name: 'Entry 1', exact: true }))
      .toHaveFocus();
    const menu = page.getByRole('menu').element();
    const frame = () => new Promise(requestAnimationFrame);
    const settle = async () => {
      await frame();
      await frame();
    };
    menu.scrollTop = 200;
    await settle();
    expect(menu.scrollTop).toBe(200);
    dispatchEvent(new Event('resize'));
    await settle();
    expect(menu.scrollTop).toBe(200);
  });
});

it('Tabs move with the arrow keys and name their panel', async () => {
  function Host() {
    const [tab, setTab] = useState('inbox');
    return (
      <Tabs
        label="Household"
        tabs={[
          { id: 'inbox', label: 'Inbox', count: 3 },
          { id: 'files', label: 'Files', count: 0 },
          { id: 'activity', label: 'Activity' },
        ]}
        selected={tab}
        onSelect={setTab}
      >
        {tab} panel
      </Tabs>
    );
  }
  mount(<Host />);
  await userEvent.click(page.getByRole('tab', { name: 'Inbox 3' }));
  await userEvent.keyboard('{ArrowRight}');
  await expect.element(page.getByRole('tab', { name: 'Files', exact: true })).toHaveFocus();
  await expect
    .element(page.getByRole('tabpanel', { name: 'Files' }))
    .toHaveTextContent('files panel');
  await userEvent.keyboard('{ArrowLeft}{ArrowLeft}');
  await expect.element(page.getByRole('tab', { name: 'Activity' })).toHaveFocus();
  await expectAccessible();
});

it('Tabs bring the selected one into sight', async () => {
  const tabs = ['Reminders', 'Documents', 'Suggestions', 'Household', 'Activity'].map((label) => ({
    id: label,
    label,
  }));
  mount(
    <div style={{ width: '390px', paddingTop: '3000px' }}>
      <Tabs label="Household" tabs={tabs} selected="Activity" onSelect={() => {}}>
        Panel
      </Tabs>
    </div>,
  );
  const right = (element: Element) => element.getBoundingClientRect().right;
  const list = page.getByRole('tablist').element();
  expect(list.scrollWidth).toBeGreaterThan(list.clientWidth);
  await expect
    .poll(() => right(page.getByRole('tab', { name: 'Activity' }).element()))
    .toBeLessThanOrEqual(right(list) + 1);
  expect(scrollY).toBe(0);
});

describe('SortableList', () => {
  function Host(p: { onReorder: (ids: string[]) => void }) {
    const [ids, setIds] = useState(['Will', 'Trust', 'Deed']);
    return (
      <SortableList
        label="Order"
        items={ids.map((id) => ({ id, label: id }))}
        onReorder={(next) => {
          setIds(next);
          p.onReorder(next);
        }}
      >
        {(item) => <strong>{item.label}</strong>}
      </SortableList>
    );
  }
  const order = () =>
    page
      .getByRole('listitem')
      .elements()
      .map((row) => row.textContent);

  it('moves with buttons, keeps the focus and says where the item went', async () => {
    const onReorder = vi.fn();
    mount(<Host onReorder={onReorder} />);
    const down = page.getByRole('button', { name: 'Move Will down' });
    await userEvent.click(down);
    await expect.element(down).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect.element(down).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(onReorder.mock.calls).toEqual([
      [['Trust', 'Will', 'Deed']],
      [['Trust', 'Deed', 'Will']],
    ]);
    await expect.element(page.getByRole('status')).toHaveTextContent('Will is now 3 of 3');
    await expectAccessible();
  });

  it('moves by dragging the handle and commits once on release', async () => {
    const onReorder = vi.fn();
    const root = mount(<Host onReorder={onReorder} />);
    const [from, , to] = root.querySelectorAll('[data-handle]');
    if (!from || !to) throw new Error('no handles');
    await userEvent.dragAndDrop(from, to, { targetPosition: { x: 5, y: 35 } });
    expect(onReorder.mock.calls).toEqual([[['Trust', 'Deed', 'Will']]]);
    expect(order()).toEqual(['Trust', 'Deed', 'Will']);
  });

  it('puts the row back when the drag is given up', () => {
    const onReorder = vi.fn();
    const root = mount(<Host onReorder={onReorder} />);
    const list = root.querySelector('ul');
    const send = (type: string, at: Element | null, clientY = 0) =>
      at?.dispatchEvent(new PointerEvent(type, { bubbles: true, clientY }));
    if (list) list.setPointerCapture = nothing;
    send('pointerdown', root.querySelector('[data-handle]'));
    send('pointermove', list, 9999);
    send('pointercancel', list);
    expect(onReorder).not.toHaveBeenCalled();
    expect(order()).toEqual(['Will', 'Trust', 'Deed']);
  });
});

describe('Dropzone', () => {
  const deed = new File(['x'], 'deed.pdf');
  const will = new File(['y'], 'will.pdf');

  it('takes chosen files, the same one twice', async () => {
    const onFiles = vi.fn();
    mount(<Dropzone label="Choose files" multiple onFiles={onFiles} />);
    const input = page.getByLabelText('Choose files');
    await userEvent.upload(input, deed);
    await userEvent.upload(input, deed);
    expect(onFiles.mock.calls.map(([files]) => files[0].name)).toEqual(['deed.pdf', 'deed.pdf']);
  });

  it('takes dropped files, one only unless multiple, and leaves dropped text alone', () => {
    const onFiles = vi.fn();
    const root = mount(<Dropzone label="Choose files" onFiles={onFiles} />);
    const send = (type: string, dataTransfer: DataTransfer) => {
      const event = new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer });
      root.firstElementChild?.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const files = new DataTransfer();
    files.items.add(deed);
    files.items.add(will);
    expect(send('dragover', files)).toBe(true);
    expect(send('drop', files)).toBe(true);
    expect(onFiles.mock.calls).toEqual([[[deed]]]);

    const text = new DataTransfer();
    text.setData('text/plain', 'hello');
    expect(send('drop', text)).toBe(false);
    expect(onFiles).toHaveBeenCalledOnce();
  });
});

it('Masked hides the value and its length until asked, and copies it', async () => {
  const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValueOnce();
  const root = mount(<Masked label="PIN" value="4711" />);
  expect(root.textContent).not.toContain('4711');
  expect(root.textContent).toContain('••••••••');
  await userEvent.click(page.getByRole('button', { name: 'Copy PIN' }));
  expect(writeText).toHaveBeenCalledWith('4711');
  await expect.element(page.getByRole('status')).toHaveTextContent('Copied');

  writeText.mockRejectedValueOnce(new Error('denied'));
  await userEvent.click(page.getByRole('button', { name: 'Copy PIN' }));
  await expect.element(page.getByRole('status')).toHaveTextContent('Could not copy');

  await userEvent.click(page.getByRole('button', { name: 'Show PIN' }));
  await expect.element(page.getByText('4711')).toBeVisible();
  await expect.element(page.getByRole('button', { name: 'Hide PIN' })).toHaveFocus();
});

it('Masked keeps the lines of a value once it is shown', async () => {
  const root = mount(<Masked label="Instructions" value={'Gate 12\nthen left'} />);
  await userEvent.click(page.getByRole('button', { name: 'Show Instructions' }));
  await expect.element(page.getByText(/then left/)).toBeVisible();
  expect(root.innerText).toContain('Gate 12\nthen left');
});

it('Toast closes before it runs its action', async () => {
  const order: string[] = [];
  mount(
    <Toast
      message="Moved to trash"
      action={{ label: 'Undo', run: () => void order.push('run') }}
      onClose={() => order.push('close')}
    />,
  );
  await userEvent.click(page.getByRole('button', { name: 'Undo' }));
  expect(order).toEqual(['close', 'run']);
});

it('Banner interrupts only when something is wrong, and can be dismissed', async () => {
  const onDismiss = vi.fn();
  mount(
    <>
      <Banner tone="danger">Broken</Banner>
      <Banner onDismiss={onDismiss}>News</Banner>
    </>,
  );
  await expect.element(page.getByRole('alert')).toHaveTextContent('Broken');
  await expect.element(page.getByRole('status')).toHaveTextContent('News');
  await userEvent.click(page.getByRole('button', { name: 'Dismiss' }));
  expect(onDismiss).toHaveBeenCalledOnce();
});

it('Avatar shows the first and last initial', () => {
  const root = mount(
    <>
      <Avatar name="Ann van der Berg" />
      <Avatar name="émile" />
      <Avatar name=" " />
    </>,
  );
  expect([...root.children].map((avatar) => avatar.textContent)).toEqual(['AB', 'É', '?']);
});

it('Logo draws the lockup of the brand folder unchanged, named for screen readers', async () => {
  const root = mount(<Logo />);
  const brand = new DOMParser().parseFromString(brandLogo, 'image/svg+xml').documentElement;
  const drawn = (svg: Element) =>
    [...svg.querySelectorAll('path')].map((path) => [
      path.closest('[transform]')?.getAttribute('transform'),
      path.closest('[fill]')?.getAttribute('fill'),
      path.getAttribute('d'),
    ]);
  const svg = root.querySelector('svg')!;
  expect(svg.getAttribute('viewBox')).toBe(brand.getAttribute('viewBox'));
  expect(drawn(svg)).toEqual(drawn(brand));
  await expect.element(page.getByRole('img', { name: 'Deedbox' })).toBeVisible();
});

it('display components pass axe in both themes', async () => {
  const names = Array.from('ABCDEF');
  const root = mount(
    <>
      {(['primary', 'secondary', 'quiet', 'danger'] as const).map((variant) => (
        <Button key={variant} variant={variant} icon="add">
          {variant}
        </Button>
      ))}
      <a class={buttonClass('primary')} href="#/">
        Link
      </a>
      {(['neutral', 'accent', 'ok', 'warn', 'danger'] as const).map((tone) => (
        <Badge key={tone} tone={tone}>
          {tone}
        </Badge>
      ))}
      {(['accent', 'ok', 'warn', 'danger'] as const).map((tone) => (
        <Banner key={tone} tone={tone} action={<Button variant="quiet">Act</Button>}>
          {tone}
        </Banner>
      ))}
      <Card title="Card" actions={<Button variant="quiet">Edit</Button>}>
        <EmptyState icon="inbox" title="Empty">
          Nothing here
        </EmptyState>
        <Progress label="Known" value={0.4} />
        <Progress label="Unknown" />
        <Spinner label="Loading" />
        <Dropzone label="Choose files" onFiles={nothing}>
          or drop them
        </Dropzone>
        <Masked label="PIN" value="1" />
        <Toast message="Hi" action={{ label: 'Undo', run: nothing }} onClose={nothing} />
      </Card>
      <Card>
        <Icon name="home" /> Plain
      </Card>
      {names.map((name) => (
        <Avatar key={name} name={name} />
      ))}
    </>,
  );
  expect(new Set([...root.querySelectorAll('[class*=tone]')].map((a) => a.className)).size).toBe(6);
  await expect.element(page.getByRole('region', { name: 'Card' })).toBeVisible();
  await expect.element(page.getByLabelText('Known')).toHaveAttribute('value', '0.4');
  await expectAccessible();
});

it('keeps the content of a card under its title beside a taller card', () => {
  const root = mount(
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr' }}>
      <Card title="Short">
        <p>One line</p>
      </Card>
      <Card title="Tall">
        <div style={{ height: '400px' }} />
      </Card>
    </div>,
  );
  const box = (tag: string) => root.querySelector(tag)!.getBoundingClientRect();
  expect(box('p').top - box('h2').bottom).toBeLessThan(40);
});
