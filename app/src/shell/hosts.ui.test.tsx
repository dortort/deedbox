import type { ComponentType } from 'preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expectAccessible, mount } from '../../test/ui.tsx';
import { GoogleError } from '../google/http.ts';
import { Button } from '../ui/Button.tsx';
import { Dialog } from '../ui/Dialog.tsx';
import { StickyFooter } from '../ui/StickyFooter.tsx';
import { attempt } from './attempt.ts';
import { closeDialogs, confirm, DialogHost, openDialog } from './dialogs.tsx';
import { Lazy } from './Lazy.tsx';
import { toast, ToastHost } from './toasts.tsx';

describe('dialogs', () => {
  function Rename(p: { name: string; close: (result: { name: string } | null) => void }) {
    return (
      <Dialog title="Rename" onClose={() => p.close(null)}>
        <Button onClick={() => p.close({ name: `${p.name}!` })}>Save {p.name}</Button>
      </Dialog>
    );
  }
  const load = async () => ({ default: Rename });

  beforeEach(() => void mount(<DialogHost />));
  afterEach(closeDialogs);

  it('openDialog gives the result, or null when it is closed', async () => {
    const saved = openDialog(load, { name: 'Will' });
    await userEvent.click(page.getByRole('button', { name: 'Save Will' }));
    expect((await saved)?.name).toBe('Will!');
    const closed = openDialog(load, { name: 'Will' });
    await expect.element(page.getByRole('dialog')).toBeVisible();
    await userEvent.keyboard('{Escape}');
    expect(await closed).toBeNull();
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
  });

  it('confirm can stand on top of another dialog', async () => {
    const below = openDialog(load, { name: 'Will' });
    await expect.element(page.getByRole('dialog', { name: 'Rename' })).toBeVisible();
    const sure = confirm({ title: 'Sure?', confirm: 'Yes' });
    await userEvent.click(page.getByRole('button', { name: 'Yes' }));
    expect(await sure).toBe(true);
    const unsure = confirm({ title: 'Sure?', confirm: 'Yes' });
    await userEvent.click(page.getByRole('button', { name: 'Cancel' }));
    expect(await unsure).toBe(false);
    await expect.element(page.getByRole('dialog', { name: 'Rename' })).toBeVisible();
    closeDialogs();
    expect(await below).toBeNull();
  });
});

describe('toasts', () => {
  beforeEach(() => void mount(<ToastHost />));
  // A test before may have left the pointer where a message appears, which would hold it.
  beforeEach(() => userEvent.hover(document.documentElement, { position: { x: 1, y: 1 } }));
  afterEach(() => {
    for (const button of page.getByRole('button', { name: 'Dismiss' }).elements().toReversed()) {
      (button as HTMLElement).click();
    }
    vi.useRealTimers();
  });

  it('announces, keeps the last three and runs the action once', async () => {
    const run = vi.fn();
    for (const n of [1, 2, 3]) toast(`Message ${n}`);
    toast('Moved to trash', { action: { label: 'Undo', run } });
    const status = page.getByRole('status');
    await expect.element(page.getByText('Moved to trash')).toBeVisible();
    expect(status.element().textContent).toBe('Message 2Message 3Moved to trashUndo');
    await expectAccessible();
    await userEvent.click(page.getByRole('button', { name: 'Undo' }));
    expect(run).toHaveBeenCalledOnce();
    await expect.element(page.getByText('Moved to trash')).not.toBeInTheDocument();
  });

  it('attempt tells about a failure, and nothing about a success', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await attempt(async () => {}, 'Could not save')).toBe(true);
    expect(page.getByText('Could not save').query()).toBeNull();
    expect(await attempt(() => Promise.reject(new Error('offline')), 'Could not save')).toBe(false);
    await expect.element(page.getByText('Could not save')).toBeVisible();
    await attempt(() => Promise.reject(new GoogleError('offline', 0, 'x')), 'Could not save');
    await expect.element(page.getByText(/^That needs a connection to Google\./)).toBeVisible();
    await attempt(() => Promise.reject(new Error('odd')));
    await expect.element(page.getByText('That did not work. Try again.')).toBeVisible();
    warn.mockRestore();
  });

  it('goes by itself, but not under the pointer', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    toast('Saved');
    await vi.waitUntil(() => page.getByText('Saved').query());
    const host = page.getByRole('status').element();
    await vi.advanceTimersByTimeAsync(100);
    host.dispatchEvent(new PointerEvent('pointerenter'));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(host.textContent).toBe('Saved');
    host.dispatchEvent(new PointerEvent('pointerleave'));
    await vi.advanceTimersByTimeAsync(100);
    await vi.advanceTimersByTimeAsync(6000);
    await vi.advanceTimersByTimeAsync(100);
    expect(host.textContent).toBe('');
  });

  it('gives each message its own time', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    toast('Removed', { action: { label: 'Undo', run: () => {} } });
    toast('Saved');
    await vi.waitUntil(() => page.getByText('Saved').query());
    const host = page.getByRole('status').element();
    await vi.advanceTimersByTimeAsync(100);
    await vi.advanceTimersByTimeAsync(6000);
    await vi.advanceTimersByTimeAsync(100);
    expect(host.textContent).toBe('RemovedUndo');
    await vi.advanceTimersByTimeAsync(6000);
    await vi.advanceTimersByTimeAsync(6000);
    await vi.advanceTimersByTimeAsync(100);
    expect(host.textContent).toBe('');
  });

  it('leaves the buttons at the end of a screen free', async () => {
    mount(
      <>
        <div style={{ height: '200vh' }} />
        <StickyFooter>
          <Button>Import</Button>
        </StickyFooter>
      </>,
    );
    toast('Saved');
    const box = async (name: string) => {
      await expect.element(page.getByText(name)).toBeVisible();
      return page.getByText(name).element().getBoundingClientRect();
    };
    expect((await box('Saved')).bottom).toBeLessThan((await box('Import')).top);
  });

  it('keeps what gets the focus out from behind the buttons at the end of a screen', async () => {
    const height = 40;
    mount(
      <>
        <div style={{ height: `calc(100vh - ${height}px)` }} />
        <button style={{ height }}>Last name</button>
        <div style={{ height: '100vh' }} />
        <StickyFooter>
          <Button>Import</Button>
        </StickyFooter>
      </>,
    );
    const named = (name: string) => page.getByRole('button', { name }).element();
    await userEvent.tab();
    await expect.element(page.getByRole('button', { name: 'Last name' })).toHaveFocus();
    await expect
      .poll(() => named('Last name').getBoundingClientRect().bottom)
      .toBeLessThanOrEqual(named('Import').getBoundingClientRect().top);
  });
});

describe('Lazy', () => {
  it('offers a reload when the chunk does not arrive', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mount(
      <Lazy<object>
        load={() => Promise.reject(new Error('gone'))}
        props={{}}
        after={<p>after</p>}
      />,
    );
    await expect.element(page.getByRole('button', { name: 'Reload' })).toBeVisible();
    await expect.element(page.getByText('after')).toBeVisible();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('keeps a failure inside its own place', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const Bad = (): null => {
      throw new Error('bad');
    };
    const load = async () => ({ default: Bad as ComponentType });
    mount(
      <>
        <p>Beside it</p>
        <Lazy load={load} props={{}} />
      </>,
    );
    await expect.element(page.getByText('Something went wrong on this screen')).toBeVisible();
    await expect.element(page.getByText('Beside it')).toBeVisible();
    error.mockRestore();
  });
});
