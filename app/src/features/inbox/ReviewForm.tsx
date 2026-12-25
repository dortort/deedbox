import type { FieldDef } from '@deedbox/registry';
import type { ComponentChildren, VNode } from 'preact';
import { useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { LockedFields } from '../../core/errors.ts';
import { accept, accountsFrom, filledBy } from '../../inbox/accept.ts';
import type { ReadState } from '../../inbox/extraction.ts';
import { readAgain } from '../../inbox/read.ts';
import { offeredRecords, replacedBy } from '../../inbox/plan.ts';
import type { Decision, Field } from '../../inbox/plan.ts';
import {
  decisionOf,
  NEW,
  NONE,
  placeIn,
  reminderKey,
  shownFor,
  startDraft,
  typesFor,
  undecided,
  withType,
} from '../../inbox/review.ts';
import type { Draft, Row, Shown, ShownAccount } from '../../inbox/review.ts';
import { FieldInput } from '../../forms/FieldInput.tsx';
import { valueText } from '../../forms/values.ts';
import { formatDate } from '../../i18n/format.ts';
import { locale, registryLabel } from '../../i18n/messages.ts';
import type { Suggestion } from '../../pipeline/types.ts';
import { attempt } from '../../shell/attempt.ts';
import { Link, navigate } from '../../shell/router.ts';
import { toast } from '../../shell/toasts.tsx';
import { Banner } from '../../ui/Banner.tsx';
import { Button } from '../../ui/Button.tsx';
import { Card } from '../../ui/Card.tsx';
import { Checkbox } from '../../ui/Checkbox.tsx';
import { Combobox } from '../../ui/Combobox.tsx';
import { Select } from '../../ui/Select.tsx';
import { StickyFooter } from '../../ui/StickyFooter.tsx';
import { TextArea } from '../../ui/TextArea.tsx';
import { TextInput } from '../../ui/TextInput.tsx';
import { useUnsaved } from '../../ui/useUnsaved.ts';
import { fieldLock, requestUnlock } from '../../vault/fieldLock.ts';
import type { Page, VaultFile } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { findDuplicateOf } from '../../vault/ops/files.ts';
import { deleteFiles } from './acting.tsx';
import { newTitle, recordName, typeName } from './names.ts';
import {
  folderOptions,
  insideOf,
  kindOptions,
  openRecords,
  optionFor,
  recordOption,
} from './records.ts';
import { t } from './strings.ts';
import styles from './inbox.module.css';

/** Where in the document a value was found. */
export interface Quote {
  page: number;
  quote: string | null;
}

export function ReviewForm(p: {
  vault: OpenVault;
  file: VaultFile;
  suggestion: Suggestion | undefined;
  fields: readonly Field[];
  error: string | null;
  state: ReadState;
  onQuote: (quote: Quote) => void;
  onAccepting: (isAccepting: boolean) => void;
  /** Leaves everything as it is, for a document that is filed already. */
  onKeep: (() => void) | null;
  onEdit: () => void;
  onReadAgain: () => void;
}): VNode {
  const { error, fields, file, onKeep, onQuote, suggestion, vault } = p;
  const [draft, setDraft] = useState(() => startDraft(vault, file, suggestion, newTitle));
  const [wrong, setWrong] = useState<ReadonlySet<string>>(new Set());
  /** How often somebody has tried to file it while something was missing. */
  const [refusals, setRefusals] = useState(0);
  const isChecked = refusals > 0;
  const [work, setWork] = useState<'accept' | 'delete' | 'read' | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  // Together with the marks. A moment later somebody may be typing elsewhere already.
  useLayoutEffect(() => {
    if (refusals === 0) return;
    const field = formRef.current?.querySelector<HTMLElement>(
      '[aria-invalid=true], [data-missing] input',
    );
    field?.focus();
    // What is missing is said below it, where the buttons would cover it.
    field?.scrollIntoView({ block: 'center' });
  }, [refusals]);
  const [isDirty, setDirty] = useState(false);
  useUnsaved(isDirty);
  const edit = (by: (before: Draft) => Draft) => {
    p.onEdit();
    setDirty(true);
    setDraft(by);
  };
  const change = (part: Partial<Draft>) => edit((before) => ({ ...before, ...part }));

  const shown = shownFor(vault, draft, suggestion, fields, newTitle);
  const decision = decisionOf(file, draft, shown, suggestion);
  const isWrong = shown.rows.some(({ def }) => wrong.has(def.key));
  const mayChange = vault.editable.value && file.can.canEdit;
  const double = findDuplicateOf(vault, file.id);

  const during = async (kind: NonNullable<typeof work>, run: () => Promise<unknown>) => {
    setWork(kind);
    await run();
    setWork(null);
  };
  /** False when the person has to look again, or did not unlock what is to be locked. */
  const mayWrite = async ({ account, fields: chosen }: Decision): Promise<boolean> => {
    const isSecret = Boolean(account?.number) || chosen.some(({ sensitive }) => sensitive);
    if (!isSecret || !vault.model.locked.peek() || fieldLock.peek()) return true;
    const isOpen = (await requestUnlock.peek()?.()) ?? false;
    // Unlocking also shows what nobody has looked at yet.
    return isOpen && shown.sealed.length === 0;
  };
  const carryOut = async (decided: Decision) => {
    try {
      const pageId = await accept(vault, file.id, decided);
      if (pageId === null) return navigate('/inbox');
      const record = recordName(vault, pageId);
      const name = vault.model.files.peek().get(file.id)?.item.name ?? file.item.name;
      const href = `/p/${pageId}`;
      toast(t('accepted', { name, record }), {
        action: { label: t('open'), run: () => navigate(href) },
      });
      navigate(onKeep ? href : '/inbox');
    } catch (problem) {
      if (!(problem instanceof LockedFields)) throw problem;
      toast(t('acceptLocked'));
    }
  };
  const submit = () => {
    if (!decision || isWrong) {
      setRefusals((n) => n + 1);
      return;
    }
    void during('accept', async () => {
      if (!(await mayWrite(decision))) return;
      p.onAccepting(true);
      await attempt(() => carryOut(decision), t('acceptFailed'));
      p.onAccepting(false);
    });
  };
  const readOnceMore = () =>
    during('read', async () => {
      if (await attempt(() => readAgain(vault, file.id), t('readAgainFailed'))) p.onReadAgain();
    });
  const remove = () =>
    during('delete', async () => {
      if (await deleteFiles(vault, [file])) navigate('/inbox');
    });

  const againButton = (
    <Button
      variant="quiet"
      icon="refresh"
      busy={work === 'read'}
      disabled={!mayChange}
      onClick={() => void readOnceMore()}
    >
      {t('readAgain')}
    </Button>
  );

  return (
    <form
      ref={formRef}
      class={styles.form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (work === null) submit();
      }}
    >
      {double && (
        <Banner tone="warn" action={<Link href={`/f/${double.id}`}>{t('openFiled')}</Link>}>
          {t('alreadyFiledHelp', {
            record: recordName(vault, double.pageId),
            name: double.item.name,
          })}
        </Banner>
      )}
      <ReadNote error={error} state={p.state} suggestion={suggestion} />
      <About
        draft={draft}
        suggestion={suggestion}
        change={change}
        setDraft={edit}
        actions={againButton}
      />
      <Where
        vault={vault}
        file={file}
        draft={draft}
        shown={shown}
        suggestion={suggestion}
        isChecked={isChecked}
        change={change}
      />
      {shown.account && (
        <ServiceAccount
          draft={draft}
          account={shown.account}
          isChecked={isChecked}
          change={change}
          onQuote={onQuote}
        />
      )}
      <Details
        draft={draft}
        shown={shown}
        isChecked={isChecked}
        againButton={againButton}
        change={change}
        onQuote={onQuote}
        onProblem={(key, isBad) => {
          const next = new Set(wrong);
          if (isBad) next.add(key);
          else next.delete(key);
          setWrong(next);
        }}
      />
      <Extras draft={draft} shown={shown} change={change} />
      {isChecked && (!decision || isWrong) && <Banner tone="danger">{t('cannotFile')}</Banner>}
      <StickyFooter>
        {onKeep ? (
          <Button onClick={onKeep}>{t('keepAsIs')}</Button>
        ) : (
          <Button
            icon="trash"
            busy={work === 'delete'}
            disabled={!mayChange}
            onClick={() => void remove()}
          >
            {t('delete')}
          </Button>
        )}
        <Button type="submit" variant="primary" busy={work === 'accept'} disabled={!mayChange}>
          {onKeep ? t('save') : double ? t('acceptAnyway') : t('accept')}
        </Button>
      </StickyFooter>
    </form>
  );
}

const OTHER = 'other';

type Change = (part: Partial<Draft>) => void;

/** Why there is no suggestion, or less than there could be. */
function ReadNote(p: {
  error: string | null;
  state: ReadState;
  suggestion: Suggestion | undefined;
}): VNode | null {
  const { error, state, suggestion } = p;
  if (state === 'off') return <Banner>{t('suggestionsOffHelp')}</Banner>;
  if (error === 'password') return <Banner tone="warn">{t('failedPassword')}</Banner>;
  if (error === 'unavailable') return <Banner tone="warn">{t('failedUnavailable')}</Banner>;
  if (error === 'refused') return <Banner tone="warn">{t('failedRefused')}</Banner>;
  if (error === 'interrupted') return <Banner tone="warn">{t('failedInterrupted')}</Banner>;
  if (error?.startsWith('ai:')) return <Banner tone="warn">{t('aiFailed')}</Banner>;
  if (state === 'failed') return <Banner tone="warn">{t('failedBroken')}</Banner>;
  if (suggestion?.types.length === 0) return <Banner>{t('noSuggestionHelp')}</Banner>;
  return null;
}

function About(p: {
  draft: Draft;
  suggestion: Suggestion | undefined;
  change: Change;
  setDraft: (change: (before: Draft) => Draft) => void;
  actions: ComponentChildren;
}): VNode {
  const { change, draft, setDraft, suggestion } = p;
  const candidates = (suggestion?.types ?? []).slice(0, 3).map(({ id }) => id);
  const [picked, setPicked] = useState(
    candidates.length < 2 || (draft.docType !== null && !candidates.includes(draft.docType))
      ? OTHER
      : draft.docType,
  );
  const choose = (id: string | null) => setDraft((before) => withType(before, id, suggestion));
  return (
    <Card title={t('document')} actions={p.actions}>
      <div class={styles.fields}>
        {candidates.length > 1 && (
          <Choice
            legend={t('unsure')}
            help={t('unsureHelp')}
            value={picked}
            options={[
              ...candidates.map((id) => ({ value: id, label: typeName(id) })),
              { value: OTHER, label: t('typeOther') },
            ]}
            onChange={(id) => {
              setPicked(id);
              if (id !== OTHER) choose(id);
            }}
          />
        )}
        {picked === OTHER && (
          <Combobox
            label={t('documentType')}
            options={kindOptions('documents', (id) => candidates.includes(id))}
            value={draft.docType}
            onChange={choose}
          />
        )}
        <TextInput label={t('name')} value={draft.title} onChange={(title) => change({ title })} />
        <TextArea
          label={t('summary')}
          rows={2}
          value={draft.summary}
          onChange={(summary) => change({ summary })}
        />
      </div>
    </Card>
  );
}

/** Another record has folders and accounts of its own. */
const ELSEWHERE = { inside: null, account: null } as const;

const hasFilledIn = (v: OpenVault, page: Page, { id }: VaultFile) =>
  filledBy(page, id).length > 0 || accountsFrom(v, page, id).length > 0;

function Where(p: {
  vault: OpenVault;
  file: VaultFile;
  draft: Draft;
  shown: Shown;
  suggestion: Suggestion | undefined;
  /** Whether to say what is missing. */
  isChecked: boolean;
  change: Change;
}): VNode {
  const { change, draft, file, isChecked, shown, suggestion, vault } = p;
  const { account, page, type } = shown;
  // The bills of an account have a folder of their own.
  const hasFolder = !account || account.choice === NONE;
  const isNew = draft.target === NEW;
  const offered = suggestion ? offeredRecords(vault, suggestion) : [];
  const records = [...offered, ...openRecords(vault).filter((one) => !offered.includes(one))];
  const inside = placeIn(type, draft);
  const folders = folderOptions(vault, page, type);
  const replaced = page
    ? replacedBy(vault, { pageId: page.id, ...inside }, file.id, draft.docType)
    : [];
  const left = vault.model.pages.value.get(file.pageId ?? '');
  const isLeaving = left !== undefined && left !== page && hasFilledIn(vault, left, file);
  const fitting = typesFor(draft.docType, draft.type);
  return (
    <Card title={t('place')}>
      <div class={styles.fields}>
        <Combobox
          label={t('record')}
          required
          options={[
            { value: NEW, label: t('newRecord'), hint: t('newRecordHint') },
            ...records.map(recordOption),
          ]}
          value={draft.target}
          error={isChecked && draft.target === null ? t('chooseRecord') : null}
          onChange={(target) => change({ target, ...ELSEWHERE })}
        />
        {isNew && (
          <>
            <Combobox
              label={t('ofRecord')}
              required
              options={kindOptions('types', (id) => fitting.includes(id))}
              value={draft.type}
              error={isChecked && !type ? t('chooseTypeOfRecord') : null}
              onChange={(id) => change({ type: id, ...ELSEWHERE })}
            />
            <TextInput
              label={t('newTitle')}
              required
              value={shown.newTitle}
              error={isChecked && !shown.newTitle.trim() ? t('chooseTitle') : null}
              onChange={(title) => change({ newTitle: title })}
            />
          </>
        )}
        {type && hasFolder && folders.length > 1 && (
          <Select
            label={t('folder')}
            required
            options={folders}
            value={optionFor(vault, page, inside)}
            onChange={(option) => change({ inside: insideOf(option) })}
          />
        )}
        {replaced.map(({ id, item }) => (
          <p key={id} class={styles.note}>
            {t('replaceMoves', { name: item.name })}
          </p>
        ))}
        {isLeaving && (
          <Checkbox
            label={t('forget', { record: left.title })}
            checked={draft.forget}
            onChange={(forget) => change({ forget })}
          />
        )}
      </div>
    </Card>
  );
}

/** The account with the company that a bill belongs to, whose folder it goes into. */
function ServiceAccount(p: {
  draft: Draft;
  account: ShownAccount;
  /** Whether to say what is missing. */
  isChecked: boolean;
  change: Change;
  onQuote: (quote: Quote) => void;
}): VNode {
  const { account, change, draft, isChecked, onQuote } = p;
  const { accounts, choice, keeps, name, rows, same } = account;
  return (
    <Card title={t('account')}>
      <div class={styles.fields}>
        <Select
          label={t('accountOf')}
          {...(choice !== NONE && { help: t('accountHelp') })}
          required
          options={[
            ...accounts.map((one) => ({ value: one.id, label: one.name })),
            { value: NEW, label: t('accountNew') },
            { value: NONE, label: t('accountNone') },
          ]}
          value={choice ?? ''}
          error={isChecked && choice === null ? t('chooseAccount') : null}
          onChange={(chosen) => change({ account: chosen })}
        />
        {choice === NEW && (
          <TextInput
            label={t('accountName')}
            help={t('accountNameHelp')}
            required
            maxLength={100}
            value={name}
            error={isChecked && !name.trim() ? t('chooseAccountName') : null}
            onChange={(accountName) => change({ accountName })}
          />
        )}
        {rows.map((row) => (
          <Detail
            key={`${choice}/${row.def.key}`}
            row={row}
            takes="document"
            isMissing={false}
            onChange={(value) => change({ values: { ...draft.values, [row.def.key]: value } })}
            onTake={() => {}}
            onProblem={() => {}}
            onQuote={onQuote}
          />
        ))}
        {same.length > 0 && <p class={styles.note}>{t('accountHas', { fields: names(same) })}</p>}
        {keeps && (
          <p class={styles.note}>
            {t(keeps === 'locked' ? 'accountNumberLocked' : 'accountNumberStays')}
          </p>
        )}
      </div>
    </Card>
  );
}

function Details(p: {
  draft: Draft;
  shown: Shown;
  isChecked: boolean;
  againButton: VNode;
  change: Change;
  onQuote: (quote: Quote) => void;
  onProblem: (key: string, isWrong: boolean) => void;
}): VNode | null {
  const { againButton, change, draft, shown } = p;
  const { leftOut, others, rows, same, sealed, type } = shown;
  const isLocked = fieldLock.value === null;
  const missing = undecided(draft, shown);
  const differing = rows.filter(({ comparison: { state } }) => state !== 'new');
  if (!type) return null;
  return (
    <Card
      title={t('details')}
      actions={
        differing.length > 1 && (
          <Button
            variant="quiet"
            onClick={() =>
              change({
                takes: {
                  ...draft.takes,
                  ...Object.fromEntries(differing.map(({ def }) => [def.key, 'document' as const])),
                },
              })
            }
          >
            {t('useAll')}
          </Button>
        )
      }
    >
      <div class={styles.fields}>
        {rows.length > 0 && <p class={styles.note}>{t('detailsHelp')}</p>}
        {rows.map((row) => (
          <Detail
            // A field of another record may be of another kind.
            key={`${type.id}/${row.def.key}`}
            row={row}
            takes={draft.takes[row.def.key]}
            isMissing={p.isChecked && missing.includes(row.def)}
            onChange={(value) => change({ values: { ...draft.values, [row.def.key]: value } })}
            onTake={(side) => change({ takes: { ...draft.takes, [row.def.key]: side } })}
            onProblem={(isWrong) => p.onProblem(row.def.key, isWrong)}
            onQuote={p.onQuote}
          />
        ))}
        {same.length > 0 && <p class={styles.note}>{t('alreadyThere', { fields: names(same) })}</p>}
        {sealed.length > 0 && (
          <Banner tone="warn" action={isLocked ? <UnlockButton /> : againButton}>
            {t(isLocked ? 'sealed' : 'sealedForGood', { fields: names(sealed) })}
          </Banner>
        )}
        {leftOut.length > 0 && (
          <Banner tone="warn" action={isLocked ? <UnlockButton /> : againButton}>
            {t(isLocked ? 'leftOut' : 'leftOutOpen', { fields: names(leftOut) })}
          </Banner>
        )}
        {others.length > 0 && (
          <Combobox
            // Each choice empties it for the next.
            key={draft.added.length}
            label={t('addDetail')}
            options={others.map(({ key, label }) => ({ value: key, label: registryLabel(label) }))}
            value={null}
            onChange={(key) => key !== null && change({ added: [...draft.added, key] })}
          />
        )}
      </div>
    </Card>
  );
}

function UnlockButton(): VNode | null {
  const unlock = requestUnlock.value;
  return (
    unlock && (
      <Button icon="lock" onClick={() => void unlock()}>
        {t('unlock')}
      </Button>
    )
  );
}

const names = (defs: readonly FieldDef[]) =>
  new Intl.ListFormat(locale.value).format(defs.map(({ label }) => registryLabel(label)));

function warningText(warning: string): string {
  if (warning === 'ambiguous-date') return t('checkDate');
  return warning === 'check-digit' ? t('checkDigit') : t('checkUnverified');
}

function Detail(p: {
  row: Row;
  takes: 'record' | 'document' | undefined;
  isMissing: boolean;
  onChange: (value: Row['value']) => void;
  onTake: (side: 'record' | 'document') => void;
  onProblem: (isWrong: boolean) => void;
  onQuote: (quote: Quote) => void;
}): VNode {
  const { onQuote, row, takes } = p;
  const { comparison, def, source, value } = row;
  const label = registryLabel(def.label);
  const isNew = comparison.state === 'new';
  const { page = null, quote = null, warning } = source ?? {};
  const input = (
    <FieldInput def={def} value={value} onChange={p.onChange} onProblem={p.onProblem} />
  );
  const origin = page !== null && (
    <div class={styles.origin}>
      <Button
        variant="quiet"
        icon="search"
        aria-label={t('viewPage', { page, field: label })}
        onClick={() => {
          onQuote({ page, quote: def.sensitive ? null : quote });
          document.querySelector('[data-preview]')?.scrollIntoView({ block: 'nearest' });
        }}
      >
        {t('fromPageOnly', { page })}
      </Button>
      {quote && !def.sensitive && <q>{quote}</q>}
    </div>
  );
  const note = warning && <p class={styles.warning}>{warningText(warning)}</p>;
  if (isNew) {
    return (
      <div class={styles.detail}>
        {input}
        {note}
        {origin}
      </div>
    );
  }
  const keep =
    comparison.state === 'differs' && !def.sensitive
      ? t('keep', { value: valueText(def, comparison.current) })
      : comparison.state === 'locked'
        ? t('keepLocked')
        : t('keepSecret');
  return (
    <div class={styles.detail}>
      <Choice
        legend={label}
        value={takes ?? null}
        error={p.isMissing ? t('chooseValue') : null}
        options={[
          { value: 'record', label: keep },
          {
            value: 'document',
            label:
              value === null || def.sensitive
                ? t('useDocument')
                : t('use', { value: valueText(def, value) }),
          },
        ]}
        onChange={(side) => p.onTake(side === 'record' ? 'record' : 'document')}
      />
      {takes === 'document' && input}
      {note}
      {origin}
    </div>
  );
}

const toggled = (list: readonly string[], key: string, isWanted: boolean) =>
  isWanted ? list.filter((other) => other !== key) : [...list, key];

/** What happens besides, each of which the person can leave out. */
function Extras(p: { draft: Draft; shown: Shown; change: Change }): VNode | null {
  const { change, draft, shown } = p;
  const { company, connections, reminders } = shown;
  const { without } = draft;
  if (!shown.type) return null;
  return (
    <>
      {reminders.length > 0 && (
        <Card title={t('reminders')}>
          <div class={styles.checks}>
            {reminders.map((one) => {
              const key = reminderKey(one);
              return (
                <Checkbox
                  key={key}
                  label={t('reminderOn', { title: reminderTitle(one), date: formatDate(one.due) })}
                  checked={!without.reminders.includes(key)}
                  onChange={(isWanted) =>
                    change({
                      without: { ...without, reminders: toggled(without.reminders, key, isWanted) },
                    })
                  }
                />
              );
            })}
          </div>
        </Card>
      )}
      {(connections.length > 0 || company !== null) && (
        <Card title={t('connections')}>
          <div class={styles.checks}>
            {connections.map(({ id, title }) => (
              <Checkbox
                key={id}
                label={t('connectTo', { record: title })}
                checked={!without.connections.includes(id)}
                onChange={(isWanted) =>
                  change({
                    without: {
                      ...without,
                      connections: toggled(without.connections, id, isWanted),
                    },
                  })
                }
              />
            ))}
            {company !== null && (
              <Checkbox
                label={t('addCompany', { name: company })}
                checked={!without.company}
                onChange={(isWanted) => change({ without: { ...without, company: !isWanted } })}
              />
            )}
          </div>
        </Card>
      )}
    </>
  );
}

const reminderTitle = ({ ruleId, title }: Suggestion['reminders'][number]) =>
  ruleId === null ? title : registryLabel(title);

/** One of a few, all of them in view. */
function Choice(p: {
  legend: string;
  help?: string;
  value: string | null;
  options: readonly { value: string; label: string }[];
  error?: string | null;
  onChange: (value: string) => void;
}): VNode {
  const name = useId();
  const { error = null, help } = p;
  const note: ComponentChildren = error ?? help;
  return (
    <fieldset
      class={styles.choice}
      aria-describedby={note ? `${name}-note` : undefined}
      data-missing={error === null ? undefined : ''}
    >
      <legend>{p.legend}</legend>
      {p.options.map(({ label, value }) => (
        <label key={value}>
          <input
            type="radio"
            name={name}
            checked={p.value === value}
            onChange={() => p.onChange(value)}
          />
          {label}
        </label>
      ))}
      {note && (
        <p id={`${name}-note`} class={error === null ? styles.note : styles.error}>
          {note}
        </p>
      )}
    </fieldset>
  );
}
