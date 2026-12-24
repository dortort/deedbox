import type { VNode } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../../app.ts';
import type { App } from '../../app.ts';
import { features } from '../../features.ts';
import { Link, matchRoute } from '../../shell/router.ts';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { Card } from '../../ui/Card.tsx';
import { Icon } from '../../ui/Icon.tsx';
import type { PrefsDoc } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import { prefKey, stepsOf } from './overview.ts';
import type { Step, StepId } from './overview.ts';
import { t } from './strings.ts';
import styles from './GettingStarted.module.css';

const GOOGLE_TWO_STEP = 'https://myaccount.google.com/signinoptions/twosv';
const INSTALL_GUIDE = '/docs/install-and-offline/';

const texts = (id: StepId) =>
  ({
    record: { title: t('record'), help: t('recordHelp'), go: t('recordGo') },
    file: { title: t('file'), help: t('fileHelp'), go: t('fileGo') },
    twoStep: { title: t('twoStep'), help: t('twoStepHelp'), go: t('twoStepGo') },
    install: { title: t('install'), help: t('installHelp'), go: t('installGo') },
    invite: { title: t('invite'), help: t('inviteHelp'), go: t('inviteGo') },
  })[id];

function StepLink(p: { id: StepId; children: string }): VNode {
  switch (p.id) {
    case 'record':
    case 'file':
    case 'invite': {
      const href = { record: '/c/family', file: '/add', invite: '/people' }[p.id];
      return (
        <Link href={href} class={buttonClass()}>
          {p.children}
        </Link>
      );
    }
    case 'twoStep':
    case 'install':
      return (
        <a
          href={p.id === 'install' ? INSTALL_GUIDE : GOOGLE_TWO_STEP}
          target="_blank"
          rel="noopener"
          class={buttonClass()}
        >
          {p.children}
          <Icon name="external" />
        </a>
      );
  }
}

function StepRow(p: { step: Step; onDone: () => void }): VNode {
  const { id, done, manual } = p.step;
  const { title, help, go } = texts(id);
  return (
    <li class={styles.step}>
      <span class={done ? styles.done : styles.open}>{done && <Icon name="check" />}</span>
      <div class={styles.text}>
        <h3>
          {title}
          {done && <span class="visually-hidden"> ({t('done')})</span>}
        </h3>
        {!done && <p>{help}</p>}
      </div>
      {!done && (
        <div class={styles.actions}>
          <StepLink id={id}>{go}</StepLink>
          {manual && (
            <Button
              variant="quiet"
              aria-label={t('markDoneFor', { step: title })}
              onClick={p.onDone}
            >
              {t('markDone')}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

const prefsOf = (app: App) => app.private.doc<PrefsDoc>('prefs.json');

async function remember(app: App, what: StepId | 'hidden'): Promise<void> {
  try {
    await prefsOf(app).edit((e) => e.set(['ui', prefKey(what)], true));
  } catch (error) {
    // The list then shows again next time, which is no reason to disturb anybody.
    console.warn(error);
  }
}

export function GettingStarted(p: { vault: OpenVault }): VNode | null {
  const app = useApp();
  const [loaded, setLoaded] = useState(false);
  const prefs = prefsOf(app).value.value;

  useEffect(() => {
    const load = async () => {
      const found = await prefsOf(app).load();
      const isInstalled = matchMedia('(display-mode: standalone)').matches;
      if (isInstalled && found?.ui?.[prefKey('install')]?.v !== true)
        await remember(app, 'install');
    };
    void load()
      .catch(console.warn)
      .finally(() => setLoaded(true));
  }, [app]);

  const canInvite = matchRoute(
    features.flatMap((feature) => feature.routes ?? []),
    '/people',
  );
  const steps = stepsOf(p.vault, prefs, { canInvite: canInvite !== null });
  // Not before it is known whether the person has hidden it.
  if (steps.length === 0 || (!prefs && !loaded)) return null;
  const done = steps.filter((step) => step.done).length;

  return (
    <Card
      title={t('startTitle')}
      actions={
        <span class={styles.progress}>{t('startProgress', { done, total: steps.length })}</span>
      }
    >
      <ul class={styles.steps}>
        {steps.map((step) => (
          <StepRow key={step.id} step={step} onDone={() => void remember(app, step.id)} />
        ))}
      </ul>
      <div class={styles.hide}>
        <Button variant="quiet" onClick={() => void remember(app, 'hidden')}>
          {t('hide')}
        </Button>
      </div>
    </Card>
  );
}
