import type { ComponentChildren, RefObject, VNode } from 'preact';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { useApp } from '../../app.ts';
import type { ScanDraft } from '../../scan/draft.ts';
import { scanDraft } from '../../scan/draft.ts';
import type { Look } from '../../scan/pixels.ts';
import { attempt } from '../../shell/attempt.ts';
import { Crumb } from '../../shell/Crumb.tsx';
import { confirm } from '../../shell/dialogs.tsx';
import { Link } from '../../shell/router.ts';
import { Banner } from '../../ui/Banner.tsx';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { Card } from '../../ui/Card.tsx';
import { EmptyState } from '../../ui/EmptyState.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { Progress } from '../../ui/Progress.tsx';
import { RadioCards } from '../../ui/RadioCards.tsx';
import { Spinner } from '../../ui/Spinner.tsx';
import { StickyFooter } from '../../ui/StickyFooter.tsx';
import { TextInput } from '../../ui/TextInput.tsx';
import type { OpenVault } from '../../vault/open.ts';
import { addPhotos } from './adding.ts';
import { PageList } from './PageList.tsx';
import { defaultName, send, sending } from './send.ts';
import { t } from './strings.ts';
import { isAllowed, keyOf, placeOf, targetOf } from './target.ts';
import type { Target } from './target.ts';
import styles from './scan.module.css';

export default function Scan(p: { query: URLSearchParams }): VNode {
  const vault = useApp().vault.value;
  if (!vault) return <h1>{t('title')}</h1>;
  const target = targetOf(vault, p.query);
  const file = 'replace' in target ? target.file : undefined;
  return (
    <div class={styles.screen}>
      <div>
        {'dest' in target && target.dest.to === 'page' && isAllowed(vault, target) && (
          <Crumb href={`/p/${target.dest.pageId}`} icon="file">
            {placeOf(vault, target.dest)}
          </Crumb>
        )}
        <h1>{file ? t('titleReplace', { name: file.item.name }) : t('title')}</h1>
      </div>
      {isAllowed(vault, target) ? (
        <Loaded key={vault.id} vault={vault} target={target} />
      ) : (
        <Refused isReplacing={'replace' in target} />
      )}
    </div>
  );
}

function Refused({ isReplacing }: { isReplacing: boolean }): VNode {
  return (
    <EmptyState
      icon="lock"
      action={
        <Link href={isReplacing ? '/files' : '/add'} class={buttonClass()}>
          {t(isReplacing ? 'toFiles' : 'chooseRecord')}
        </Link>
      }
    >
      <p>{t(isReplacing ? 'cannotReplace' : 'cannotAdd')}</p>
    </EmptyState>
  );
}

function Loaded(p: { vault: OpenVault; target: Target }): VNode {
  const { vault } = p;
  const [scan, setScan] = useState<ScanDraft | null>(null);
  useEffect(() => {
    void attempt(async () => setScan(await scanDraft(vault)));
  }, [vault]);
  if (!scan) return <Spinner label={t('opening')} />;
  return <Scanner {...p} scan={scan} />;
}

function Scanner(p: { vault: OpenVault; target: Target; scan: ScanDraft }): VNode {
  const { vault, target, scan } = p;
  const key = keyOf(target);
  const [adding, setAdding] = useState(0);
  const [refused, setRefused] = useState<string[]>([]);
  const [said, setSaid] = useState('');
  const pages = scan.pages.value;
  const isElsewhere = pages.length > 0 && scan.choices.value.target !== key;

  const retakeRef = useRef<HTMLInputElement>(null);
  const retakenRef = useRef<string | null>(null);
  const addRef = useRef<HTMLDivElement>(null);
  const saveRef = useRef<HTMLDivElement>(null);
  // Somebody can take the next photo while the last one is looked at. They keep their order.
  const turnRef = useRef<Promise<unknown>>(Promise.resolve());
  const take = (photos: File[], retaken: string | null = null) => {
    if (photos.length === 0) return;
    if (adding === 0) setRefused([]);
    setAdding((n) => n + photos.length);
    const add = async () => {
      const before = scan.pages.peek().length;
      await attempt(async () => {
        // An empty scan is for the place where it is begun.
        if (before === 0) await scan.choose({ target: key });
        const others = await addPhotos(scan, photos, retaken);
        setRefused((some) => [...some, ...others]);
      });
      setAdding((n) => n - photos.length);
      const n = scan.pages.peek().length;
      if (n > before) setSaid(t('added', { n }));
    };
    turnRef.current = turnRef.current.then(add);
  };

  // The button that was pressed goes with the pages, or with the form while it is being saved.
  const lostRef = useRef<RefObject<HTMLDivElement | null> | null>(null);
  useLayoutEffect(() => {
    const control = lostRef.current?.current?.querySelector<HTMLElement>('input, button');
    if (!control) return;
    control.focus();
    lostRef.current = null;
  });
  const focusSources = () => {
    lostRef.current = addRef;
  };
  const save = () => {
    // For when it fails, and the form comes back.
    lostRef.current = saveRef;
    void send(vault, scan, target);
  };

  const now = sending.value;
  if (now?.v === vault) {
    return <Sending page={now.page} total={pages.length} />;
  }
  return (
    <>
      <p>
        {t('intro')}{' '}
        {'dest' in target ? t('goesTo', { place: placeOf(vault, target.dest) }) : t('goesToNew')}
      </p>
      {isElsewhere && (
        <Banner
          tone="warn"
          action={
            <Button
              onClick={() => {
                focusSources();
                void attempt(() => scan.choose({ target: key }));
              }}
            >
              {t('useHere')}
            </Button>
          }
        >
          {t('elsewhere', { n: pages.length })}
        </Banner>
      )}
      {refused.length > 0 && (
        <Banner
          tone="danger"
          onDismiss={() => {
            focusSources();
            setRefused([]);
          }}
        >
          {refused.map((text) => (
            <p key={text}>{text}</p>
          ))}
        </Banner>
      )}
      {pages.length > 0 && (
        <PageList
          scan={scan}
          onRetake={(id) => {
            retakenRef.current = id;
            retakeRef.current?.click();
          }}
          onEmpty={focusSources}
          actions={<DeleteAll scan={scan} onDone={focusSources} />}
        />
      )}
      {!isElsewhere && (
        <div ref={addRef} class={`${styles.zone} ${pages.length > 0 ? styles.more : ''}`}>
          {adding > 0 && <Progress label={t('finding', { n: adding })} />}
          <Sources hasPages={pages.length > 0} onPhotos={take} />
        </div>
      )}
      <input
        ref={retakeRef}
        type="file"
        hidden
        accept="image/*"
        capture="environment"
        aria-label={t('retake')}
        onChange={(event) => {
          const photos = [...(event.currentTarget.files ?? [])];
          event.currentTarget.value = '';
          take(photos, retakenRef.current);
        }}
      />
      <span class="visually-hidden" role="status">
        {said}
      </span>
      {pages.length > 0 && !isElsewhere && (
        <>
          <Choices vault={vault} scan={scan} isNamed={'dest' in target} />
          <StickyFooter>
            <div ref={saveRef}>
              {vault.editable.value ? (
                <Button
                  variant="primary"
                  icon="upload"
                  busy={adding > 0 || now !== null}
                  onClick={save}
                >
                  {'dest' in target
                    ? t('save', { place: placeOf(vault, target.dest) })
                    : t('saveNew')}
                </Button>
              ) : (
                <p>{t('offline')}</p>
              )}
            </div>
          </StickyFooter>
        </>
      )}
    </>
  );
}

/** Nothing can be changed meanwhile. It takes the focus of the button that started it. */
function Sending({ page, total }: { page: number; total: number }): VNode {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => ref.current?.focus(), []);
  return (
    <div ref={ref} tabIndex={-1} class={styles.sending}>
      <Card>
        {page > 0 ? (
          <Progress label={t('making', { n: page, total })} value={page - 1} max={total || 1} />
        ) : (
          <Progress label={t('saving')} />
        )}
      </Card>
    </div>
  );
}

function DeleteAll({ scan, onDone }: { scan: ScanDraft; onDone: () => void }): VNode {
  const ask = async () => {
    const isSure = await confirm({
      title: t('deleteAllTitle'),
      body: t('deleteAllBody'),
      confirm: t('deleteAll'),
      danger: true,
    });
    if (!isSure) return;
    onDone();
    await attempt(() => scan.clear());
  };
  return (
    <Button variant="quiet" icon="trash" onClick={() => void ask()}>
      {t('deleteAll')}
    </Button>
  );
}

/** Only phones and tablets open a camera. Elsewhere it would be the same choice twice. */
const hasCamera = () => matchMedia('(any-pointer: coarse)').matches;

function Sources(p: { hasPages: boolean; onPhotos: (photos: File[]) => void }): VNode {
  const id = useId();
  const isPhone = hasCamera();
  const main = isPhone ? 'camera' : 'library';
  const input = (kind: 'camera' | 'library', label: ComponentChildren) => (
    <span>
      <input
        id={`${id}-${kind}`}
        type="file"
        class="visually-hidden"
        accept="image/*"
        {...(kind === 'camera' ? { capture: 'environment' } : { multiple: true })}
        onChange={(event) => {
          const photos = [...(event.currentTarget.files ?? [])];
          // Choosing the same photo again must count as a change.
          event.currentTarget.value = '';
          p.onPhotos(photos);
        }}
      />
      <label
        for={`${id}-${kind}`}
        class={buttonClass(kind === main && !p.hasPages ? 'primary' : 'secondary')}
      >
        {label}
      </label>
    </span>
  );
  return (
    <div class={styles.sources}>
      {isPhone &&
        input(
          'camera',
          <>
            <Icon name="camera" />
            {t(p.hasPages ? 'nextPhoto' : 'takePhoto')}
          </>,
        )}
      {input(
        'library',
        <>
          <Icon name="add" />
          {t(p.hasPages ? 'morePhotos' : 'choosePhotos')}
        </>,
      )}
    </div>
  );
}

function Choices(p: { vault: OpenVault; scan: ScanDraft; isNamed: boolean }): VNode {
  const { vault, scan, isNamed } = p;
  const { name, look } = scan.choices.value;
  const choose = (patch: { name?: string; look?: Look }) => void attempt(() => scan.choose(patch));
  return (
    <Card title={t('document')}>
      {isNamed && (
        <TextInput
          label={t('name')}
          value={name}
          placeholder={defaultName(vault)}
          onChange={(value) => choose({ name: value })}
        />
      )}
      <RadioCards<Look>
        legend={t('look')}
        value={look}
        options={[
          { value: 'clean', label: t('lookClean'), help: t('lookCleanHelp') },
          { value: 'mono', label: t('lookMono'), help: t('lookMonoHelp') },
          { value: 'photo', label: t('lookPhoto'), help: t('lookPhotoHelp') },
        ]}
        onChange={(value) => choose({ look: value })}
      />
    </Card>
  );
}
