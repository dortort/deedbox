import type { Messages } from '../../i18n/messages.ts';

export default {
  aboutAsking:
    'When you use Ask, your questions go there too, with your name and the records and document text that Deedbox looks up for the answer. Values that Deedbox hides are left out.',
  aboutBill:
    'You use {service} with your own account. It bills you there, and its rules decide how long it keeps the text.',
  aboutChrome: 'Chrome downloads its model once, if it has not done so yet.',
  aboutKey:
    'Your key is kept in Deedbox’s private app data in your Google Drive, never in this browser.',
  aboutLocal: 'The text of your documents stays on this device.',
  aboutRouter: 'OpenRouter passes the text on to the company that runs the model.',
  aboutText:
    'Deedbox reads what waits in the Inbox of your household, also what others have added and what is there already. The text of each of these documents goes from your browser to {host}, with the names, numbers and amounts in it. So does the text of a filed document when somebody has it read again or replaces it. Documents in Passwords and saved Family summaries are never sent.',
  aboutWebgpu:
    'The model is about 1 GB. Your browser downloads it once from huggingface.co and keeps it.',
  aboutWriting:
    'When you ask for a draft of a eulogy, your answers and the facts you tick go there too.',
  'bad-output': '{service} answered, but not in a way that Deedbox can use. Try another model.',
  'browser-blocked':
    '{service} does not accept requests from a browser for your organization. Use a key of another organization, or ask your administrator.',
  change: 'Change key or model',
  changeModel: 'Change model',
  changeTitle: 'Change {service}',
  checking: 'Asking {service}…',
  deleteBody:
    'The AI service is turned off on all your devices. The key still works at {service} until you delete it there.',
  deleteKey: 'Delete key',
  deleteTitle: 'Delete the key for {service}?',
  download: 'Download model',
  downloadFailed: 'The model could not be downloaded. Check your connection and the free space.',
  downloading: 'Downloading the model',
  elsewhere:
    '{service} is set up for your account, but it is off on this device. Nothing is sent from here until you turn it on.',
  elsewhereCloud:
    'While it is on, the text of the documents in the Inbox of your household goes to {host}, whoever added them.',
  failed: 'Your choice could not be saved. Check your connection and try again.',
  forget: 'Stop using it everywhere',
  forgetFailed: 'It could not be turned off everywhere. Check your connection and try again.',
  hereCloud:
    'The text of the documents in the Inbox of your household goes to {host}, whoever added them.',
  hereDevice: 'The text of your documents stays on this device.',
  intro:
    'Deedbox can suggest where to file a document without sending it anywhere. An AI service also fills in details and shows the page it found them on. You review everything before it is saved.',
  key: 'API key',
  keyHelp: 'Use a key that is only for Deedbox and has a spending limit.',
  keyKept: 'Leave it empty to keep the key you have.',
  keyNeeded: 'Paste the key from {service}.',
  keyPage: 'Create a key at {service}',
  loadFailed: 'Your choice could not be loaded. Check your connection.',
  model: 'Model',
  modelHelp: 'The name of a model that {service} offers.',
  modelLine: 'Model: {model}',
  modelNeeded: 'Enter the name of a model.',
  notAccepted:
    '{service} did not accept the request. Check the key, the name of the model and whether your account has credit.',
  notWorking: 'Not working',
  offHere: 'Off on this device',
  offline: '{service} could not be reached. Check your connection.',
  on: 'On',
  others: 'Use another one',
  placeCloud: 'Sends text to {host}',
  placeDevice: 'Reads on this device',
  privacy: 'What each service receives',
  rate: '{service} is busy, or you have reached the limit of your account. Try again later.',
  refused: '{service} refused to answer. Try another model.',
  removed: 'Model deleted',
  removeFailed: 'The model could not be deleted.',
  removeModel: 'Delete the downloaded model',
  save: 'Save',
  setUp: 'Set up',
  setUpService: 'Set up {service}',
  test: 'Test',
  title: 'Reading documents with AI',
  'too-long': '{service} could not take the test. Try another model.',
  tryAgain: 'Try again',
  turnOff: 'Turn off on this device',
  turnOn: 'Turn on',
  turnOnHere: 'Turn on {service} on this device',
  turnOnTitle: 'Turn on {service}',
  unavailable: 'Not available in this browser',
  waiting: 'Reconnect with Google to see and change your choice.',
  works: '{service} works.',
} as const satisfies Messages;
