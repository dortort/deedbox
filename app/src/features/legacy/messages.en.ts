import type { Messages } from '../../i18n/messages.ts';

export default {
  title: 'Legacy access',
  intro:
    'Choose somebody who should get the documents of your household when you can no longer give them. Google then sends them a download, once your account has been unused for a time that you set.',
  introShared:
    'Choose somebody who should be able to go on when you no longer can. This household is in a shared drive, which Google does not release to anybody. So the person needs access now.',
  onlyOwner:
    'Only the owner of the household can set this up, because it is about the owner’s Google account.',
  onlyOwnerShared: 'Only the owner of the household can set this up.',
  readOnly: 'You cannot change this while your household can only be read.',
  failed: 'That was not saved. Try again.',

  reviewTitle: 'Check your legacy access',
  review:
    'It is a year since you checked this. Is {name} still the right person? Does Google still have the right address and mobile number, and is the time right? If so, confirm it for another year.',
  reviewShared:
    'It is a year since you checked this. Is {name} still the right person, and can they still open the household? If so, confirm it for another year.',
  reviewCard: 'It is a year since you checked that {name} would get your documents.',
  reviewOpen: 'Check it now',
  stillRight: 'Everything is still right',
  confirmedAgain: 'Confirmed for another year.',

  who: 'Who it is for',
  nobody: 'You have not named anybody yet. They will not hear from Deedbox or Google now.',
  nobodyByOwner: 'The owner has not named anybody yet.',
  name: 'Name somebody',
  record: 'Open their record',
  noAccess: 'No access now',
  full: 'Has full access',
  partial: 'Has partial access',
  toldByOwner: 'The owner arranges what they get later.',
  change: 'Change',
  remove: 'Remove',
  removeTitle: 'Remove {name}?',
  removeBody:
    'Deedbox forgets this arrangement. If you have added {name} in the Inactive Account Manager, remove them there too. Otherwise they still get the download.',
  removeShared: 'Deedbox forgets this arrangement. Access that {name} has stays as it is.',
  removed: '{name} is no longer named.',

  dialogNew: 'Name somebody',
  dialogChange: 'Change who it is for',
  dialogHelp:
    'This gives them no access, and nobody tells them about it. You may want to do that yourself.',
  dialogOther:
    'If you name somebody else, also remove {name} in Google’s Inactive Account Manager. Otherwise both get the download.',
  person: 'Their record',
  personHelp:
    'With a record, Deedbox adds a yearly reminder to it once the setup is done. Everybody who can see the record sees the reminder, which does not say what it is about.',
  personName: 'Name',
  personNameNeeded: 'Enter a name',
  email: 'Email address',
  emailHelp: 'Use the same address in Google’s settings.',
  emailOwn: 'This is your own address. Name somebody else.',
  save: 'Save',

  setup: 'Set it up with Google',
  setupShared: 'Give them access',
  first: 'Name somebody first.',
  setupIntro:
    'Google does this with its Inactive Account Manager. Deedbox cannot set it up or look into it for you, so go through these steps there and tick them here.',
  openManager: 'Open Inactive Account Manager',
  opensTab: '(opens in a new tab)',
  stepWait: 'I chose how long Google waits',
  stepWaitHelp: 'Google warns you by text message and email a month before the time is up.',
  stepPerson: 'I added {name} with their mobile number',
  stepPersonHelp:
    'Use the address {email}. Google checks with a code to the number that it is them.',
  stepDrive: 'I ticked Drive in the list of data',
  stepDriveHelp: 'They then get everything that you own in Google Drive, not only this household.',
  stepKeep: 'I did not choose to delete my account',
  stepKeepHelp:
    'When Google deletes your account, this household is gone for everyone. Choose it only if you want that.',
  wait: 'How long does Google wait?',
  waitNeeded: 'Choose the time that you set at Google',
  ticksNeeded: 'Go through all the steps first. Something is not ticked yet.',
  setUp: 'I have set this up',
  isSetUp: 'Set up',
  setUpOn: 'You confirmed on {date} that this is set up. Google waits {wait}.',
  setUpShared: 'You confirmed on {date} that this is set up.',
  cannotGoOn:
    '{name} does not have Full access without an end date now, so they could not go on for you. Change that under People.',
  didSetUp: 'Saved. Deedbox asks you again in a year.',
  again: 'Go through the steps again',
  stepMember: 'I gave {name} Full access',
  stepMemberHelp:
    'Invite {email} under People. In a shared drive this covers the whole drive. It has to have no end date.',
  openPeople: 'Open People',
  stepAdmin: 'I know what happens to the shared drive after me',
  stepAdminHelp:
    'If it belongs to a company, a school or another organisation, ask its administrator.',

  kit: 'Print the kit',
  kitIntro:
    'The kit has a page for you with this checklist, and a page for {name} that says how to get the documents. It works without Deedbox. Print it and keep it with your will, or give it to {name}.',
  kitSummary:
    'Deedbox saves a new Family summary to your household first, because the kit tells {name} to begin with it.',
  sensitive: 'Include sensitive details in the Family summary',
  sensitiveHelp:
    'These are account numbers, passport numbers, codes and passwords. Everyone who can open the folder of your household can read them there. The kit itself has none.',
  locked:
    'You have locked fields. The summary shows them as “Locked”. Put the recovery sheet with the kit, because nobody can read them without it.',
  make: 'Make the kit',
  makeAgain: 'Make a new kit',
  madeOn: 'Last made on {date}.',
  notMade: 'You have not made the kit for this setup yet.',
  preparing: 'Saving the Family summary…',
  writing: 'Writing the kit…',
  stay: 'Stay on this screen until it is done.',
  cancel: 'Cancel',
  kitFile: 'Legacy kit.pdf',
  didMake: 'The kit is in your downloads. Print it from there.',
  kitFailed: 'The kit could not be made. Try again.',

  know: 'Good to know',
  knowCopy:
    'The person gets a copy to download, not access to your household. Google keeps the download for 3 months.',
  knowAll:
    'The download has everything that you own in Google Drive, also the documents of Passwords.',
  knowOthers:
    'Documents that others in your household have added belong to their Google accounts. They are probably not in the download.',
  knowLocked:
    'Locked fields stay encrypted in the download. Nobody can read them without the recovery sheet or your passphrase.',
  knowDeleted:
    'If your Google account is deleted, the household is gone for everyone. Others in it can make an export before that.',
  knowPersonal:
    'Google made this for personal accounts. With an account from work or school, ask the administrator.',
  knowNow: 'If you trust somebody already, you can give them Full access now, under People.',
  knowSharedStays:
    'The documents belong to the shared drive and stay there when you leave it or your account ends.',
  knowSharedLocked:
    'Locked fields can only be read with the passphrase or the recovery sheet. Put the sheet with the kit.',

  reminder: 'Yearly look at your arrangements',
  didName: 'named a legacy contact',
  didRemove: 'removed the legacy contact',
  didConfirm: 'confirmed the setup of legacy access',
  didKit: 'made the legacy kit',
  didChange: 'changed legacy access',
} as const satisfies Messages;
