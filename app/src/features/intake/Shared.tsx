import { MAX_FILE_BYTES } from '@deedbox/registry/validators.ts';
import type { ComponentChildren, VNode } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../../app.ts';
import { formatBytes } from '../../i18n/format.ts';
import { attempt } from '../../shell/attempt.ts';
import { Link, navigate } from '../../shell/router.ts';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { Card } from '../../ui/Card.tsx';
import { Checkbox } from '../../ui/Checkbox.tsx';
import { Combobox } from '../../ui/Combobox.tsx';
import { EmptyState } from '../../ui/EmptyState.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { Spinner } from '../../ui/Spinner.tsx';
import type { OpenVault } from '../../vault/open.ts';
import type { FileDest } from '../../vault/ops/files.ts';
import { openPages } from '../../vault/rights.ts';
import { addShared, look } from './adding.ts';
import type { SharedFile } from './adding.ts';
import { adding, letGo, shares, takeIn } from './shares.ts';
import type { Share } from './shares.ts';
import { t } from './strings.ts';
import styles from './intake.module.css';

/** In place of an ID, the service worker says why it kept nothing. */
const REFUSED: ReadonlyMap<string, () => { title: string; help: string }> = new Map([
  ['too-large', () => ({ title: t('tooLarge'), help: t('tooLargeHelp') })],
  ['failed', () => ({ title: t('failed'), help: t('failedHelp') })],
]);

export default function Shared({ params }: { params: Record<string, string> }): VNode {
  const app = useApp();
  const vault = app.vault.value;
  const id = params['shareId'] ?? '';
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  useEffect(() => {
    takeIn(app).then(
      () => setState('ready'),
      (error: unknown) => {
        console.warn(error);
        setState('failed');
      },
    );
  }, [app, id]);

  const share = shares.value.find((one) => one.id === id);
  const body = () => {
    const refused = REFUSED.get(id)?.();
    if (refused) return <Nothing {...refused} />;
    if (vault && share && !adding.value.has(id)) {
      return <Review key={id} vault={vault} share={share} />;
    }
    if (state === 'loading' || !vault) return <Spinner label={t('shared')} />;
    if (share) return <p>{t('underway')}</p>;
    if (state === 'failed') return <Nothing title={t('notOpened')} help={t('notOpenedHelp')} />;
    return <Nothing title={t('nothing')} help={t('nothingHelp')} />;
  };
  return (
    <div class={styles.screen}>
      <h1>{t('shared')}</h1>
      {body()}
    </div>
  );
}

function Nothing(p: { title: string; help: string }): VNode {
  return (
    <EmptyState
      icon="inbox"
      title={p.title}
      action={
        <Link href="/add" class={buttonClass()}>
          {t('addOther')}
        </Link>
      }
    >
      <p>{p.help}</p>
    </EmptyState>
  );
}

function Review({ vault, share }: { vault: OpenVault; share: Share }): VNode {
  const [files, setFiles] = useState<readonly SharedFile[] | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<File>>(new Set());
  const [pageId, setPageId] = useState<string | null>(null);
  useEffect(() => {
    void attempt(async () => {
      const found = await look(vault, share);
      const fresh = found.filter(({ refusal, existing }) => !refusal && !existing);
      setChosen(new Set(fresh.map(({ file }) => file)));
      setFiles(found);
    });
  }, [vault, share]);
  if (!files) return <Spinner label={t('shared')} />;

  const pages = vault.role === 'partial' ? openPages(vault) : null;
  const dest: FileDest | null = !pages
    ? { to: 'inbox' }
    : pageId === null
      ? null
      : { to: 'page', pageId };
  const wanted = files.filter(({ file }) => chosen.has(file));
  const discard = async () => {
    if (await attempt(() => letGo(vault.app, share.id))) navigate('/', { replace: true });
  };
  const add = (to: FileDest) => {
    void attempt(() => addShared(vault, share, wanted, to));
    navigate(to.to === 'page' ? `/p/${to.pageId}` : '/inbox', { replace: true });
  };
  const choice = (): ComponentChildren => {
    if (pages?.length === 0) return <p>{t('cannotAdd')}</p>;
    if (!vault.editable.value) return <p>{t('offline')}</p>;
    return pages ? (
      <Combobox
        label={t('chooseRecord')}
        value={pageId}
        options={pages.map(({ id, title }) => ({ value: id, label: title }))}
        onChange={setPageId}
      />
    ) : (
      <p>{t('sharedInbox')}</p>
    );
  };
  return (
    <>
      <p>{t('sharedText')}</p>
      <Card>
        <ul class={styles.list}>
          {files.map((one) => (
            <Row
              key={one.name}
              shared={one}
              isChosen={chosen.has(one.file)}
              onChange={(isOn) => {
                const others = [...chosen].filter((file) => file !== one.file);
                setChosen(new Set(isOn ? [...others, one.file] : others));
              }}
            />
          ))}
        </ul>
      </Card>
      {choice()}
      <div class={styles.buttons}>
        {pages?.length !== 0 && (
          <Button
            variant="primary"
            disabled={!vault.editable.value || !dest || wanted.length === 0}
            onClick={() => dest && add(dest)}
          >
            {t('add', { n: wanted.length })}
          </Button>
        )}
        <Button onClick={() => void discard()}>{t('discard')}</Button>
      </div>
    </>
  );
}

function Row(p: {
  shared: SharedFile;
  isChosen: boolean;
  onChange: (isOn: boolean) => void;
}): VNode {
  const { file, name, refusal, existing } = p.shared;
  if (refusal) {
    const why =
      refusal === 'size'
        ? t('refusedSize', { size: formatBytes(MAX_FILE_BYTES) })
        : t('refusedType');
    return (
      <li class={styles.refused}>
        <Icon name="warning" />
        <div class={styles.what}>
          <span>{name}</span>
          <span class={styles.muted}>{why}</span>
        </div>
      </li>
    );
  }
  return (
    <li>
      <Checkbox
        label={name}
        help={existing ? t('alreadyThere') : formatBytes(file.size)}
        checked={p.isChosen}
        onChange={p.onChange}
      />
    </li>
  );
}
