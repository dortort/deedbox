import type { VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useApp } from '../../app.ts';
import {
  choiceOf,
  forgetChoice,
  isOnDevice,
  loadChoice,
  nameOf,
  providerHere,
  providers,
  startOnDevice,
  turnOffHere,
  turnOnHere,
} from '../../ai/active.ts';
import type { Choice } from '../../ai/active.ts';
import { activeProvider, AiError } from '../../ai/types.ts';
import type { AiProvider, ProviderDef } from '../../ai/types.ts';
import { online } from '../../core/online.ts';
import { attempt } from '../../shell/attempt.ts';
import { confirm, openDialog } from '../../shell/dialogs.tsx';
import { navigate, route } from '../../shell/router.ts';
import { toast } from '../../shell/toasts.tsx';
import { Badge } from '../../ui/Badge.tsx';
import { Banner } from '../../ui/Banner.tsx';
import { Button } from '../../ui/Button.tsx';
import { Progress } from '../../ui/Progress.tsx';
import { Spinner } from '../../ui/Spinner.tsx';
import { explain, explainDownload, hostOf, tryOut, whyUnavailable } from './services.ts';
import { t } from './strings.ts';
import styles from './AiPanel.module.css';

type Availability = Awaited<ReturnType<ProviderDef['state']>>;

/** What the browser says about a provider, and why it is unavailable. Empty until it has said so. */
function useAvailability(def: ProviderDef, again: unknown): { state?: Availability; why?: string } {
  const [found, setFound] = useState<{ state?: Availability; why?: string }>({});
  useEffect(() => {
    let current = true;
    const ask = async () => {
      const state = await def.state().catch(() => 'unavailable' as const);
      const next = state === 'unavailable' ? { state, why: await whyUnavailable(def) } : { state };
      if (current) setFound(next);
    };
    void ask();
    return () => {
      current = false;
    };
  }, [def, again]);
  return found;
}

async function setUp(def: ProviderDef, now?: Choice): Promise<boolean> {
  const props = { def, ...(now && { now }) };
  return (await openDialog(() => import('./SetupDialog.tsx'), props)) !== null;
}

/** Tries the provider out when asked, and again when its key or model changes after that. */
function useTest(def: ProviderDef, ai: AiProvider | null) {
  const ref = useRef<HTMLDivElement>(null);
  const [asked, setAsked] = useState(0);
  const [result, setResult] = useState<AiError | 'works' | 'checking' | null>(null);

  const isAsked = route.value.query.get('ai') === 'check';
  useEffect(() => {
    if (!isAsked || !ai) return;
    navigate('/settings', { replace: true });
    // The page was loaded again, and the person comes from the banner at its top.
    ref.current?.scrollIntoView({ block: 'center' });
    setAsked((times) => times + 1);
  }, [isAsked, ai]);

  useEffect(() => {
    if (asked === 0 || !ai) return;
    const stopped = new AbortController();
    const show = (found: AiError | 'works') => {
      if (!stopped.signal.aborted) setResult(found);
    };
    setResult('checking');
    tryOut(ai, stopped.signal).then(
      (failed) => show(failed ?? 'works'),
      (error: unknown) => {
        console.warn(error);
        show(new AiError('bad-output'));
      },
    );
    return () => stopped.abort();
  }, [asked, ai]);

  // A new key or model has been tried by now, unless nobody has asked before.
  const runOnce = () => setAsked((times) => times || 1);
  const run = () => setAsked((times) => times + 1);
  const isBusy = result === 'checking';
  const problem = result instanceof AiError ? explain(result, def) : null;
  return { ref, run, runOnce, isBusy, works: result === 'works', problem };
}

/** The provider that is on here. */
function Active({ choice }: { choice: Choice }): VNode {
  const app = useApp();
  const { def, model } = choice;
  const ai = activeProvider.value;
  const test = useTest(def, ai);
  const [fraction, setFraction] = useState<number | null>(null);
  const [downloadProblem, setDownloadProblem] = useState<string | null>(null);
  const { state, why } = useAvailability(def, ai);
  const service = nameOf(def);
  const onDevice = isOnDevice(def);

  const download = async () => {
    setFraction(0);
    setDownloadProblem(null);
    try {
      await startOnDevice(choice, setFraction);
    } catch (error) {
      console.warn(error);
      setDownloadProblem(explainDownload(error, def));
    }
    setFraction(null);
  };
  const removeModel = async () => {
    if (await attempt(async () => def.remove?.(), t('removeFailed'))) {
      toast(t('removed'));
      turnOffHere();
    }
  };

  return (
    <div ref={test.ref} class={styles.now}>
      <div class={styles.name}>
        <h3>{service}</h3>
        {test.problem !== null ? (
          <Badge tone="danger">{t('notWorking')}</Badge>
        ) : (
          ai && <Badge tone="ok">{t('on')}</Badge>
        )}
      </div>
      <div class={styles.text}>
        <p>{onDevice ? t('hereDevice') : t('hereCloud', { host: hostOf(def) })}</p>
        {!onDevice && <p class={styles.muted}>{t('modelLine', { model })}</p>}
      </div>
      {fraction !== null && <Progress label={t('downloading')} value={fraction} />}
      {!ai && state === 'downloading' && fraction === null && <Progress label={t('downloading')} />}
      {!ai && state === 'unavailable' && <Banner tone="warn">{why}</Banner>}
      {downloadProblem !== null && <Banner tone="danger">{downloadProblem}</Banner>}
      {test.isBusy && <Spinner label={t('checking', { service })} />}
      {test.works && <Banner tone="ok">{t('works', { service })}</Banner>}
      {test.problem !== null && <Banner tone="danger">{test.problem}</Banner>}
      <div class={styles.buttons}>
        {ai && (
          <Button busy={test.isBusy} onClick={test.run}>
            {t('test')}
          </Button>
        )}
        {!ai && state === 'downloadable' && (
          <Button variant="primary" busy={fraction !== null} onClick={() => void download()}>
            {t('download')}
          </Button>
        )}
        {!onDevice && (
          <Button
            onClick={() => void setUp(def, choice).then((isReady) => isReady && test.runOnce())}
          >
            {def.needsKey ? t('change') : t('changeModel')}
          </Button>
        )}
        <Button onClick={turnOffHere}>{t('turnOff')}</Button>
        {onDevice && def.remove && ai && (
          <Button variant="quiet" onClick={() => void removeModel()}>
            {t('removeModel')}
          </Button>
        )}
        <Forget choice={choice} forget={() => forgetChoice(app)} />
      </div>
    </div>
  );
}

function Forget(p: { choice: Choice; forget: () => Promise<void> }): VNode {
  const { def, key } = p.choice;
  const service = nameOf(def);
  const run = async () => {
    const isSure =
      !key ||
      (await confirm({
        title: t('deleteTitle', { service }),
        body: <p>{t('deleteBody', { service })}</p>,
        confirm: t('deleteKey'),
        danger: true,
      }));
    if (isSure) await attempt(p.forget, t('forgetFailed'));
  };
  return (
    <Button variant="quiet" onClick={() => void run()}>
      {key ? t('deleteKey') : t('forget')}
    </Button>
  );
}

/** Chosen on another device, or turned off here. */
function Elsewhere({ choice }: { choice: Choice }): VNode {
  const app = useApp();
  const { def } = choice;
  const service = nameOf(def);
  return (
    <div class={styles.now}>
      <div class={styles.name}>
        <h3>{service}</h3>
        <Badge>{t('offHere')}</Badge>
      </div>
      <div class={styles.text}>
        <p>{t('elsewhere', { service })}</p>
        <p class={styles.muted}>
          {isOnDevice(def) ? t('hereDevice') : t('elsewhereCloud', { host: hostOf(def) })}
        </p>
      </div>
      <div class={styles.buttons}>
        <Button variant="primary" onClick={() => turnOnHere(def.id)}>
          {t('turnOnHere', { service })}
        </Button>
        <Forget choice={choice} forget={() => forgetChoice(app)} />
      </div>
    </div>
  );
}

function Offer({ def }: { def: ProviderDef }): VNode {
  const { state, why } = useAvailability(def, null);
  const service = nameOf(def);
  return (
    <li class={styles.entry}>
      <div class={styles.text}>
        <strong>{service}</strong>
        <span class={styles.muted}>
          {isOnDevice(def) ? t('placeDevice') : t('placeCloud', { host: hostOf(def) })}
        </span>
        {why !== undefined && <span class={styles.muted}>{why}</span>}
      </div>
      {state !== 'unavailable' && (
        <Button aria-label={t('setUpService', { service })} onClick={() => void setUp(def)}>
          {t('setUp')}
        </Button>
      )}
    </li>
  );
}

/** Which provider reads documents, and where their text goes. */
export default function AiPanel(): VNode {
  const app = useApp();
  const choice = choiceOf(app);
  const isActive = app.auth.state.value.status === 'active';
  const isOnline = online.value;
  const [state, setState] = useState<'loading' | 'loaded' | 'failed'>('loading');
  const [tries, setTries] = useState(0);

  useEffect(() => {
    if (!isActive) return;
    let current = true;
    setState('loading');
    loadChoice(app).then(
      () => current && setState('loaded'),
      (error: unknown) => {
        console.warn(error);
        if (current) setState('failed');
      },
    );
    return () => {
      current = false;
    };
  }, [app, isActive, isOnline, tries]);

  const others = providers.filter(({ id }) => id !== choice?.def.id);
  return (
    <div class={styles.panel}>
      <p>{t('intro')}</p>
      {!choice && !isActive && <Banner>{t('waiting')}</Banner>}
      {!choice && isActive && state === 'loading' && <Spinner />}
      {!choice && isActive && state === 'failed' && (
        <Banner
          tone="warn"
          action={<Button onClick={() => setTries(tries + 1)}>{t('tryAgain')}</Button>}
        >
          {t('loadFailed')}
        </Banner>
      )}
      {choice &&
        (choice.def.id === providerHere.value ? (
          <Active choice={choice} />
        ) : (
          <Elsewhere choice={choice} />
        ))}
      {(choice || (isActive && state === 'loaded')) && (
        <>
          {choice && <h3>{t('others')}</h3>}
          <ul class={styles.list}>
            {others.map((def) => (
              <Offer key={def.id} def={def} />
            ))}
          </ul>
        </>
      )}
      <p>
        <a href="/privacy/" target="_blank" rel="noopener">
          {t('privacy')}
        </a>
      </p>
    </div>
  );
}
