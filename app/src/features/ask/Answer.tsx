import type { VNode } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { changeTurn } from '../../ask/chat.ts';
import type { KeptTurn } from '../../ask/chat.ts';
import type { Checklist, Citation } from '../../ask/types.ts';
import { registryLabel } from '../../i18n/messages.ts';
import { Markdown } from '../../markdown/Markdown.tsx';
import { attempt } from '../../shell/attempt.ts';
import { Link } from '../../shell/router.ts';
import { toast } from '../../shell/toasts.tsx';
import { Button } from '../../ui/Button.tsx';
import { Icon } from '../../ui/Icon.tsx';
import type { OpenVault } from '../../vault/open.ts';
import { maySaveChecklist, saveChecklist } from './proposals.ts';
import { t } from './strings.ts';
import styles from './ask.module.css';

export function Answer(p: { vault: OpenVault; chatId: string; turn: KeptTurn }): VNode {
  const { chatId, turn, vault } = p;
  return (
    <>
      <h2 class="visually-hidden">{t('answered')}</h2>
      {turn.text && <Markdown text={turn.text} links={false} />}
      {turn.checklist && (
        <Proposed vault={vault} chatId={chatId} turn={turn} list={turn.checklist} />
      )}
      {turn.files.length > 0 && vault.role !== 'partial' && (
        <ToFile vault={vault} files={turn.files} />
      )}
      {turn.citations.length > 0 && (
        <section class={styles.sources}>
          <h3>{t('sources')}</h3>
          <ul>
            {turn.citations.map((citation) => (
              <li key={`${citation.id}/${citation.page}`}>
                <Source vault={vault} citation={citation} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function Source(p: { vault: OpenVault; citation: Citation }): VNode {
  const { id, kind, page } = p.citation;
  const { files, pages } = p.vault.model;
  if (kind === 'page') {
    const record = pages.value.get(id);
    if (!record) return <span class={styles.muted}>{t('sourceGone')}</span>;
    return (
      <Link href={`/p/${id}`} class={styles.source}>
        <Icon name="folder" />
        <span>{record.title}</span>
        {record.type && <small>{registryLabel(record.type.label)}</small>}
      </Link>
    );
  }
  const file = files.value.get(id);
  if (!file) return <span class={styles.muted}>{t('sourceGone')}</span>;
  const { name } = file.item;
  return (
    <Link href={page === null ? `/f/${id}` : `/f/${id}?page=${page}`} class={styles.source}>
      <Icon name="file" />
      <span>{page === null ? name : t('sourcePage', { name, page })}</span>
    </Link>
  );
}

function Proposed(p: { vault: OpenVault; chatId: string; turn: KeptTurn; list: Checklist }): VNode {
  const { chatId, list, turn, vault } = p;
  const [isSaving, setSaving] = useState(false);
  // Chosen once, so that trying again makes no second record.
  const idRef = useRef(crypto.randomUUID());
  const saved = vault.model.pages.value.get(list.pageId ?? '');
  const save = async () => {
    setSaving(true);
    await attempt(async () => {
      const pageId = await saveChecklist(vault, idRef.current, list);
      const { key, ...rest } = turn;
      await changeTurn(vault.app, chatId, key, { ...rest, checklist: { ...list, pageId } });
      toast(t('checklistSaved'));
    }, t('saveFailed'));
    setSaving(false);
  };
  return (
    <section class={styles.proposal}>
      <h3>{list.title}</h3>
      <ul class={styles.checklist}>
        {list.items.map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ul>
      {saved ? (
        <p class={styles.line}>
          <Icon name="check" />
          {t('checklistSaved')} <Link href={`/p/${saved.id}`}>{t('openRecord')}</Link>
        </p>
      ) : (
        maySaveChecklist(vault) && (
          <div>
            <Button icon="resources" busy={isSaving} onClick={() => void save()}>
              {t('saveChecklist')}
            </Button>
          </div>
        )
      )}
    </section>
  );
}

function ToFile(p: { vault: OpenVault; files: readonly string[] }): VNode {
  const files = p.files.flatMap((id) => p.vault.model.files.value.get(id) ?? []);
  if (files.length === 0) return <></>;
  return (
    <section class={styles.proposal}>
      <h3>{t('toFile')}</h3>
      <p class={styles.muted}>{t('toFileHelp')}</p>
      <ul class={styles.toFile}>
        {files.map(({ id, item, status }) => (
          <li key={id}>
            {status === 'inbox' ? (
              <Link href={`/inbox/${id}`} class={styles.source}>
                <Icon name="inbox" />
                <span>{t('reviewFile', { name: item.name })}</span>
              </Link>
            ) : (
              <Link href={`/f/${id}`} class={styles.source}>
                <Icon name="check" />
                <span>{t('isFiled', { name: item.name })}</span>
              </Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
