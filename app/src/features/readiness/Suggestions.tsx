import type { VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { registryLabel } from '../../i18n/messages.ts';
import type { Suggestion } from '../../score/compute.ts';
import { answer, hide, isHidden, showAgain } from '../../score/household.ts';
import { attempt } from '../../shell/attempt.ts';
import { Link, navigate } from '../../shell/router.ts';
import { toast } from '../../shell/toasts.tsx';
import { Badge } from '../../ui/Badge.tsx';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { Icon, iconName } from '../../ui/Icon.tsx';
import { IconButton } from '../../ui/IconButton.tsx';
import { Menu } from '../../ui/Menu.tsx';
import type { OpenVault } from '../../vault/open.ts';
import { gapsText, stepFor } from './steps.ts';
import { t } from './strings.ts';
import styles from './readiness.module.css';

const FEW = 5;

/** Its name says what it is for, because several rows have a button with the same text. */
function StepButton(p: { vault: OpenVault; one: Suggestion }): VNode | null {
  const { one, vault } = p;
  const step = stepFor(vault, one);
  const what = <span class="visually-hidden">: {registryLabel(one.item.label)}</span>;
  if (step.kind === 'open') {
    return (
      <Link
        href={step.href}
        class={buttonClass()}
        aria-label={t('openRecord', { name: step.name })}
      >
        {t('open')}
      </Link>
    );
  }
  if (!vault.editable.value) return null;
  if (step.kind === 'confirm') {
    return (
      <Button icon="check" onClick={() => void attempt(() => answer(vault, step.question, 'yes'))}>
        {t('confirm')}
        {what}
      </Button>
    );
  }
  const text = step.kind === 'record' ? t('addRecord') : t('addDocument');
  const [only] = step.choices;
  if (only && step.choices.length === 1) {
    return (
      <Link href={only.href} class={buttonClass()}>
        <Icon name="add" />
        {text}
        {what}
      </Link>
    );
  }
  return (
    <Menu
      label={text}
      icon="add"
      variant="secondary"
      items={step.choices.map(({ id, label, href }) => ({
        id,
        label,
        onSelect: () => navigate(href),
      }))}
    >
      {text}
      {what}
      <Icon name="chevron-down" />
    </Menu>
  );
}

function Row(p: { vault: OpenVault; one: Suggestion }): VNode {
  const { one, vault } = p;
  const { area, gain, item } = one;
  const label = registryLabel(item.label);
  const gaps = gapsText(one);

  const undo = () => void attempt(() => showAgain(vault, item.id));
  const remove = async () => {
    if (!(await attempt(() => hide(vault, item.id)))) return;
    toast(t('hiddenToast'), { action: { label: t('showAgain'), run: undo } });
  };

  return (
    <li class={styles.row}>
      <span class={styles.icon}>
        <Icon name={iconName(area.icon)} />
      </span>
      <div class={styles.text}>
        <h3>{label}</h3>
        <p class={styles.muted}>{registryLabel(item.why)}</p>
        {gaps && <p class={styles.muted}>{gaps}</p>}
      </div>
      <div class={styles.gain}>
        {gain > 0 ? (
          <Badge tone="accent">
            <span aria-hidden="true">{t('gain', { n: gain })}</span>
            <span class="visually-hidden">{t('gainHelp', { n: gain })}</span>
          </Badge>
        ) : (
          <Badge>{t('gainSmall')}</Badge>
        )}
      </div>
      <div class={styles.actions}>
        <StepButton vault={vault} one={one} />
        {vault.editable.value && (
          <IconButton
            icon="hide"
            label={t('hide', { what: label })}
            onClick={() => void remove()}
          />
        )}
      </div>
    </li>
  );
}

export function Suggestions(p: { vault: OpenVault; suggestions: Suggestion[] }): VNode {
  const { suggestions, vault } = p;
  const [isLong, setLong] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const shown = suggestions.filter(({ item }) => !isHidden(vault, item.id));
  const hidden = suggestions.filter(({ item }) => isHidden(vault, item.id));

  const countRef = useRef(shown.length);
  useEffect(() => {
    // The row that was acted on is gone, and the focus with it.
    if (shown.length < countRef.current && document.activeElement === document.body)
      rootRef.current?.focus({ preventScroll: true });
    countRef.current = shown.length;
  }, [shown.length]);

  return (
    <div ref={rootRef} tabIndex={-1} class={styles.panel}>
      {shown.length === 0 && (
        <p class={styles.muted}>{t(hidden.length > 0 ? 'noSuggestions' : 'allDone')}</p>
      )}
      {shown.length > 0 && (
        <ol class={styles.rows}>
          {shown.slice(0, isLong ? shown.length : FEW).map((one) => (
            <Row key={one.item.id} vault={vault} one={one} />
          ))}
        </ol>
      )}
      {shown.length > FEW && (
        <div class={styles.more}>
          <Button variant="quiet" aria-expanded={isLong} onClick={() => setLong(!isLong)}>
            {isLong ? t('showFewer') : t('showAll', { n: shown.length })}
          </Button>
        </div>
      )}
      {hidden.length > 0 && (
        <details class={styles.fold}>
          <summary>{t('hidden', { n: hidden.length })}</summary>
          <ul class={styles.hidden}>
            {hidden.map(({ item }) => {
              const what = registryLabel(item.label);
              return (
                <li key={item.id}>
                  <span>{what}</span>
                  {vault.editable.value && (
                    <Button
                      variant="quiet"
                      aria-label={t('showAgainFor', { what })}
                      onClick={() => void attempt(() => showAgain(vault, item.id))}
                    >
                      {t('showAgain')}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </div>
  );
}
