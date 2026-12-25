import type { VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useApp } from '../../app.ts';
import { whileWorking } from '../../core/unsaved.ts';
import { appLock } from '../../lock/appLock.ts';
import { navigate } from '../../shell/router.ts';
import { Badge } from '../../ui/Badge.tsx';
import { Banner } from '../../ui/Banner.tsx';
import { Button } from '../../ui/Button.tsx';
import { Card } from '../../ui/Card.tsx';
import { Checkbox } from '../../ui/Checkbox.tsx';
import { Dropzone } from '../../ui/Dropzone.tsx';
import { Progress } from '../../ui/Progress.tsx';
import { StickyFooter } from '../../ui/StickyFooter.tsx';
import { parseCards } from '../../vcard/parse.ts';
import type { OpenVault } from '../../vault/open.ts';
import { canAddTo } from '../../vault/rights.ts';
import type { Match } from './duplicates.ts';
import { draftsOf, importDrafts } from './importCards.ts';
import type { Draft } from './importCards.ts';
import { t } from './strings.ts';
import styles from './ImportScreen.module.css';

const REASON = {
  email: 'sameEmail',
  phone: 'samePhone',
  name: 'sameName',
  similar: 'similarName',
} as const;

const hint = ({ reason, name }: Match) => t(REASON[reason], { name });

/** App lock takes the screen away as well, and keeps the page until the import is done. */
const isLocking = () => (appLock.peek()?.state.peek() ?? 'open') !== 'open';

type State =
  | { kind: 'empty'; problem?: 'noneFound' | 'unreadable' }
  | { kind: 'preview'; drafts: Draft[]; unreadable: number }
  | { kind: 'running'; total: number }
  | { kind: 'done'; imported: number; left: Draft[]; hasFailed: boolean };

function Row(p: { draft: Draft; checked: boolean; onChange: (isOn: boolean) => void }): VNode {
  const { card, match } = p.draft;
  const details = [card.jobTitle, card.company, card.emails[0], card.phones[0]];
  return (
    <li class={styles.row}>
      <Checkbox
        label={card.name}
        help={details.filter(Boolean).join(' · ')}
        checked={p.checked}
        onChange={p.onChange}
      />
      <div class={styles.badges}>
        {card.isCompany && <Badge>{t('company')}</Badge>}
        {match && <Badge tone={match.isLikely ? 'warn' : 'neutral'}>{hint(match)}</Badge>}
      </div>
    </li>
  );
}

function Import({ vault: v }: { vault: OpenVault }): VNode {
  const [state, setState] = useState<State>({ kind: 'empty' });
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [done, setDone] = useState(0);
  const stopRef = useRef(new AbortController());
  const stepRef = useRef<HTMLDivElement>(null);
  const shownRef = useRef(state.kind);
  useEffect(
    () => () => {
      if (!isLocking()) stopRef.current.abort();
    },
    [],
  );
  // What had the focus went with the step before this one.
  useEffect(() => {
    if (shownRef.current !== state.kind) stepRef.current?.focus();
    shownRef.current = state.kind;
  }, [state.kind]);

  const read = async (files: File[]) => {
    const results = await Promise.all(
      files.map(async (file) => parseCards(new Uint8Array(await file.arrayBuffer()))),
    );
    const drafts = draftsOf(
      v,
      results.flatMap(({ cards }) => cards),
    );
    const unreadable = results.reduce((sum, result) => sum + result.unreadable, 0);
    setChosen(new Set(drafts.filter(({ match }) => !match?.isLikely).map(({ id }) => id)));
    setState(
      drafts.length > 0
        ? { kind: 'preview', drafts, unreadable }
        : { kind: 'empty', problem: 'noneFound' },
    );
  };

  const run = async (drafts: Draft[], before: number) => {
    const stopped = new AbortController();
    stopRef.current = stopped;
    const imported = new Set<string>();
    setDone(0);
    setState({ kind: 'running', total: drafts.length });
    const problems = await whileWorking(() =>
      importDrafts(v, drafts, {
        signal: stopped.signal,
        onDone: (id) => {
          imported.add(id);
          setDone(imported.size);
        },
      }),
    );
    problems.forEach((problem) => console.warn(problem));
    setState({
      kind: 'done',
      imported: before + imported.size,
      left: drafts.filter(({ id }) => !imported.has(id)),
      hasFailed: problems.length > 0,
    });
  };

  const choose = (label: string) => (
    <Dropzone
      label={label}
      accept=".vcf,.vcard,text/vcard"
      multiple
      onFiles={(files) =>
        void read(files).catch((error: unknown) => {
          console.warn(error);
          setState({ kind: 'empty', problem: 'unreadable' });
        })
      }
    />
  );

  const toggle = (id: string, isOn: boolean) =>
    setChosen(new Set(isOn ? [...chosen, id] : [...chosen].filter((other) => other !== id)));
  const step = () => {
    if (state.kind === 'empty') {
      return (
        <>
          <p>{t('importIntro')}</p>
          {state.problem && <Banner tone="danger">{t(state.problem)}</Banner>}
          {choose(t('choose'))}
        </>
      );
    }
    if (state.kind === 'running') {
      const { total } = state;
      return (
        <Card>
          <Progress label={t('importing', { done, total })} value={done} max={total} />
          <div>
            <Button onClick={() => stopRef.current.abort()}>{t('stop')}</Button>
          </div>
        </Card>
      );
    }
    if (state.kind === 'done') {
      const { imported, left, hasFailed } = state;
      return (
        <>
          {imported > 0 && <Banner tone="ok">{t('imported', { n: imported })}</Banner>}
          {left.length > 0 && (
            <Banner
              tone={hasFailed ? 'danger' : 'warn'}
              action={
                <Button onClick={() => void run(left, imported)}>
                  {hasFailed ? t('tryAgain') : t('goOn')}
                </Button>
              }
            >
              {t(hasFailed ? 'notImported' : 'stopped', { n: left.length })}
            </Banner>
          )}
          <div class={styles.buttons}>
            <Button variant="primary" onClick={() => navigate('/c/contacts')}>
              {t('showContacts')}
            </Button>
            <Button onClick={() => setState({ kind: 'empty' })}>{t('importMore')}</Button>
          </div>
        </>
      );
    }

    const { drafts, unreadable } = state;
    const wanted = drafts.filter(({ id }) => chosen.has(id));
    return (
      <>
        {unreadable > 0 && <Banner tone="warn">{t('notReadable', { n: unreadable })}</Banner>}
        <Card title={t('found', { n: drafts.length })}>
          {drafts.some(({ match }) => match?.isLikely) && (
            <p class={styles.muted}>{t('likelyKnown')}</p>
          )}
          <Checkbox
            label={t('selectAll')}
            checked={wanted.length === drafts.length}
            onChange={(isOn) => setChosen(new Set(isOn ? drafts.map(({ id }) => id) : []))}
          />
          <ul class={styles.list}>
            {drafts.map((draft) => (
              <Row
                key={draft.id}
                draft={draft}
                checked={chosen.has(draft.id)}
                onChange={(isOn) => toggle(draft.id, isOn)}
              />
            ))}
          </ul>
        </Card>
        <StickyFooter>
          <Button
            variant="primary"
            disabled={wanted.length === 0}
            onClick={() => void run(wanted, 0)}
          >
            {t('importCount', { n: wanted.length })}
          </Button>
          <Button onClick={() => setState({ kind: 'empty' })}>{t('chooseOther')}</Button>
        </StickyFooter>
      </>
    );
  };
  return (
    <div ref={stepRef} role="group" aria-label={t('importTitle')} tabIndex={-1} class={styles.step}>
      {step()}
    </div>
  );
}

export default function ImportScreen(): VNode {
  const v = useApp().vault.value;
  return (
    <div class={styles.screen}>
      <h1>{t('importTitle')}</h1>
      {v && (canAddTo(v, 'contacts') ? <Import vault={v} /> : <p>{t('noRights')}</p>)}
    </div>
  );
}
