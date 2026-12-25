import type { ComponentChild } from 'preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import { AppContext } from '../../app.ts';
import { GoogleError } from '../../google/http.ts';
import { samplePdf } from '../../preview/testing.ts';
import { closeDialogs, DialogHost } from '../../shell/dialogs.tsx';
import { route, startRouter } from '../../shell/router.ts';
import { ToastHost } from '../../shell/toasts.tsx';
import { Card } from '../../ui/Card.tsx';
import * as ops from '../../vault/ops/files.ts';
import { filesVault } from '../../vault/ops/files.testing.ts';
import feature from './feature.ts';
import File from './File.tsx';
import Files from './Files.tsx';
import FilesPanel from './FilesPanel.tsx';
import { resetFilters } from './filters.ts';

vi.mock('../../vault/ops/files.ts', () => ({
  createFolder: vi.fn(async () => 'new'),
  linkFile: vi.fn(async () => {}),
  moveFile: vi.fn(async () => {}),
  renameFile: vi.fn(async () => {}),
  renameFolder: vi.fn(async () => {}),
  reorderFiles: vi.fn(async () => {}),
  setFileType: vi.fn(async () => {}),
  trashFile: vi.fn(async () => {}),
  trashFolder: vi.fn(async () => {}),
  unlinkFile: vi.fn(async () => {}),
}));

const NO = { canEdit: false, canTrash: false };
const HOME = { to: 'page', pageId: 'home' } as const;

function household(o: Partial<Parameters<typeof filesVault>[0]> = {}) {
  return filesVault({
    pages: [
      {
        id: 'home',
        type: 'insurance.home',
        title: 'Home insurance',
        folders: [{ id: 'claims', name: 'Claims' }],
        links: { ticket: 'trip' },
      },
      { id: 'sam', type: 'family.person', title: 'Sam Rivers' },
      { id: 'trip', type: 'insurance.travel', title: 'Travel cover' },
    ],
    files: [
      {
        id: 'policy',
        name: 'Policy.pdf',
        dest: HOME,
        entry: { docType: 'insurance.policy', summary: 'Buildings and contents' },
        item: { originalFilename: 'HX-20481.pdf', webViewLink: 'https://drive.example/policy' },
      },
      { id: 'photo', name: 'Roof.jpg', dest: { ...HOME, folderId: 'claims' }, can: NO },
      { id: 'ticket', name: 'Ticket.pdf', dest: { to: 'page', pageId: 'trip' } },
      { id: 'scan', name: 'Scan 1.pdf' },
    ],
    ...o,
  });
}

let stopRouter = () => {};
beforeEach(() => {
  history.replaceState(null, '', '#/');
  stopRouter = startRouter(feature.routes ?? []);
  resetFilters();
  vi.clearAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  closeDialogs();
  stopRouter();
});

function show({ app }: ReturnType<typeof household>, screen: ComponentChild) {
  return mount(
    <AppContext.Provider value={app}>
      {screen}
      <DialogHost />
      <ToastHost />
    </AppContext.Provider>,
  );
}

const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true });
const names = () =>
  page
    .getByRole('main')
    .getByRole('link')
    .elements()
    .filter((link) => link.getAttribute('href')?.startsWith('#/f/'))
    .map((link) => link.textContent);
const choose = async (file: string, action: string) => {
  await userEvent.click(button(`Actions for ${file}`));
  await userEvent.click(page.getByRole('menuitem', { name: action }));
};
const pick = async (label: string, option: string) => {
  const dialog = page.getByRole('dialog');
  await userEvent.click(dialog.getByRole('combobox', { name: label }));
  await userEvent.click(dialog.getByRole('option', { name: option, exact: false }));
};
const submit = (name: string) =>
  userEvent.click(page.getByRole('dialog').getByRole('button', { name, exact: true }));

describe('the list of all files', () => {
  it('finds, filters and sorts', async () => {
    show(household(), <Files />);
    await expect.element(page.getByText('4 files')).toBeVisible();
    expect(names()).toEqual(['Scan 1.pdf', 'Roof.jpg', 'Policy.pdf', 'Ticket.pdf']);
    await expectAccessible();
    await userEvent.fill(page.getByRole('searchbox'), 'contents');
    await expect.element(page.getByText('1 file', { exact: true })).toBeVisible();
    expect(names()).toEqual(['Policy.pdf']);
    await userEvent.fill(page.getByRole('searchbox'), '');
    await userEvent.selectOptions(page.getByRole('combobox', { name: 'Sort by' }), 'Name');
    await expect.poll(names).toEqual(['Policy.pdf', 'Roof.jpg', 'Scan 1.pdf', 'Ticket.pdf']);

    await userEvent.click(button('Filters'));
    await userEvent.selectOptions(page.getByRole('combobox', { name: 'Status' }), 'Inbox');
    await expect.poll(names).toEqual(['Scan 1.pdf']);
    await expect.element(button('Filters (1)')).toBeVisible();
    await userEvent.selectOptions(page.getByRole('combobox', { name: 'Category' }), 'Insurance');
    await expect.element(page.getByText('No file matches')).toBeVisible();
    await expectAccessible();
    await userEvent.click(button('Clear filters').first());
    await expect.poll(names).toHaveLength(4);
  });

  it('keeps the choice between list and cards', async () => {
    const home = household();
    show(home, <Files />);
    await userEvent.click(button('Cards'));
    expect(home.ui.get('files.view')).toBe('cards');
    await expect.element(button('Cards')).toHaveAttribute('aria-pressed', 'true');
    await expectAccessible();
  });

  it('shows many files in parts', async () => {
    const files = Array.from({ length: 70 }, (_, i) => ({ id: `f${i}` }));
    show(household({ files }), <Files />);
    await expect.element(page.getByText('70 files')).toBeVisible();
    expect(names()).toHaveLength(60);
    await userEvent.click(button('Show 10 more'));
    await expect.poll(names).toHaveLength(70);
  });

  it('moves what is selected, and tells which files stay', async () => {
    const { moveFile } = vi.mocked(ops);
    const home = household();
    show(home, <Files />);
    await userEvent.click(page.getByRole('checkbox', { name: 'Select all' }));
    await expect.element(page.getByText('4 selected')).toBeVisible();
    await userEvent.click(button('Move'));
    await expect.element(page.getByRole('heading', { name: 'Move 3 files' })).toBeVisible();
    await submit('Move');
    await expect.element(page.getByRole('alert')).toHaveTextContent('Choose a record');
    await expectAccessible();
    await pick('Record', 'Home insurance');
    await userEvent.selectOptions(
      page.getByRole('dialog').getByRole('combobox', { name: 'Folder' }),
      'Policy Document',
    );
    await submit('Move');
    await expect
      .element(page.getByText('Moved 3 files to Home insurance, in Policy Document'))
      .toBeVisible();
    await expect.element(page.getByText(/1 file you cannot change stays/)).toBeVisible();
    const dest = { ...HOME, slot: 'policy' };
    expect(moveFile.mock.calls.map(([, id, to]) => [id, to])).toEqual([
      ['scan', dest],
      ['policy', dest],
      ['ticket', dest],
    ]);
    await expect.element(page.getByText('Select all')).toBeVisible();
  });

  it('goes back to the box for all of them when the selection is cleared', async () => {
    show(household(), <Files />);
    await userEvent.click(page.getByRole('checkbox', { name: 'Select all' }));
    await userEvent.click(page.getByRole('button', { name: 'Clear selection' }));
    await expect.element(page.getByRole('checkbox', { name: 'Select all' })).toHaveFocus();
    await expect.element(page.getByRole('checkbox', { name: 'Select all' })).not.toBeChecked();
  });

  it('deletes what is selected, and says when some of it failed', async () => {
    const { trashFile } = vi.mocked(ops);
    trashFile.mockRejectedValueOnce(new GoogleError('server', 500, 'backendError'));
    show(household(), <Files />);
    for (const name of ['Select Scan 1.pdf', 'Select Roof.jpg']) {
      await userEvent.click(page.getByRole('checkbox', { name }));
    }
    await userEvent.click(button('Delete'));
    const dialog = page.getByRole('dialog');
    await expect.element(dialog).toMatchTextContent(/Move 2 files to the trash/);
    await expect.element(dialog).toMatchTextContent(/1 belongs to somebody else/);
    await submit('Delete');
    await expect.element(page.getByText('Moved 1 file to the trash')).toBeVisible();
    await expect.element(page.getByText(/1 file could not be changed/)).toBeVisible();
    expect(trashFile.mock.calls.map(([, id]) => id)).toEqual(['scan', 'photo']);
  });

  it('offers a partial member no more than they may do', async () => {
    const pages = [{ id: 'home', type: 'insurance.home', title: 'Home insurance', can: NO }];
    const files = [{ id: 'policy', name: 'Policy.pdf', dest: HOME, can: NO }];
    show(household({ role: 'partial', pages, files }), <Files />);
    await userEvent.click(page.getByRole('checkbox', { name: 'Select all' }));
    await expect.element(button('Download')).toBeVisible();
    expect(button('Move').query()).toBeNull();
    expect(button('Delete').query()).toBeNull();
    expect(page.getByRole('link', { name: 'Add files' }).query()).toBeNull();
    await userEvent.click(button('Filters'));
    expect(page.getByRole('combobox', { name: 'Status' }).query()).toBeNull();
    await userEvent.click(button('Actions for Policy.pdf'));
    const items = page.getByRole('menuitem').elements();
    expect(items.map((item) => item.textContent)).toEqual(['Download', 'Print']);
  });

  it('says what to do when there is nothing', async () => {
    show(household({ files: [] }), <Files />);
    await expect.element(page.getByText('No files yet')).toBeVisible();
    await expect.element(page.getByRole('link', { name: 'Add files' }).first()).toBeVisible();
    await expectAccessible();
  });
});

describe('the files of a record', () => {
  function panel(o: Parameters<typeof household>[0] = {}) {
    const home = household(o);
    const Shown = () => {
      const found = home.v.model.pages.value.get('home');
      if (!found) return null;
      return (
        <Card title="Files">
          <FilesPanel vault={home.v} page={found} />
        </Card>
      );
    };
    show(home, <Shown />);
    return home;
  }

  it('shows folders, files, linked files and what is still to come', async () => {
    panel();
    await expect.element(page.getByRole('heading', { name: 'Files' })).toBeVisible();
    expect(names()).toEqual(['Roof.jpg', 'Policy.pdf', 'Ticket.pdf']);
    await expect.element(page.getByText('Filed in Travel cover')).toBeVisible();
    await expect
      .element(page.getByRole('link', { name: 'Add files to Policy Document' }))
      .toHaveAttribute('href', '#/add?page=home&slot=policy');
    await expect
      .element(page.getByRole('link', { name: 'Add files to Claims' }))
      .toHaveAttribute('href', '#/add?page=home&folder=claims');
    await expectAccessible();
    await userEvent.click(page.getByRole('button', { name: /^Claims/ }));
    await expect.poll(names).toEqual(['Policy.pdf', 'Ticket.pdf']);
  });

  it('makes, renames and deletes folders', async () => {
    const { createFolder, renameFolder, trashFolder } = vi.mocked(ops);
    const { v } = panel();
    await userEvent.click(button('More for these files'));
    await userEvent.click(page.getByRole('menuitem', { name: 'New folder' }));
    await submit('Create');
    await expect.element(page.getByRole('alert')).toHaveTextContent('Give it a name.');
    await expectAccessible();
    await userEvent.fill(page.getByRole('textbox', { name: 'Folder name' }), ' Letters ');
    createFolder.mockRejectedValueOnce(new GoogleError('offline', 0, 'network'));
    await submit('Create');
    await expect
      .element(page.getByText(/^The name was not saved\. Check your connection/))
      .toBeVisible();
    await submit('Create');
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
    expect(createFolder).toHaveBeenLastCalledWith(v, 'home', 'Letters');

    await userEvent.click(button('Actions for the folder Claims'));
    await userEvent.click(page.getByRole('menuitem', { name: 'Rename…' }));
    await userEvent.fill(page.getByRole('textbox', { name: 'Folder name' }), 'Claims 2027');
    await submit('Save');
    await expect.poll(() => renameFolder.mock.calls).toEqual([[v, 'claims', 'Claims 2027']]);

    await userEvent.click(button('Actions for the folder Claims'));
    await userEvent.click(page.getByRole('menuitem', { name: 'Delete' }));
    await expect.element(page.getByText('The file in it goes to the trash too.')).toBeVisible();
    await submit('Delete');
    await expect.element(page.getByText('Moved the folder to the trash')).toBeVisible();
    expect(trashFolder).toHaveBeenCalledWith(v, 'claims');
  });

  it('changes the order with the keyboard', async () => {
    const { reorderFiles } = vi.mocked(ops);
    const { v } = panel();
    await userEvent.click(button('More for these files'));
    await userEvent.click(page.getByRole('menuitem', { name: 'Change order' }));
    await expectAccessible();
    page
      .getByRole('button', { name: /Policy.pdf up/ })
      .element()
      .focus();
    await userEvent.keyboard('{Enter}');
    expect(reorderFiles).toHaveBeenCalledWith(v, 'home', ['policy', 'claims', 'ticket']);
    await userEvent.click(button('Done'));
    await expect.element(button('Actions for Policy.pdf')).toBeVisible();
  });

  it('takes a linked file off the record, and only there', async () => {
    const { unlinkFile } = vi.mocked(ops);
    const { v } = panel();
    await userEvent.click(button('Actions for Policy.pdf'));
    await expect.element(page.getByRole('menuitem', { name: 'Delete' })).toBeVisible();
    expect(page.getByRole('menuitem', { name: 'Remove from this record' }).query()).toBeNull();
    await userEvent.keyboard('{Escape}');
    await choose('Ticket.pdf', 'Remove from this record');
    await expect
      .element(page.getByText('Removed from Home insurance. The file is still in Travel cover.'))
      .toBeVisible();
    expect(unlinkFile).toHaveBeenCalledWith(v, 'ticket', 'home');
  });

  it('can only be looked at without the right to edit', async () => {
    const pages = [{ id: 'home', type: 'insurance.home', title: 'Home insurance', can: NO }];
    panel({ pages, files: [] });
    await expect.element(page.getByText('Nothing added yet')).toBeVisible();
    const card = page.getByRole('region', { name: 'Files' });
    expect(card.getByRole('button').elements()).toEqual([]);
    expect(card.getByRole('link').elements()).toEqual([]);
  });
});

describe('one file', () => {
  it('shows what is known about it', async () => {
    const home = household({ content: () => Promise.reject(new GoogleError('offline', 0, 'x')) });
    show(home, <File params={{ fileId: 'ticket' }} query={new URLSearchParams()} />);
    await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent('Ticket.pdf');
    await expect.element(page.getByText(/You are offline/)).toBeVisible();
    const facts = page.getByRole('region', { name: 'Details' });
    await expect.element(facts).toMatchTextContent(/Also shown in\s*Home insurance/);
    await expect.element(facts).toMatchTextContent(/Added by\s*You/);
    await expect.element(facts).toMatchTextContent(/Came from\s*Upload/);
    await expectAccessible();
  });

  it('says whose it is when it belongs to somebody else', async () => {
    const home = household({ content: async () => new Blob(['x']) });
    const file = home.v.model.files.value.get('ticket');
    const owner = (permissionId: string) => {
      if (file)
        file.item.owners = [{ permissionId, displayName: 'Olive', emailAddress: 'o@x.org' }];
    };
    const facts = page.getByRole('region', { name: 'Details' });
    const screen = () =>
      show(home, <File params={{ fileId: 'ticket' }} query={new URLSearchParams()} />);
    owner('olive');
    screen();
    await expect.element(facts).toMatchTextContent(/Belongs to\s*Olive/);
    owner(home.v.me);
    screen();
    await expect.element(facts.last()).toMatchTextContent(/Added by/);
    await expect.element(facts.last()).not.toMatchTextContent(/Belongs to/);
  });

  it('opens at the page that the address names', async () => {
    const pdf = samplePdf(['One', 'Two', 'Three'].map((title) => ({ title, lines: [] })));
    const home = household({ content: async () => new Blob([pdf], { type: 'application/pdf' }) });
    show(home, <File params={{ fileId: 'ticket' }} query={new URLSearchParams('page=2')} />);
    await expect.element(page.getByRole('combobox', { name: 'Page' })).toHaveValue('2');
  });

  it('is renamed, moved and shown in a second record', async () => {
    const { linkFile, moveFile, renameFile } = vi.mocked(ops);
    const home = household({ content: async () => new Blob(['x']) });
    show(home, <File params={{ fileId: 'policy' }} query={new URLSearchParams()} />);
    await expect.element(page.getByText('HX-20481.pdf')).toBeVisible();
    await choose('Policy.pdf', 'Rename…');
    await userEvent.fill(page.getByRole('textbox', { name: 'Name' }), 'Schedule.pdf');
    await submit('Save');
    await expect.poll(() => renameFile.mock.calls).toEqual([[home.v, 'policy', 'Schedule.pdf']]);

    await choose('Policy.pdf', 'Move…');
    await pick('Record', 'Inbox');
    await submit('Move');
    await expect.element(page.getByText('Moved 1 file to the Inbox')).toBeVisible();
    expect(moveFile).toHaveBeenCalledWith(home.v, 'policy', { to: 'inbox' });

    await choose('Policy.pdf', 'Also show in…');
    const options = page.getByRole('dialog').getByRole('option');
    await userEvent.click(page.getByRole('combobox', { name: 'Record' }));
    expect(options.elements().map((o) => o.firstChild?.textContent)).toEqual([
      'Sam Rivers',
      'Travel cover',
    ]);
    await userEvent.click(options.first());
    await submit('Show');
    await expect.element(page.getByText('Now also shown in Sam Rivers')).toBeVisible();
    expect(linkFile).toHaveBeenCalledWith(home.v, 'policy', 'sam');
  });

  it('is deleted after a question, and the screen goes back to its record', async () => {
    const { trashFile } = vi.mocked(ops);
    const home = household({ content: async () => new Blob(['x']) });
    history.replaceState(null, '', '#/f/ticket');
    dispatchEvent(new HashChangeEvent('hashchange'));
    show(home, <File params={{ fileId: 'ticket' }} query={new URLSearchParams()} />);
    await choose('Ticket.pdf', 'Delete');
    await expect.element(page.getByText(/disappears from the other records/)).toBeVisible();
    await submit('Cancel');
    expect(trashFile).not.toHaveBeenCalled();
    await choose('Ticket.pdf', 'Delete');
    await submit('Delete');
    await expect.poll(() => route.value.path).toBe('/p/trip');
    expect(trashFile).toHaveBeenCalledOnce();
  });

  it('gets its type from its menu or its details', async () => {
    const { setFileType } = vi.mocked(ops);
    const home = household({ content: async () => new Blob(['x']) });
    show(home, <File params={{ fileId: 'policy' }} query={new URLSearchParams()} />);
    const facts = page.getByRole('region', { name: 'Details' });
    await expect.element(facts).toMatchTextContent(/Document type\s*Policy/);
    await choose('Policy.pdf', 'Document type…');
    const field = page.getByRole('dialog').getByRole('combobox', { name: 'Document type' });
    await userEvent.click(field);
    const options = page.getByRole('option').elements();
    expect(options.slice(1, 4).every((o) => o.textContent?.endsWith('Insurance'))).toBe(true);
    await expectAccessible();
    await userEvent.fill(field, 'passport');
    await userEvent.keyboard('{Enter}');
    await submit('Save');
    await expect
      .poll(() => setFileType.mock.calls)
      .toEqual([[home.v, 'policy', 'family.passport']]);

    await userEvent.click(button('Change the document type'));
    await pick('Document type', 'No type');
    setFileType.mockRejectedValueOnce(new GoogleError('offline', 0, 'x'));
    await submit('Save');
    await expect.element(page.getByText(/^The document type was not saved/)).toBeVisible();
    await submit('Save');
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
    expect(setFileType).toHaveBeenLastCalledWith(home.v, 'policy', null);
  });

  it('shows its type without a way to change it to those who can only read', async () => {
    const files = [{ id: 'scan', entry: { docType: 'family.passport' }, dest: HOME, can: NO }];
    show(household({ files }), <File params={{ fileId: 'scan' }} query={new URLSearchParams()} />);
    await expect.element(page.getByText('Passport', { exact: true })).toBeVisible();
    expect(button('Change the document type').query()).toBeNull();
    await userEvent.click(button(/^Actions for/));
    expect(page.getByRole('menuitem', { name: 'Document type…' }).query()).toBeNull();
  });

  it('that is gone leads back to the others', async () => {
    show(household(), <File params={{ fileId: 'unknown' }} query={new URLSearchParams()} />);
    await expect.element(page.getByRole('heading', { level: 1 })).toMatchTextContent(/not here/);
    await expect
      .element(page.getByRole('link', { name: 'Go to Files' }))
      .toHaveAttribute('href', '#/files');
    await expectAccessible();
  });
});
