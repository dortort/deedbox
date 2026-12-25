import type { ComponentChildren, VNode } from 'preact';
import { useApp } from '../../app.ts';
import { actionsFor } from '../../features.ts';
import { formatBytes, formatInstant } from '../../i18n/format.ts';
import { OfflineMark } from '../../offline/OfflineMark.tsx';
import { Preview } from '../../preview/Preview.tsx';
import { Link } from '../../shell/router.ts';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { Card } from '../../ui/Card.tsx';
import { EmptyState } from '../../ui/EmptyState.tsx';
import type { VaultFile } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { defaultEntry } from '../../vault/ops/record.ts';
import { FileMenu } from './FileRow.tsx';
import { personName, typeName } from './list.ts';
import { linkedPages, placeOfFile } from './places.ts';
import { t } from './strings.ts';
import styles from './files.module.css';

/** The ones to have at hand. All of them are in the menu too. */
const FIRST = ['download', 'print'];

export default function File(p: { params: Record<string, string>; query: URLSearchParams }): VNode {
  const vault = useApp().vault.value;
  const file = vault?.model.files.value.get(p.params.fileId ?? '');
  if (!vault || !file) {
    return (
      <div class={styles.screen}>
        <h1>{t('fileMissing')}</h1>
        <EmptyState
          icon="file"
          action={
            <Link href="/files" class={buttonClass()}>
              {t('goToFiles')}
            </Link>
          }
        >
          <p>{t('fileMissingHelp')}</p>
        </EmptyState>
      </div>
    );
  }
  const target = { vault, file, page: vault.model.pages.value.get(file.pageId ?? '') ?? null };
  const actions = actionsFor('file', target);
  const first = actions.filter(({ id }) => FIRST.includes(id));
  const typing = actions.find(({ id }) => id === 'type');
  return (
    <div class={styles.screen}>
      <header class={styles.header}>
        <div class={styles.about}>
          <h1>{file.item.name}</h1>
          <p>
            <Place vault={vault} file={file} /> <OfflineMark fileId={file.id} />
          </p>
        </div>
        <div class={styles.buttons}>
          {first.map((action) => (
            <Button key={action.id} icon={action.icon} onClick={() => void action.run(target)}>
              {action.title()}
            </Button>
          ))}
          <FileMenu {...target} />
        </div>
      </header>
      <div class={styles.viewer}>
        <section aria-label={t('preview')}>
          <Preview file={file} page={Number(p.query.get('page')) || 1} />
        </section>
        <Facts vault={vault} file={file} onType={typing && (() => void typing.run(target))} />
      </div>
    </div>
  );
}

function Place(p: { vault: OpenVault; file: VaultFile }): VNode {
  const { vault, file } = p;
  const place = placeOfFile(vault, file);
  const isOpen = file.pageId !== null && vault.model.pages.value.has(file.pageId);
  return isOpen ? <Link href={`/p/${file.pageId}`}>{place}</Link> : <>{place}</>;
}

function sourceName(source: string): string {
  const names: Record<string, string> = {
    drive: t('sourceDrive'),
    extension: t('sourceExtension'),
    gmail: t('sourceGmail'),
    letter: t('sourceLetter'),
    scan: t('sourceScan'),
    share: t('sourceShare'),
    summary: t('sourceSummary'),
    upload: t('sourceUpload'),
  };
  return Object.hasOwn(names, source) ? (names[source] ?? '') : '';
}

/** The person, for a file that belongs to somebody else. */
function ownerOf(vault: OpenVault, file: VaultFile): string | undefined {
  const id = file.item.owners?.[0]?.permissionId;
  return id === undefined || id === vault.me ? undefined : personName(vault, id, file);
}

function Facts(p: {
  vault: OpenVault;
  file: VaultFile;
  /** Opens the choice of the type. None for those who cannot change it. */
  onType: (() => void) | undefined;
}): VNode {
  const { file, onType, vault } = p;
  const { item } = file;
  const entry = file.entry ?? defaultEntry(file);
  const also = linkedPages(vault, file.id);
  const facts: [string, ComponentChildren][] = [
    [
      t('documentType'),
      onType ? (
        <span key="type" class={styles.type}>
          {typeName(entry.docType) || <span class={styles.muted}>{t('noType')}</span>}
          <Button variant="quiet" aria-label={t('changeType')} onClick={onType}>
            {t('change')}
          </Button>
        </span>
      ) : (
        typeName(entry.docType)
      ),
    ],
    [t('summary'), entry.summary],
    [t('location'), <Place key="place" vault={vault} file={file} />],
    [
      t('shownAlso'),
      also.length > 0 &&
        also.map(({ id, title }) => (
          <p key={id}>
            <Link href={`/p/${id}`}>{title}</Link>
          </p>
        )),
    ],
    [t('original'), item.originalFilename ?? item.name],
    [t('size'), formatBytes(Number(item.size ?? 0))],
    [t('addedOn'), formatInstant(entry.addedAt)],
    [t('addedBy'), personName(vault, entry.addedBy, file)],
    // Nobody else can delete it for good, and it stays theirs when they leave.
    [t('owner'), ownerOf(vault, file)],
    [t('source'), sourceName(entry.source)],
    [t('keywords'), entry.keywords.join(', ')],
  ];
  return (
    <Card title={t('details')}>
      <dl class={styles.details}>
        {facts
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
      </dl>
    </Card>
  );
}
