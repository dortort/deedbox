import type { ComponentChildren, VNode } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { categoryOf } from '@deedbox/registry';
import type { SlotProps } from '../../feature.ts';
import { registryLabel } from '../../i18n/messages.ts';
import { attempt } from '../../shell/attempt.ts';
import { openDialog } from '../../shell/dialogs.tsx';
import { Link } from '../../shell/router.ts';
import { toast } from '../../shell/toasts.tsx';
import { Badge } from '../../ui/Badge.tsx';
import { Button } from '../../ui/Button.tsx';
import { Icon, iconName } from '../../ui/Icon.tsx';
import { IconButton } from '../../ui/IconButton.tsx';
import type { Page } from '../../vault/model.ts';
import { connect, disconnect } from '../../vault/ops/connections.ts';
import { canDismiss, dismiss } from '../../vault/ops/dismiss.ts';
import { linkedPages, openProposals, suggestionId } from './listing.ts';
import type { Linked } from './listing.ts';
import { t } from './strings.ts';
import styles from './ConnectionsPanel.module.css';

const ADD = '[data-add]';

function Entry(p: {
  page: Page | null;
  label: string | undefined;
  children?: ComponentChildren;
}): VNode {
  const { page, label } = p;
  const kind = page?.type?.label ?? categoryOf(page?.doc.type.v ?? '')?.label;
  const facts = [label, kind].filter((fact) => fact !== undefined).map(registryLabel);
  const icon = page ? iconName(categoryOf(page.doc.type.v ?? '')?.icon ?? '') : 'hide';
  return (
    <li class={styles.entry}>
      <span class={styles.icon}>
        <Icon name={icon} />
      </span>
      <div class={styles.text}>
        {page ? <Link href={`/p/${page.id}`}>{page.title}</Link> : <span>{t('hidden')}</span>}
        <span class={styles.facts}>{page ? facts.join(' · ') : t('hiddenHelp')}</span>
      </div>
      {page?.doc.archived.v && <Badge>{t('archived')}</Badge>}
      {p.children && <div class={styles.buttons}>{p.children}</div>}
    </li>
  );
}

export default function ConnectionsPanel({ vault: v, page }: SlotProps['page.section']): VNode {
  const canEdit = v.editable.value && page.can.canEdit;
  const linked = linkedPages(v, page.id);
  const proposals = canEdit ? openProposals(v, page.id) : [];

  const panelRef = useRef<HTMLDivElement>(null);
  /** Takes the focus once a button is gone with its row. */
  const nextRef = useRef<string | null>(null);
  useEffect(() => {
    if (nextRef.current === null || document.activeElement !== document.body) return;
    panelRef.current?.querySelector<HTMLElement>(nextRef.current)?.focus();
    nextRef.current = null;
  });
  const act = async (next: string, work: () => Promise<unknown>, failed = t('failed')) => {
    nextRef.current = next;
    const isDone = await attempt(work, failed);
    if (!isDone) nextRef.current = null;
    return isDone;
  };

  const remove = async ({ id, page: other, connection }: Linked) => {
    const title = other?.title ?? t('hidden');
    if (!(await act(ADD, () => disconnect(v, page.id, id)))) return;
    const { label } = connection;
    // Not as an automatic one, which would never come back after a person has removed it.
    const undo = () => connect(v, page.id, id, label === undefined ? {} : { label });
    toast(t('removed', { title }), {
      action: { label: t('undo'), run: () => void attempt(undo, t('failed')) },
    });
  };

  return (
    <div ref={panelRef} class={styles.panel}>
      {linked.length === 0 ? (
        <p class={styles.muted}>{canEdit ? t('empty') : t('emptyReadOnly')}</p>
      ) : (
        <ul class={styles.list}>
          {linked.map((entry) => (
            <Entry key={entry.id} page={entry.page} label={entry.connection.label}>
              {canEdit && (
                <IconButton
                  icon="close"
                  label={t('remove', { title: entry.page?.title ?? t('hidden') })}
                  onClick={() => void remove(entry)}
                />
              )}
            </Entry>
          ))}
        </ul>
      )}
      {canEdit && (
        <div>
          <Button
            data-add
            icon="add"
            onClick={() => void openDialog(() => import('./AddConnection.tsx'), { vault: v, page })}
          >
            {t('add')}
          </Button>
        </div>
      )}
      {proposals.length > 0 && (
        <div class={styles.proposals}>
          <h3>{t('proposals')}</h3>
          <p class={styles.facts}>{t('proposalsHelp')}</p>
          <ul class={styles.list}>
            {proposals.map(({ pageId, label, page: other }) => (
              <Entry key={pageId} page={other} label={label}>
                <Button
                  aria-label={t('connectTo', { title: other.title })}
                  onClick={() =>
                    void act(`a[href="#/p/${pageId}"]`, () =>
                      connect(v, page.id, pageId, { auto: true, label }),
                    )
                  }
                >
                  {t('connect')}
                </Button>
                {canDismiss(v) && (
                  <Button
                    variant="quiet"
                    aria-label={t('dismiss', { title: other.title })}
                    onClick={() =>
                      void act(
                        ADD,
                        () => dismiss(v, suggestionId(page.id, pageId)),
                        t('dismissFailed'),
                      )
                    }
                  >
                    {t('notNow')}
                  </Button>
                )}
              </Entry>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
