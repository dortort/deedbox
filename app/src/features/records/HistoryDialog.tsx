import type { ComponentChildren, VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { LockedFields } from '../../core/errors.ts';
import { FieldValueView, LockedValue } from '../../forms/FieldValueView.tsx';
import { formatInstant } from '../../i18n/format.ts';
import { toast } from '../../shell/toasts.tsx';
import { Banner } from '../../ui/Banner.tsx';
import { Button } from '../../ui/Button.tsx';
import { Dialog } from '../../ui/Dialog.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { Spinner } from '../../ui/Spinner.tsx';
import type { FieldRead } from '../../vault/fieldLock.ts';
import type { FieldValue, PageDoc } from '../../vault/formats.ts';
import { compareVersion, listVersions, openVersion, restoreValues } from '../../vault/history.ts';
import type { Difference, Version } from '../../vault/history.ts';
import type { Page } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { shownAs } from './details.ts';
import { titleOf, valueName } from './names.ts';
import { t } from './strings.ts';
import styles from './records.module.css';

function authorOf(vault: OpenVault, { by }: Version): string {
  if (by?.id === vault.me) return t('you');
  return by?.name || t('someoneUnknown');
}

/** Loads again whenever `retry` runs. */
function useLoaded<T>(load: () => Promise<T>): {
  value: T | null;
  failed: boolean;
  retry: () => void;
} {
  const [state, setState] = useState<{ value: T | null; failed: boolean }>({
    value: null,
    failed: false,
  });
  const [tries, setTries] = useState(0);
  const loadRef = useRef(load);
  useEffect(() => {
    let isCurrent = true;
    setState({ value: null, failed: false });
    loadRef.current().then(
      (value) => isCurrent && setState({ value, failed: false }),
      (error: unknown) => {
        console.warn(error);
        if (isCurrent) setState({ value: null, failed: true });
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [tries]);
  return { ...state, retry: () => setTries(tries + 1) };
}

function Failed(p: { onRetry: () => void }): VNode {
  return (
    <Banner tone="danger" action={<Button onClick={p.onRetry}>{t('tryAgain')}</Button>}>
      {t('historyFailed')}
    </Banner>
  );
}

/** With seconds, since several changes are often saved within a minute. */
const timeOf = ({ at }: Version) => formatInstant(at, 'medium');

/** Newest first, and numbered from the oldest where even the second is the same. */
function namesOf(versions: readonly Version[]): string[] {
  const seen = new Map<string, number>();
  const names = versions.toReversed().map((version) => {
    const time = timeOf(version);
    const n = (seen.get(time) ?? 0) + 1;
    seen.set(time, n);
    return n === 1 ? time : t('sameTime', { time, n });
  });
  return names.toReversed();
}

function Versions(p: {
  vault: OpenVault;
  page: Page;
  /** The version the person comes back from. */
  last: Version | null;
  onOpen: (version: Version) => void;
}): VNode {
  const { last, page, vault } = p;
  const { value, failed, retry } = useLoaded(() => listVersions(vault, page.id));
  const names = namesOf(value ?? []);
  const helpRef = useRef<HTMLParagraphElement>(null);
  const lastRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (last) (lastRef.current ?? helpRef.current)?.focus();
  }, [last, value]);
  return (
    <div class={styles.form}>
      <p ref={helpRef} tabIndex={-1} class={`${styles.muted} ${styles.versionTitle}`}>
        {t('historyHelp')}
      </p>
      {failed && <Failed onRetry={retry} />}
      {!value && !failed && <Spinner label={t('loading')} />}
      {value?.length === 0 && <p>{t('historyEmpty')}</p>}
      {value && value.length > 0 && (
        <ul class={styles.choices}>
          {value.map((version, i) => (
            <li key={version.id}>
              <button
                ref={version.id === last?.id ? lastRef : null}
                type="button"
                class={styles.choice}
                onClick={() => p.onOpen(version)}
              >
                <span>{names[i]}</span>
                <span class={styles.muted}>{authorOf(vault, version)}</span>
                <Icon name="chevron-right" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Side(p: { title: string; children: ComponentChildren }): VNode {
  return (
    <div class={styles.side}>
      <span class={styles.muted}>{p.title}</span>
      {p.children}
    </div>
  );
}

function Value(p: { page: Page; of: Difference; read: FieldRead<FieldValue> }): VNode {
  const { of, page, read } = p;
  if (read.state === 'empty') return <span class={styles.nothing}>{t('nothing')}</span>;
  if (read.state === 'locked') return <LockedValue label={valueName(of.path, page)} />;
  const [def, value] = shownAs(of.path, read.v, page);
  return <FieldValueView def={def} value={value} />;
}

/** A record cannot be without a name or a type, so there is nothing to go back to. */
function canRestore({ path, was }: Difference): boolean {
  return was.state !== 'empty' || path[0] === 'fields' || path[0] === 'notes';
}

function Differences(p: { vault: OpenVault; page: Page; version: Version; past: PageDoc }): VNode {
  const { page, past, vault } = p;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const all = compareVersion(page, past);
  const possible = all.filter(canRestore);

  useEffect(() => headingRef.current?.focus(), []);
  const restore = async (some: Difference[]) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await restoreValues(vault, page.id, some);
      toast(t('restoredValue', { what: some.map(({ path }) => valueName(path, page)).join(', ') }));
      // The button that was pressed has gone with its row.
      headingRef.current?.focus();
    } catch (cause) {
      console.warn(cause);
      setError(cause instanceof LockedFields ? t('historyLocked') : t('somethingFailed'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class={styles.form}>
      <h3 ref={headingRef} tabIndex={-1} class={styles.versionTitle}>
        {timeOf(p.version)}
      </h3>
      <p class={styles.muted}>{authorOf(vault, p.version)}</p>
      {error && <Banner tone="danger">{error}</Banner>}
      {all.length === 0 && <p>{t('historySame')}</p>}
      <ul class={styles.differences}>
        {all.map((one) => {
          const what = valueName(one.path, page);
          return (
            <li key={one.path.join('.')}>
              <h4>{what}</h4>
              <Side title={t('historyThen')}>
                <Value page={page} of={one} read={one.was} />
              </Side>
              <Side title={t('historyNow')}>
                <Value page={page} of={one} read={one.now} />
              </Side>
              {canRestore(one) && (
                <Button
                  aria-label={t('restoreWhat', { what })}
                  busy={busy}
                  onClick={() => void restore([one])}
                >
                  {t('restore')}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {possible.length > 1 && (
        <div>
          <Button variant="primary" busy={busy} onClick={() => void restore(possible)}>
            {t('restoreAll')}
          </Button>
        </div>
      )}
    </div>
  );
}

function OneVersion(p: { vault: OpenVault; page: Page; version: Version }): VNode {
  const { page, vault, version } = p;
  const { value, failed, retry } = useLoaded(() => openVersion(vault, page.id, version.id));
  if (failed) return <Failed onRetry={retry} />;
  if (!value) return <Spinner label={t('loading')} />;
  return <Differences {...p} past={value} />;
}

export default function HistoryDialog(p: {
  vault: OpenVault;
  pageId: string;
  close: (result: null) => void;
}): VNode {
  const { vault } = p;
  const [version, setVersion] = useState<Version | null>(null);
  const [last, setLast] = useState<Version | null>(null);
  const back = () => {
    setLast(version);
    setVersion(null);
  };
  const page = vault.model.pages.value.get(p.pageId);
  return (
    <Dialog
      title={t('historyFor', { title: page ? titleOf(page) : t('unnamed') })}
      size="large"
      onClose={() => p.close(null)}
      actions={
        <>
          {version && <Button onClick={back}>{t('allVersions')}</Button>}
          <Button variant={version ? 'secondary' : 'primary'} onClick={() => p.close(null)}>
            {t('done')}
          </Button>
        </>
      }
    >
      {page && !version && <Versions vault={vault} page={page} last={last} onOpen={setVersion} />}
      {page && version && <OneVersion vault={vault} page={page} version={version} />}
    </Dialog>
  );
}
