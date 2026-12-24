import { computed, effect } from '@preact/signals';
import type { FieldDef } from '@deedbox/registry';
import type { VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useApp } from '../../app.ts';
import { FieldInput } from '../../forms/FieldInput.tsx';
import { FieldReadView } from '../../forms/FieldValueView.tsx';
import { formatInstant } from '../../i18n/format.ts';
import { registryLabel } from '../../i18n/messages.ts';
import { Markdown } from '../../markdown/Markdown.tsx';
import { attempt, explain } from '../../shell/attempt.ts';
import { openDialog } from '../../shell/dialogs.tsx';
import { Link, navigate } from '../../shell/router.ts';
import { toast } from '../../shell/toasts.tsx';
import { Badge } from '../../ui/Badge.tsx';
import { Banner } from '../../ui/Banner.tsx';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { EmptyState } from '../../ui/EmptyState.tsx';
import { Icon } from '../../ui/Icon.tsx';
import type { IconName } from '../../ui/Icon.tsx';
import { Select } from '../../ui/Select.tsx';
import { Spinner } from '../../ui/Spinner.tsx';
import { StickyFooter } from '../../ui/StickyFooter.tsx';
import { Tabs } from '../../ui/Tabs.tsx';
import { TextArea } from '../../ui/TextArea.tsx';
import { readField } from '../../vault/fieldLock.ts';
import type { FieldValue } from '../../vault/formats.ts';
import type { Page } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { editPage } from '../../vault/ops/pages.ts';
import { formatText } from './format.ts';
import type { Format } from './format.ts';
import type { Letter, SaveState } from './letter.ts';
import { letterFor } from './sessions.ts';
import { t } from './strings.ts';
import { holdsLetters, letterPath, lettersOf, mayWrite } from './which.ts';
import styles from './letters.module.css';

interface Shown {
  vault: OpenVault;
  page: Page;
  letter: Letter;
}

const STATE_ICONS: Record<SaveState, IconName> = {
  saved: 'check',
  unsaved: 'edit',
  saving: 'refresh',
  failed: 'warning',
};

function State({ letter, page, vault }: Shown): VNode {
  const state = letter.state.value;
  if (state === 'saved' && !mayWrite(vault, page)) {
    return (
      <Badge>
        <Icon name="lock" /> {t('readOnly')}
      </Badge>
    );
  }
  return (
    <span role="status" class={styles.state}>
      <Icon name={STATE_ICONS[state]} />
      {t(state)}
    </span>
  );
}

const FORMATS: readonly Format[] = ['bold', 'italic', 'heading', 'bullets', 'numbers', 'link'];
const KEYS: Partial<Record<string, Format>> = { b: 'bold', i: 'italic', k: 'link' };

/** Goes through the browser, so that its own undo takes the change back. */
function apply(area: HTMLTextAreaElement, format: Format): void {
  const edit = formatText(area.value, area.selectionStart, area.selectionEnd, format);
  area.focus();
  area.setSelectionRange(edit.from, edit.to);
  if (edit.text) document.execCommand('insertText', false, edit.text);
  else if (edit.from < edit.to) document.execCommand('delete');
  area.setSelectionRange(...edit.select);
}

function Writing({ letter, page, vault }: Shown): VNode {
  const ref = useRef<HTMLDivElement>(null);
  const canWrite = mayWrite(vault, page);
  const format = (kind: Format) => {
    const area = ref.current?.querySelector('textarea');
    if (area && !area.readOnly) apply(area, kind);
  };
  return (
    <div ref={ref} class={styles.writing}>
      <div role="group" aria-label={t('formatting')} class={styles.toolbar}>
        {FORMATS.map((kind) => (
          <Button key={kind} variant="quiet" disabled={!canWrite} onClick={() => format(kind)}>
            {t(kind)}
          </Button>
        ))}
      </div>
      <TextArea
        label={t('text')}
        hideLabel
        help={t('textHelp')}
        rows={16}
        spellcheck
        readOnly={!canWrite}
        value={letter.text.value ?? ''}
        onChange={(text) => letter.put(text)}
        onBlur={() => void letter.flush()}
        onKeyDown={(event) => {
          const kind = KEYS[event.key.toLowerCase()];
          if (!kind || event.altKey || event.shiftKey || event.ctrlKey === event.metaKey) return;
          event.preventDefault();
          format(kind);
        }}
      />
    </div>
  );
}

function Finished({ letter }: Pick<Shown, 'letter'>): VNode {
  const text = letter.text.value ?? '';
  return (
    <div class={styles.paper}>
      {text.trim() ? <Markdown text={text} /> : <p class={styles.muted}>{t('nothingYet')}</p>}
    </div>
  );
}

/** Saved with the record when somebody leaves the field. */
function Recipients(p: { vault: OpenVault; page: Page; def: FieldDef }): VNode | null {
  const { def, page, vault } = p;
  const [typed, setTyped] = useState<FieldValue | null>();
  const read = readField(page, def.key);
  if (!mayWrite(vault, page) || read.state === 'locked') {
    return (
      <div>
        <p class={styles.label}>{registryLabel(def.label)}</p>
        <FieldReadView def={def} read={read} />
      </div>
    );
  }
  const save = async () => {
    if (typed === undefined) return;
    const write = () => editPage(vault, page.id, (e) => e.field(def.key, typed));
    if (await attempt(write, t('recipientsFailed'))) setTyped(undefined);
  };
  return (
    <div
      onFocusOut={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) void save();
      }}
    >
      <FieldInput
        def={def}
        value={typed === undefined ? (read.state === 'value' ? read.v : null) : typed}
        onChange={setTyped}
      />
    </div>
  );
}

function Versions({ letter, page, vault }: Shown): VNode | null {
  const all = lettersOf(vault, page.id);
  const id = letter.fileId.value;
  if (all.length < 2 || id === null) return null;
  const options = all.map(({ item }) => ({
    value: item.id,
    label: t('versionLabel', { name: item.name, date: formatInstant(item.modifiedTime) }),
  }));
  return (
    <Select
      label={t('version')}
      required
      value={id}
      options={options}
      onChange={(next) => navigate(letterPath(page.id, next))}
    />
  );
}

function Notices({ letter, page, vault }: Shown): VNode {
  const other = letter.other.value;
  const own = vault.model.files.value.get(letter.fileId.value ?? '');
  const error = letter.state.value === 'failed' ? letter.error.value : null;
  return (
    <>
      {error !== null && (
        <Banner
          tone="danger"
          action={<Button onClick={() => void letter.flush()}>{t('tryAgain')}</Button>}
        >
          {t('saveFailed')}
        </Banner>
      )}
      {other !== null && (
        <Banner
          tone="warn"
          action={
            <Link href={letterPath(page.id, other)} class={buttonClass()}>
              {t('openOther')}
            </Link>
          }
        >
          {t('bothKept', { name: own?.item.name ?? '' })}
        </Banner>
      )}
    </>
  );
}

function Footer({ letter, page, vault }: Shown): VNode {
  const [isMaking, setMaking] = useState(false);
  const isBlank = !letter.text.value?.trim();
  const save = async () => {
    setMaking(true);
    await letter.flush();
    await attempt(async () => {
      const { savePdf } = await import('./savePdf.ts');
      const { id, name } = await savePdf(vault, page, letter.text.peek() ?? '');
      const run = () => navigate(`/f/${id}`);
      toast(t('pdfSaved', { name }), { action: { label: t('backToLetter'), run } });
    }, t('pdfFailed'));
    setMaking(false);
  };
  const draft = async () => {
    const made = await openDialog(() => import('./EulogyDialog.tsx'), { vault, page });
    if (!made) return;
    const before = letter.text.peek() ?? '';
    const after = before.trim() ? `${before.trimEnd()}\n\n${made.text}` : made.text;
    letter.put(after);
    void letter.flush();
    const undo = () => {
      if (letter.text.peek() !== after) return;
      letter.put(before);
      void letter.flush();
    };
    toast(t(made.isDraft ? 'drafted' : 'outlined'), { action: { label: t('undo'), run: undo } });
  };
  return (
    <StickyFooter>
      {page.type?.id === 'resources.eulogy' && (
        <Button icon="edit" onClick={() => void draft()}>
          {t('draftButton')}
        </Button>
      )}
      <Button
        variant="primary"
        icon="file"
        busy={isMaking}
        disabled={isBlank}
        onClick={() => void save()}
      >
        {t('savePdf')}
      </Button>
    </StickyFooter>
  );
}

/** Tells somebody who has gone elsewhere that the letter still needs them. */
async function leave(letter: Letter, pageId: string): Promise<void> {
  await letter.flush();
  if (letter.error.peek() === null) return;
  const run = () => navigate(letterPath(pageId, letter.fileId.peek() ?? undefined));
  toast(t('leftUnsaved'), { action: { label: t('backToLetter'), run } });
}

function Opened(p: Shown): VNode {
  const { letter, page, vault } = p;
  const [view, setView] = useState(() => (mayWrite(vault, page) ? 'write' : 'preview'));
  const recipients = page.type?.fields.find(({ key }) => key === 'recipients');
  const pageId = page.id;

  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && void letter.flush();
    document.addEventListener('visibilitychange', onHide);
    const isWritable = computed(() => {
      const now = vault.model.pages.value.get(pageId);
      return now !== undefined && mayWrite(vault, now);
    });
    const stopSaving = effect(() => {
      if (isWritable.value && letter.isUnsaved()) void letter.flush();
    });
    const stopFollowing = vault.model.files.subscribe(() => letter.follow());
    return () => {
      stopFollowing();
      stopSaving();
      document.removeEventListener('visibilitychange', onHide);
      void leave(letter, pageId);
    };
  }, [letter, vault, pageId]);

  return (
    <>
      <Notices {...p} />
      <div class={styles.details}>
        {recipients && <Recipients vault={vault} page={page} def={recipients} />}
        <Versions {...p} />
      </div>
      {page.can.canEdit ? (
        <Tabs
          label={t('views')}
          tabs={[
            { id: 'write', label: t('write') },
            { id: 'preview', label: t('preview') },
          ]}
          selected={view}
          onSelect={setView}
        >
          {view === 'write' ? <Writing {...p} /> : <Finished letter={letter} />}
        </Tabs>
      ) : (
        <Finished letter={letter} />
      )}
      {mayWrite(vault, page) && <Footer {...p} />}
    </>
  );
}

function Screen(p: { vault: OpenVault; page: Page; fileId: string | null }): VNode {
  const { fileId, page, vault } = p;
  const pageId = page.id;
  const [letter, setLetter] = useState<Letter | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  useEffect(() => {
    let isCurrent = true;
    const load = async () => {
      try {
        const found = await letterFor(vault, pageId, fileId);
        if (isCurrent) setLetter(found);
      } catch (error) {
        console.warn(error);
        if (isCurrent) setFailure(explain(error, t('loadFailed')));
      }
    };
    void load();
    return () => {
      isCurrent = false;
    };
  }, [vault, pageId, fileId]);
  const isOpen = letter !== null && letter.text.value !== null;
  const problem =
    failure ?? (letter && !isOpen ? explain(letter.error.value, t('loadFailed')) : null);
  return (
    <div class={styles.screen}>
      <header class={styles.header}>
        <Link href={`/p/${pageId}`} class={styles.crumb}>
          <Icon name="resources" />
          {registryLabel(page.type?.label ?? t('letter'))}
        </Link>
        <h1>{page.title || t('unnamed')}</h1>
        {isOpen && <State vault={vault} page={page} letter={letter} />}
      </header>
      {isOpen && <Opened vault={vault} page={page} letter={letter} />}
      {!isOpen && problem === null && <Spinner label={t('loading')} />}
      {problem !== null && (
        <Banner
          tone="danger"
          action={letter && <Button onClick={() => void letter.load()}>{t('tryAgain')}</Button>}
        >
          {problem}
        </Banner>
      )}
    </div>
  );
}

export default function Editor(p: {
  params: Record<string, string>;
  query: URLSearchParams;
}): VNode {
  const vault = useApp().vault.value;
  const page = vault?.model.pages.value.get(p.params['pageId'] ?? '');
  if (!vault || !page || !holdsLetters(page)) {
    return (
      <>
        <h1>{t('notHere')}</h1>
        <EmptyState icon="search">
          <p>{t('notHereHelp')}</p>
        </EmptyState>
      </>
    );
  }
  const fileId = p.query.get('file');
  return <Screen key={`${page.id}/${fileId ?? ''}`} vault={vault} page={page} fileId={fileId} />;
}
