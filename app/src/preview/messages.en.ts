import type { Messages } from '../i18n/messages.ts';

export default {
  broken: 'This file is damaged, or not what its name says.',
  document: 'Document',
  download: 'Download',
  image: 'Picture of {name}',
  loading: 'Getting the document from Google Drive',
  next: 'Next page',
  noPreview: 'There is no preview for this kind of file. Download it to open it.',
  notHere: 'You are offline, and this document is not on this device.',
  ofPages: { one: 'of {n}', other: 'of {n}' },
  page: 'Page',
  pageOf: 'Page {page} of {n}',
  password: 'This PDF is protected with a password. Download it to open it.',
  previous: 'Previous page',
  textCut: 'Only the beginning of this file is shown. Download it to read all of it.',
  tooLarge: 'This file is too large to show here. Download it to open it.',
  tryAgain: 'Try again',
  unavailable: 'The document could not be loaded.',
  unnamed: 'file',
} as const satisfies Messages;
