import { checkDbx, DbxError, openDbx, tidyPassphrase } from '@deedbox/app/src/core/dbx.ts';
import type { DbxProblem, LockedFile } from '@deedbox/app/src/core/dbx.ts';
import { safeFileName } from '@deedbox/app/src/core/fileName.ts';
import './unlock.css';

const PROBLEMS: Record<DbxProblem, string> = {
  'not-dbx':
    'This file is not a document that Deedbox has locked. Choose the file that ends in “.dbx”.',
  damaged: 'This file is damaged or incomplete. Download it again.',
  'too-large': 'This file is too large to be a document that Deedbox has locked.',
  passphrase:
    'The passphrase does not fit this file. Check each group. If it is right, the file may be damaged: download it again.',
};
const REVOKE_MS = 60_000;

function find<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`${selector} is missing`);
  return element;
}

const form = find<HTMLFormElement>('[data-unlock]');
const fileInput = find<HTMLInputElement>('#file');
const passphraseInput = find<HTMLInputElement>('#passphrase');
const drop = find<HTMLElement>('[data-drop]');
const progress = find<HTMLElement>('[data-progress]');
const done = find<HTMLElement>('[data-done]');

let isBusy = false;

function complain(input: HTMLInputElement, text: string): void {
  find(`#${input.id}-error`).textContent = text;
  if (text) input.setAttribute('aria-invalid', 'true');
  else input.removeAttribute('aria-invalid');
}

/** Only ever a download. A page that showed what somebody else has made could run it. */
function save({ bytes, name }: LockedFile): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
  link.download = safeFileName(name, 'Document');
  link.click();
  // Safari reads the address some time after the click.
  setTimeout(() => URL.revokeObjectURL(link.href), REVOKE_MS);
}

function showDone(file: LockedFile): void {
  const text = document.createElement('p');
  text.textContent = `“${safeFileName(file.name, 'Document')}” is unlocked. Look for it in your downloads.`;
  const again = document.createElement('button');
  again.type = 'button';
  again.className = 'button';
  again.textContent = 'Save it again';
  again.addEventListener('click', () => save(file));
  done.replaceChildren(text, again);
}

const problemOf = (error: unknown): DbxProblem =>
  error instanceof DbxError ? error.problem : 'damaged';

/** Tells what is wrong with a file before anybody types a passphrase for it. */
async function chosen(): Promise<void> {
  done.replaceChildren();
  complain(fileInput, '');
  const [file] = fileInput.files ?? [];
  if (!file) return;
  try {
    await checkDbx(file);
  } catch (error) {
    if (fileInput.files?.[0] === file) complain(fileInput, PROBLEMS[problemOf(error)]);
  }
}

async function unlock(): Promise<void> {
  const [file] = fileInput.files ?? [];
  const passphrase = tidyPassphrase(passphraseInput.value);
  complain(fileInput, file ? '' : 'Choose the locked file.');
  complain(passphraseInput, passphrase ? '' : 'Enter the passphrase.');
  if (!file || !passphrase) {
    (file ? passphraseInput : fileInput).focus();
    return;
  }
  done.replaceChildren();
  progress.hidden = false;
  try {
    const opened = await openDbx(file, passphrase);
    save(opened);
    showDone(opened);
  } catch (error) {
    const problem = problemOf(error);
    const input = problem === 'passphrase' ? passphraseInput : fileInput;
    complain(input, PROBLEMS[problem]);
    input.focus();
  } finally {
    progress.hidden = true;
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  if (isBusy) return;
  isBusy = true;
  void unlock().finally(() => (isBusy = false));
});
fileInput.addEventListener('change', () => void chosen());
passphraseInput.addEventListener('input', () => complain(passphraseInput, ''));

// A file that misses the field would replace the page.
for (const type of ['dragover', 'drop'] as const) {
  addEventListener(type, (event) => event.preventDefault());
}
drop.addEventListener('dragover', () => drop.classList.add('over'));
for (const type of ['dragleave', 'drop'] as const) {
  drop.addEventListener(type, () => drop.classList.remove('over'));
}
drop.addEventListener('drop', ({ dataTransfer }) => {
  if (!dataTransfer?.files.length) return;
  fileInput.files = dataTransfer.files;
  void chosen();
});

// Another site could lay its own page over this one and ask for the passphrase in its place.
const isFramed = window.top !== window.self;
form.hidden = isFramed;
find<HTMLElement>('[data-framed]').hidden = !isFramed;
