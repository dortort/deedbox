import type { FieldDef } from '@deedbox/registry';
import { normaliseField } from '@deedbox/registry/fields.ts';
import type { VNode } from 'preact';
import { registryLabel } from '../i18n/messages.ts';
import { Button } from '../ui/Button.tsx';
import { Icon } from '../ui/Icon.tsx';
import { Masked } from '../ui/Masked.tsx';
import { requestUnlock } from '../vault/fieldLock.ts';
import type { FieldRead } from '../vault/fieldLock.ts';
import type { FieldValue } from '../vault/formats.ts';
import { t } from './strings.ts';
import { fitted, valueLines, valueText } from './values.ts';
import styles from './forms.module.css';

/** A value as people read it. A sensitive one stays hidden until they ask for it. */
export function FieldValueView(p: { def: FieldDef; value: FieldValue }): VNode {
  const { value } = p;
  const def = fitted(p.def, value);
  if (def.sensitive) {
    return <Masked label={registryLabel(def.label)} value={valueText(def, value)} />;
  }
  const lines = valueLines(def, value);
  const text = lines.join('\n');
  if (def.kind === 'phone') return <a href={`tel:${text.replace(/[^\d+*#,;]/g, '')}`}>{text}</a>;
  if (def.kind === 'email') return <a href={`mailto:${text}`}>{text}</a>;
  if (def.kind === 'url') {
    // What is stored may come from anywhere, and only this form of it is known to be a web address.
    const href = normaliseField(def, value) as string;
    return (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {webName(text)}
      </a>
    );
  }
  if ((def.kind === 'list' || def.kind === 'shares') && lines.length > 1) {
    return (
      <ul class={styles.values}>
        {lines.map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ul>
    );
  }
  return <span class={styles.lines}>{text}</span>;
}

function webName(url: string): string {
  return url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
}

/** Stands for a value that is sealed with the passphrase of the household. */
export function LockedValue(p: { label: string }): VNode {
  const unlock = requestUnlock.value;
  return (
    <span class={styles.locked}>
      <Icon name="lock" />
      <span>{t('locked')}</span>
      {unlock && (
        <Button
          variant="quiet"
          aria-label={t('unlock', { label: p.label })}
          onClick={() => void unlock()}
        >
          {t('unlockShort')}
        </Button>
      )}
    </span>
  );
}

/** What `readField` gives. Nothing is shown for an empty field. */
export function FieldReadView(p: { def: FieldDef; read: FieldRead<FieldValue> }): VNode | null {
  switch (p.read.state) {
    case 'value':
      return <FieldValueView def={p.def} value={p.read.v} />;
    case 'locked':
      return <LockedValue label={registryLabel(p.def.label)} />;
    case 'empty':
      return null;
  }
}
