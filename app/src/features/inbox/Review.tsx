import type { VNode } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../../app.ts';
import { dropExtractions, extractionOf, stateOf } from '../../inbox/extraction.ts';
import { openField } from '../../inbox/plan.ts';
import type { Field } from '../../inbox/plan.ts';
import type { Suggestion } from '../../pipeline/types.ts';
import { Preview } from '../../preview/Preview.tsx';
import { attempt } from '../../shell/attempt.ts';
import { Crumb } from '../../shell/Crumb.tsx';
import { Link, navigate } from '../../shell/router.ts';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { EmptyState } from '../../ui/EmptyState.tsx';
import { Spinner } from '../../ui/Spinner.tsx';
import { fieldLock } from '../../vault/fieldLock.ts';
import type { VaultFile } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { ReviewForm } from './ReviewForm.tsx';
import type { Quote } from './ReviewForm.tsx';
import { t } from './strings.ts';
import styles from './inbox.module.css';

/** One document next to what is suggested for it. */
export default function Review(p: { params: Record<string, string> }): VNode {
  const vault = useApp().vault.value;
  const file = vault?.model.files.value.get(p.params.fileId ?? '');
  if (!vault || !file) {
    return (
      <div class={styles.screen}>
        <h1>{t('missing')}</h1>
        <EmptyState
          icon="inbox"
          action={
            <Link href="/inbox" class={buttonClass()}>
              {t('goToInbox')}
            </Link>
          }
        >
          <p>{t('missingHelp')}</p>
        </EmptyState>
      </div>
    );
  }
  return <Item key={file.id} vault={vault} file={file} />;
}

function Item(p: { vault: OpenVault; file: VaultFile }): VNode {
  const { file, vault } = p;
  const [quote, setQuote] = useState<Quote | null>(null);
  const [isByHand, setByHand] = useState(false);
  const [isActing, setActing] = useState(false);
  const [editedVersion, setEditedVersion] = useState<string | null>(null);
  const extraction = extractionOf(vault, file.id);
  const state = stateOf(vault, extraction);
  const suggestion = extraction?.doc.suggestion?.v ?? undefined;
  // What was read last is another form than what was read before, unless somebody is filling that in.
  const version = extraction?.doc.suggestion?.t ?? '';
  const fields = useOpened(file.id, version, suggestion);
  const isFiled = file.pageId !== null;
  const isBusy = state === 'waiting' || state === 'reading';
  const isDone = isFiled && !extraction;
  const isBegun = isByHand || editedVersion !== null;

  const keep = async () => {
    if (await attempt(() => dropExtractions(vault, file.id))) navigate(`/f/${file.id}`);
  };
  return (
    <div class={styles.screen}>
      <header class={styles.header}>
        {!isFiled && (
          <Crumb href="/inbox" icon="inbox">
            {t('inbox')}
          </Crumb>
        )}
        <h1>{isFiled ? t('reviewFiled', { name: file.item.name }) : file.item.name}</h1>
      </header>
      <div class={styles.review}>
        <section
          aria-label={t('preview')}
          class={styles.preview}
          data-preview
          // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- keys have to scroll it too
          tabIndex={0}
        >
          <Preview
            file={file}
            {...(quote &&
              (quote.quote
                ? { highlight: { ...quote, quote: quote.quote } }
                : { page: quote.page }))}
          />
        </section>
        {state === 'filing' || isDone ? (
          <Filing vault={vault} file={file} isDone={isDone} isActing={isActing} />
        ) : isBusy && !isBegun ? (
          <div class={styles.busy}>
            <Spinner label={state === 'waiting' ? t('waiting') : t('reading')} />
            <p role="status">{t('readingHelp')}</p>
            {isFiled ? (
              <Button onClick={() => void keep()}>{t('keepAsIs')}</Button>
            ) : (
              <Button onClick={() => setByHand(true)}>{t('byHand')}</Button>
            )}
          </div>
        ) : (
          fields && (
            <ReviewForm
              key={isByHand ? 'by-hand' : (editedVersion ?? version)}
              vault={vault}
              file={file}
              suggestion={isByHand ? undefined : suggestion}
              fields={isByHand ? [] : fields}
              error={extraction?.doc.error?.v ?? null}
              state={state}
              onQuote={setQuote}
              onAccepting={setActing}
              onKeep={isFiled ? () => void keep() : null}
              onEdit={() => setEditedVersion((before) => before ?? version)}
              onReadAgain={() => {
                setByHand(false);
                setEditedVersion(null);
              }}
            />
          )
        )}
      </div>
    </div>
  );
}

const NO_FIELDS: readonly Field[] = [];

/**
 * The fields of a suggestion with the values that this device can open. Null until the first ones
 * are open, and those of before while it opens others.
 */
function useOpened(
  fileId: string,
  version: string,
  suggestion: Suggestion | undefined,
): readonly Field[] | null {
  const lock = fieldLock.value;
  const [opened, setOpened] = useState<readonly Field[] | null>(null);
  const fields = suggestion?.fields ?? NO_FIELDS;
  const isPlain = !fields.some(({ e }) => e);
  useEffect(() => {
    if (isPlain) return setOpened(fields);
    let isStale = false;
    void Promise.all(fields.map(async (field) => (await openField(fileId, field)) ?? field)).then(
      (all) => !isStale && setOpened(all),
    );
    return () => {
      isStale = true;
    };
  }, [fields, fileId, isPlain, lock, version]);
  if (isPlain) return fields;
  return opened;
}

/** For an item that is accepted, or that was filed while it was open here. */
function Filing(p: {
  vault: OpenVault;
  file: VaultFile;
  isDone: boolean;
  /** This tab is at it. */
  isActing: boolean;
}): VNode {
  const { file, isActing, isDone, vault } = p;
  const [isBusy, setBusy] = useState(false);
  const finish = async () => {
    setBusy(true);
    await attempt(async () => vault.app.jobs.peek()?.request('inbox-accept'), t('acceptFailed'));
    setBusy(false);
  };
  const record = vault.model.pages.value.get(file.pageId ?? '');
  if (isActing) return <Spinner label={t('filing')} />;
  if (isDone && record) {
    return (
      <div class={styles.busy}>
        <p role="status">{t('accepted', { name: file.item.name, record: record.title })}</p>
        <Link href={`/p/${record.id}`} class={buttonClass()}>
          {t('open')}
        </Link>
      </div>
    );
  }
  return (
    <div class={styles.busy}>
      <p role="status">{t('filingHelp')}</p>
      <Button variant="primary" busy={isBusy} onClick={() => void finish()}>
        {t('finish')}
      </Button>
    </div>
  );
}
