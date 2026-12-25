import type { Messages } from '../../i18n/messages.ts';

export default {
  title: 'Scan with the camera',
  titleReplace: 'New scan of {name}',
  keywords: 'photo camera paper pages pdf',
  sourceText:
    'Photograph the pages of a paper document, or choose photos you have. Deedbox straightens them and makes one PDF.',
  openScanner: 'Start a scan',

  intro:
    'Photograph each page on a plain background, or choose photos you have. Deedbox straightens the pages and makes one PDF.',
  goesTo: 'It goes to {place}.',
  goesToNew: 'It takes the place of the document that is there now.',
  inbox: 'the Inbox',
  takePhoto: 'Take a photo',
  choosePhotos: 'Choose photos',
  nextPhoto: 'Photograph the next page',
  morePhotos: 'Choose more photos',
  finding: { one: 'Looking for the page…', other: 'Looking for the pages in {n} photos…' },

  cannotAdd: 'You cannot add documents here.',
  chooseRecord: 'Choose a record',
  cannotReplace:
    'You cannot replace this document. It may have been moved, or you may only read it.',
  toFiles: 'Go to Files',
  offline:
    'You need a connection to save the scan. The pages stay on this device until then, and you can add more.',

  elsewhere: {
    one: 'This page is from a scan you did not finish. It was meant for another place.',
    other: 'These {n} pages are from a scan you did not finish. They were meant for another place.',
  },
  useHere: 'Use here',

  notAPhoto: '“{name}” cannot be opened as a photo.',
  heic: '“{name}” is a HEIC photo, which this browser cannot open. Save it as JPEG, or add it on your iPhone.',
  tooLarge: '“{name}” is larger than {size}.',

  pages: { one: '1 page', other: '{n} pages' },
  page: 'Page {n}',
  pagesHelp: 'Select a page to correct its corners.',
  added: {
    one: 'Page added. The scan has {n} page now.',
    other: 'Page added. The scan has {n} pages now.',
  },
  adjust: 'Correct the corners of page {n}',
  wholePhoto: 'No edges were found, so this is the whole photo.',
  turn: 'Turn page {n}',
  actionsFor: 'Actions for page {n}',
  retake: 'Take it again',
  remove: 'Delete',
  removed: 'Page {n} is deleted.',
  undo: 'Undo',
  opening: 'Opening your scan',

  cornersTitle: 'Corners of page {n}',
  cornersHelp:
    'Drag the corners to the corners of the page. With the keyboard, choose a corner with Tab and move it with the arrow keys. Hold Shift for larger steps.',
  cornerTopLeft: 'Top left corner',
  cornerTopRight: 'Top right corner',
  cornerBottomRight: 'Bottom right corner',
  cornerBottomLeft: 'Bottom left corner',
  cornerAt: '{x}% from the left, {y}% from the top',
  useWhole: 'Use the whole photo',
  photoOfPage: 'Photo of page {n}',
  done: 'Done',
  cornersFailed: 'The corners could not be saved.',

  document: 'The document',
  name: 'Name',
  defaultName: 'Scan {date}',
  look: 'Look of the pages',
  lookClean: 'Clean paper',
  lookCleanHelp: 'White paper without shadows, in color.',
  lookMono: 'Black and white',
  lookMonoHelp: 'For print and handwriting. Makes the smallest file.',
  lookPhoto: 'As photographed',
  lookPhotoHelp: 'For ID cards, photos and anything on dark paper.',

  save: 'Save to {place}',
  saveNew: 'Replace the old scan',
  deleteAll: 'Delete all pages',
  deleteAllTitle: 'Delete all pages?',
  deleteAllBody: 'The photos are deleted from this device. This cannot be undone.',
  making: 'Preparing page {n} of {total}…',
  saving: 'Saving the scan…',
  failed: 'The scan could not be saved. The pages are still here.',
  notKept: 'This page could not be kept on the device. Save the scan before you close Deedbox.',
  saved: '“{name}” is in {place}.',
  replaced: 'The new scan has taken the place of the old one.',
} as const satisfies Messages;
