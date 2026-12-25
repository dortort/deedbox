import type { Messages } from '../../i18n/messages.ts';

export default {
  title: 'Legacy kit',
  footer: 'Legacy kit of {name}',
  madeOn: 'Made on {date} by {owner} for {name}',
  months: { one: '{n} month', other: '{n} months' },

  forOwner: 'For {owner}: what to set up',
  ownerIntro:
    'Work through this list once, and look at it again every year. Keep this page yourself.',
  chooseWait:
    'Open Google’s Inactive Account Manager at {address}. Choose how long Google should wait after you last used your account: {waits}. Google warns you by text message and email a month before.',
  choseWait:
    'Open Google’s Inactive Account Manager at {address}. Check that Google waits {wait} after you last used your account, as you noted in Deedbox. Google warns you by text message and email a month before.',
  addPerson:
    'Add {name} there, with the address {email} and their mobile number. In the list of data, tick Drive. They then get everything you own in Google Drive, not only this household.',
  noDelete:
    'Leave the choice to delete your account off, unless you really mean it. Deleting the account also deletes this household, for everyone in it.',
  recovery:
    'You have locked fields. Put the recovery sheet with this kit. Without the sheet or your passphrase, nobody can read these fields.',
  give: 'Give the next page to {name}, or keep it with your will.',
  others:
    'Documents that other people have added belong to their Google accounts. They are probably not in the download, but those people have them.',

  forPerson: 'For {name}: how to get the documents',
  personIntro:
    '{owner} keeps the papers of “{household}” in Google Drive and wants you to have a copy one day. You do not need Deedbox for it.',
  nothingYet:
    'Nothing happens while {owner} uses their Google account. If it has not been used for {wait}, Google sends you an email at {email}. The email says that it was sent automatically for {owner}.',
  anyWait: 'the time that {owner} has set',
  follow:
    'Follow the link in that email. Google sends a code to your mobile phone to make sure that it is you. If your address or your number changes before then, tell {owner}.',
  inTime: 'Download everything within 3 months of the email. After that the link no longer works.',
  unpack:
    'Unzip the download. If there are several files, unzip them all into the same place. Look for the folder “{household}”, which may be inside a folder called “Drive”.',
  start:
    'Start with the file “Family summary.pdf” in that folder. It lists every record and the documents that belong to it. The other folders are the categories, such as Finance, Insurance and Legal. In each there is a folder for every record, with the original documents in it.',
  personRecovery:
    'Some details appear as “Locked”. The download has them in encrypted form. They can only be read with the recovery sheet that comes with this kit, and with technical help.',
  ownVault:
    'To go on using Deedbox, create a household of your own at {address} and add the documents.',
  noEmail:
    'If no email ever arrives, Google has a way for relatives and legal representatives to ask for data: {address}',

  sharedIntro:
    '“{household}” is in a shared drive. Google’s Inactive Account Manager does not cover it, so {name} needs access now.',
  sharedAdd:
    'In Deedbox, give {name} Full access to the household, with the address {email}. In a shared drive this covers the whole drive.',
  sharedHas:
    '{name} has access to the household already. Check that it is Full access and has no end date.',
  sharedAdmin:
    'If the shared drive belongs to a company, a school or another organisation, ask its administrator what happens to the drive after you leave.',
  sharedPersonIntro:
    '{owner} keeps the papers of “{household}” in a shared drive in Google Drive and wants you to be able to use them.',
  sharedOpen:
    'Sign in at drive.google.com with {email}. Under Shared drives, look for the folder “{household}”.',
  sharedDeedbox: 'You can also open the household in Deedbox, at {address}, with the same account.',
  sharedRecovery:
    'Some details appear as “Locked”. In Deedbox you can unlock them with the recovery sheet that comes with this kit.',
  sharedHelp:
    'If you cannot see the folder, ask somebody else who manages the shared drive. If it belongs to an organisation, ask its administrator.',
  sharedCopy: 'Make a copy of what you need, in case the shared drive is closed one day.',
} as const satisfies Messages;
