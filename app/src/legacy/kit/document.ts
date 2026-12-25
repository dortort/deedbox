import { formatInstant } from '../../i18n/format.ts';
import { locale } from '../../i18n/messages.ts';
import type { PdfBlock, PdfDoc, PdfRun } from '../../pdf/doc.ts';
import { t } from './strings.ts';

/** Where Google offers it. There is no API for it, so the app can only lead there. */
export const INACTIVE_ACCOUNT_MANAGER = 'https://myaccount.google.com/inactive';
const FOR_RELATIVES = 'https://support.google.com/accounts/troubleshooter/6357590';
/** What Google offers to choose from, in months. */
export const WAITS: readonly number[] = [3, 6, 12, 18];

export interface Kit {
  owner: string;
  household: string;
  name: string;
  email: string;
  hasAccess: boolean;
  waitMonths: number | null;
  /** The household is in a shared drive. */
  isShared: boolean;
  isLocked: boolean;
  /** The address of the app. */
  app: string;
  madeAt: string;
}

const heading = (level: 1 | 2, text: string): PdfBlock => ({ kind: 'heading', level, text });
const paragraph = (text: string): PdfBlock => ({ kind: 'paragraph', runs: [{ text }] });
export const monthsText = (n: number): string => t('months', { n });

/** Whole enough to be typed from paper, without what every browser adds by itself. */
const typed = (url: string) => url.replace(/^https:\/\//, '').replace(/[#/]+$/, '');

/** The address in a sentence becomes a link, for those who read the kit on a screen. */
function linked(text: string, url: string): PdfRun[] {
  const [before = '', after = ''] = text.split(typed(url));
  return [{ text: before }, { text: typed(url), link: url }, { text: after }].filter(
    (run) => run.text !== '',
  );
}

const steps = (items: (PdfRun[] | string)[]): PdfBlock => ({
  kind: 'list',
  ordered: true,
  items: items.map((item) => (typeof item === 'string' ? [{ text: item }] : item)),
});

function waitStep({ waitMonths }: Kit): PdfRun[] {
  const address = typed(INACTIVE_ACCOUNT_MANAGER);
  const waits = new Intl.ListFormat(locale.value, { type: 'disjunction' }).format(
    WAITS.map(monthsText),
  );
  const text =
    waitMonths === null
      ? t('chooseWait', { address, waits })
      : t('choseWait', { address, wait: monthsText(waitMonths) });
  return linked(text, INACTIVE_ACCOUNT_MANAGER);
}

function ownerSteps(kit: Kit): (PdfRun[] | string)[] {
  const { email, hasAccess, household, isLocked, isShared, name } = kit;
  const last = [...(isLocked ? [t('recovery')] : []), t('give', { name })];
  if (isShared) {
    return [
      `${t('sharedIntro', { household, name })} ${hasAccess ? t('sharedHas', { name }) : t('sharedAdd', { email, name })}`,
      t('sharedAdmin'),
      ...last,
    ];
  }
  return [waitStep(kit), t('addPerson', { email, name }), t('noDelete'), ...last];
}

function personSteps(kit: Kit): (PdfRun[] | string)[] {
  const { app, email, household, isLocked, isShared, owner, waitMonths } = kit;
  const locked = isLocked ? [t(isShared ? 'sharedRecovery' : 'personRecovery')] : [];
  const own = linked(t(isShared ? 'sharedDeedbox' : 'ownVault', { address: typed(app) }), app);
  if (isShared) {
    return [
      t('sharedOpen', { email, household }),
      t('start'),
      own,
      ...locked,
      t('sharedHelp'),
      t('sharedCopy'),
    ];
  }
  const wait = waitMonths === null ? t('anyWait', { owner }) : monthsText(waitMonths);
  return [
    t('nothingYet', { email, owner, wait }),
    t('follow', { owner }),
    t('inTime'),
    t('unpack', { household }),
    t('start'),
    ...locked,
    own,
    linked(t('noEmail', { address: typed(FOR_RELATIVES) }), FOR_RELATIVES),
  ];
}

/** One page to work through, and one to hand over. The second must do without Deedbox. */
export function kitDoc(kit: Kit): PdfDoc {
  const { household, isShared, name, owner } = kit;
  const date = formatInstant(kit.madeAt);
  return {
    title: t('title'),
    footer: t('footer', { name: household }),
    blocks: [
      heading(1, t('title')),
      heading(2, household),
      paragraph(t('madeOn', { date, name, owner })),
      heading(2, t('forOwner', { owner })),
      paragraph(t('ownerIntro')),
      steps(ownerSteps(kit)),
      ...(isShared ? [] : [paragraph(t('others'))]),
      { kind: 'pageBreak' },
      heading(1, t('forPerson', { name })),
      paragraph(t(isShared ? 'sharedPersonIntro' : 'personIntro', { household, owner })),
      steps(personSteps(kit)),
    ],
  };
}
