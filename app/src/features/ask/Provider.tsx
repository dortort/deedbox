import type { ComponentChildren, VNode } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import {
  choiceOf,
  isOnDevice,
  loadChoice,
  nameOf,
  providerHere,
  turnOnHere,
} from '../../ai/active.ts';
import { activeProvider } from '../../ai/types.ts';
import type { AiProvider } from '../../ai/types.ts';
import { useApp } from '../../app.ts';
import { online } from '../../core/online.ts';
import { Link } from '../../shell/router.ts';
import { Banner } from '../../ui/Banner.tsx';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { Card } from '../../ui/Card.tsx';
import { Icon } from '../../ui/Icon.tsx';
import type { IconName } from '../../ui/Icon.tsx';
import { Spinner } from '../../ui/Spinner.tsx';
import { t } from './strings.ts';
import styles from './ask.module.css';

export function whereItGoes(ai: AiProvider): string {
  return isOnDevice(ai) ? t('staysHere') : t('sends', { service: nameOf(ai) });
}

const OPTIONS = [
  { icon: 'check', title: 'optionChrome', help: 'optionChromeHelp' },
  { icon: 'download', title: 'optionDownload', help: 'optionDownloadHelp' },
  { icon: 'passwords', title: 'optionKey', help: 'optionKeyHelp' },
] as const satisfies { icon: IconName; title: string; help: string }[];

function Options(): VNode {
  return (
    <Card title={t('setUpTitle')}>
      <p>{t('setUpBody')}</p>
      <ul class={styles.options}>
        {OPTIONS.map(({ help, icon, title }) => (
          <li key={title}>
            <Icon name={icon} />
            <div>
              <strong>{t(title)}</strong>
              <p class={styles.muted}>{t(help)}</p>
            </div>
          </li>
        ))}
      </ul>
      <Link href="/settings" class={`${buttonClass('primary')} ${styles.start}`}>
        {t('setUp')}
      </Link>
    </Card>
  );
}

/** Shows the children once a model can answer, and until then what is in the way. */
export function WithProvider(p: { children: (ai: AiProvider) => ComponentChildren }): VNode {
  const app = useApp();
  const ai = activeProvider.value;
  const [state, setState] = useState<'loading' | 'loaded' | 'failed'>('loading');
  const [again, setAgain] = useState(0);
  const canLoad = app.auth.state.value.status === 'active' && online.value;
  useEffect(() => {
    if (!canLoad) return;
    let isCurrent = true;
    const set = (next: typeof state) => {
      if (isCurrent) setState(next);
    };
    setState((now) => (now === 'failed' ? 'loading' : now));
    loadChoice(app).then(
      () => set('loaded'),
      (error: unknown) => {
        console.warn(error);
        set('failed');
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [app, canLoad, again]);

  if (ai) return <>{p.children(ai)}</>;
  const choice = choiceOf(app);
  if (choice) {
    const service = nameOf(choice.def);
    const isHere = providerHere.value === choice.def.id;
    return (
      <Card title={t(isHere ? 'startingTitle' : 'elsewhereTitle', { service })}>
        <p>{isHere ? t('startingBody') : t('elsewhereBody', { service })}</p>
        {isHere ? (
          <Link href="/settings" class={`${buttonClass()} ${styles.start}`}>
            {t('settings')}
          </Link>
        ) : (
          <div>
            <Button variant="primary" onClick={() => turnOnHere(choice.def.id)}>
              {t('turnOn', { service })}
            </Button>
          </div>
        )}
      </Card>
    );
  }
  if (state === 'loaded') return <Options />;
  if (state === 'failed' || !canLoad) {
    return (
      <Banner
        tone="warn"
        action={canLoad && <Button onClick={() => setAgain(again + 1)}>{t('tryAgain')}</Button>}
      >
        {t('choiceFailed')}
      </Banner>
    );
  }
  return (
    <p role="status" class={styles.line}>
      <Spinner /> {t('loadingChoice')}
    </p>
  );
}
