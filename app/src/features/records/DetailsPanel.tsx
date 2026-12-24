import type { FieldDef } from '@deedbox/registry';
import type { VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { SlotProps } from '../../feature.ts';
import { FieldInput } from '../../forms/FieldInput.tsx';
import { FieldReadView, FieldValueView, LockedValue } from '../../forms/FieldValueView.tsx';
import { registryLabel } from '../../i18n/messages.ts';
import { Button } from '../../ui/Button.tsx';
import { fieldLock } from '../../vault/fieldLock.ts';
import type { FieldValue, Money } from '../../vault/formats.ts';
import type { Page } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { justMade } from './actions.ts';
import { detailsOf, misfitOf } from './details.ts';
import type { Detail } from './details.ts';
import { pathKey } from './drafts.ts';
import type { Drafts } from './drafts.ts';
import { canEdit } from './rights.ts';
import { SaveProblem } from './SaveProblem.tsx';
import { t } from './strings.ts';
import { useDrafts } from './useDrafts.ts';
import styles from './records.module.css';

const WIDE = new Set<FieldDef['kind']>(['address', 'list', 'multiline', 'shares']);

function DetailInput(p: {
  vault: OpenVault;
  detail: Detail;
  drafts: Drafts;
  currency: string | undefined;
  onProblem: (isWrong: boolean) => void;
}): VNode {
  const { currency, detail, drafts, vault } = p;
  const { def, read } = detail;
  const path: ['fields', string] = ['fields', def.key];
  const typed = drafts.values.value.get(pathKey(path));
  const label = registryLabel(def.label);
  const isClosed = def.sensitive && vault.model.locked.value && !fieldLock.value;
  if (read.state === 'locked' || isClosed) {
    return (
      <div class={styles.closed}>
        <span class={styles.label}>{label}</span>
        <LockedValue label={label} />
      </div>
    );
  }
  const stored = read.state === 'value' ? read.v : null;
  const misfit = misfitOf(detail);
  const put = (value: FieldValue | null) => drafts.put(path, value);
  return (
    <div
      class={WIDE.has(def.kind) ? styles.wide : undefined}
      onFocusOut={(event) => {
        // Moving between the parts of one field is not leaving it.
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        if (drafts.values.peek().size > 0) void drafts.flush();
      }}
    >
      <FieldInput
        def={def}
        value={typed === undefined ? stored : typed}
        onChange={put}
        onProblem={p.onProblem}
        {...(currency !== undefined && { currency })}
      />
      {misfit !== null && typed === undefined && (
        <p class={styles.misfit}>
          {t('misfit')}
          <FieldValueView def={def} value={misfit} />
        </p>
      )}
    </div>
  );
}

function DetailList(p: { details: Detail[] }): VNode {
  return (
    <dl class={styles.details}>
      {p.details.map(({ def, read }) => (
        <div key={def.key} class={WIDE.has(def.kind) ? styles.wide : undefined}>
          <dt>{registryLabel(def.label)}</dt>
          <dd>
            <FieldReadView def={def} read={read} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** What most amounts of the household are in, so that nobody has to choose it each time. */
function usualCurrency(vault: OpenVault): string | undefined {
  const counts = new Map<string, number>();
  for (const { doc } of vault.model.pages.value.values()) {
    for (const { v } of Object.values(doc.fields)) {
      const currency = (v as Money | null)?.currency;
      if (typeof currency === 'string') counts.set(currency, (counts.get(currency) ?? 0) + 1);
    }
  }
  return [...counts].toSorted(([, a], [, b]) => b - a)[0]?.[0];
}

/** A record that was just made is there to be filled in. */
function takeJustMade(page: Page): boolean {
  return justMade.peek() === page.id;
}

export default function DetailsPanel(p: SlotProps['page.section']): VNode {
  const { page, vault } = p;
  const [isOpen, setOpen] = useState(() => takeJustMade(page));
  const drafts = useDrafts(vault, page, 'detailsChanged');
  useEffect(() => {
    if (justMade.peek() === page.id) justMade.value = null;
  }, [page.id]);
  const panelRef = useRef<HTMLDivElement>(null);
  const wrongRef = useRef(new Set<string>());
  const { declared, other } = detailsOf(page);
  const mayEdit = canEdit(vault, page);
  // What is typed stays in sight until it is saved, also when the connection is lost.
  const isEditing = isOpen && (mayEdit || drafts.values.value.size > 0);
  const filled = declared.filter(({ read }) => read.state !== 'empty');
  const isBlank = filled.length === 0 && other.length === 0;
  const currency = isEditing ? usualCurrency(vault) : undefined;
  const groups = [
    { id: 'declared', title: null, all: declared, filled },
    { id: 'other', title: t('otherDetails'), all: other, filled: other },
  ].filter((group) => (isEditing ? group.all : group.filled).length > 0);

  const toggle = (button: HTMLElement) => {
    // Closing now would throw away what was typed and does not fit.
    if (isEditing && wrongRef.current.size > 0) {
      // Leaving the control makes it say what is wrong, with the next rendering.
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      setTimeout(() => panelRef.current?.querySelector<HTMLElement>('[aria-invalid]')?.focus());
      return;
    }
    button.focus();
    setOpen(!isEditing);
    if (isEditing) void drafts.end();
  };

  return (
    <div ref={panelRef} class={styles.panel}>
      <SaveProblem drafts={drafts} />
      {isBlank && !isEditing && <p class={styles.muted}>{t('noDetails')}</p>}
      {groups.map((group) => (
        <div key={group.id} class={styles.panel}>
          {group.title && <h3>{group.title}</h3>}
          {isEditing ? (
            <div class={styles.inputs}>
              {group.all.map((detail) => (
                <DetailInput
                  key={detail.def.key}
                  vault={vault}
                  detail={detail}
                  drafts={drafts}
                  currency={currency}
                  onProblem={(isWrong) => {
                    if (isWrong) wrongRef.current.add(detail.def.key);
                    else wrongRef.current.delete(detail.def.key);
                  }}
                />
              ))}
            </div>
          ) : (
            <DetailList details={group.filled} />
          )}
        </div>
      ))}
      {(mayEdit || isEditing) && (
        <div>
          <Button
            variant={isEditing ? 'primary' : 'secondary'}
            icon={isEditing ? 'check' : 'edit'}
            // An error that appears on leaving a field would move the button away under the pointer.
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => toggle(event.currentTarget)}
          >
            {isEditing ? t('done') : isBlank ? t('addDetails') : t('editDetails')}
          </Button>
        </div>
      )}
    </div>
  );
}
