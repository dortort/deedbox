import { docType, registry } from '@deedbox/registry';
import type { ComponentChildren, VNode } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { useApp } from '../../app.ts';
import { registryLabel } from '../../i18n/messages.ts';
import { searchIndex } from '../../search/index.ts';
import type { SearchResult } from '../../search/index.ts';
import { navigate } from '../../shell/router.ts';
import { Badge } from '../../ui/Badge.tsx';
import { Icon, iconName } from '../../ui/Icon.tsx';
import type { IconName } from '../../ui/Icon.tsx';
import { Spinner } from '../../ui/Spinner.tsx';
import type { OpenVault } from '../../vault/open.ts';
import { commandsFor } from './commands.ts';
import { FIELD_ID } from './palette.ts';
import { recentItems } from './recents.ts';
import { t } from './strings.ts';
import { useInside } from './useInside.ts';
import styles from './Palette.module.css';

interface Option {
  id: string;
  icon: IconName | 'busy';
  label: string;
  detail?: string;
  badge?: string;
  /** Leaves the palette and does this. */
  go?: () => void;
  /** Does this and stays. An option with neither only says something. */
  stay?: () => void;
}

interface Group {
  id: string;
  label: string;
  options: Option[];
}

function joined(...parts: (string | undefined)[]): string {
  return parts.filter(Boolean).join(' · ');
}

function resultOption(v: OpenVault, found: SearchResult, group: string): Option {
  if (found.kind === 'page') {
    const { id, title, type, category, doc } = found.page;
    const own = registry.categories.find((other) => other.id === category);
    return {
      id: `${group}-${id}`,
      icon: iconName(own?.icon ?? ''),
      label: title,
      detail: joined(own && registryLabel(own.label), type ? registryLabel(type.label) : ''),
      ...(doc.archived.v && { badge: t('archived') }),
      go: () => navigate(`/p/${id}`),
    };
  }
  const { id, item, entry, pageId, status } = found.file;
  const page = v.model.pages.value.get(pageId ?? '');
  const type = docType(entry?.docType ?? '');
  return {
    id: `${group}-${id}`,
    icon: 'file',
    label: item.name,
    detail: joined(page?.title, type && registryLabel(type.label)),
    ...(status === 'inbox' && { badge: t('inbox') }),
    go: () => navigate(`/f/${id}`),
  };
}

export interface PaletteProps {
  vault: OpenVault;
  query: string;
  onQuery: (query: string) => void;
  /** Gets what the chosen option does. */
  onChoose: (go: () => void) => void;
  /** How many records and how many files to list. */
  most: number;
  /** `/search` lists more than this one does. */
  hasMore?: boolean;
  focusFirst?: boolean;
  /** Shown while nothing is typed. */
  hint?: ComponentChildren;
}

/** The field, and below it what was opened last, or what matches, with the actions of every feature. */
export function Palette(p: PaletteProps): VNode {
  const { vault: v, query } = p;
  const auth = useApp().auth.state.value;
  const listRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const typed = query.trim();

  const inside = useInside(v, typed);

  const results = typed ? searchIndex(v).search(typed) : [];
  const pages = results.filter(({ kind }) => kind === 'page');
  const files = results.filter(({ kind }) => kind === 'file');

  function insideOptions(): Option[] {
    const id = 'inside';
    switch (inside.status) {
      case 'idle':
      case 'failed': {
        const isReachable = auth.status === 'active' && v.feed.status.value !== 'offline';
        if (!isReachable) return [];
        const label =
          inside.status === 'failed' ? t('insideFailed') : t('insideSearch', { query: typed });
        return [{ id, icon: 'search', label, stay: inside.search }];
      }
      case 'searching':
        return [{ id, icon: 'busy', label: t('insideSearching') }];
      case 'done': {
        const listed = new Set(files.map((found) => found.kind === 'file' && found.file.id));
        // A file can have left the household since Drive answered.
        const more = inside.files.filter(
          ({ id: fileId }) => !listed.has(fileId) && v.model.files.value.has(fileId),
        );
        if (more.length === 0) {
          return [{ id, icon: 'info', label: t('insideNone', { query: typed }) }];
        }
        return more.map((file) => resultOption(v, { kind: 'file', file }, id));
      }
    }
  }

  const shown = (found: SearchResult[], group: string): Option[] =>
    found.slice(0, p.most).map((result) => resultOption(v, result, group));

  /** A list that was cut says so, and leads to the rest where there is a longer one. */
  function cut(found: SearchResult[], group: string, label: string): Option[] {
    if (found.length <= p.most) return shown(found, group);
    const rest: Option = p.hasMore
      ? {
          id: `${group}-all`,
          icon: 'chevron-right',
          label,
          go: () => navigate(`/search?q=${encodeURIComponent(typed)}`),
        }
      : { id: `${group}-all`, icon: 'info', label: t('narrow', { n: p.most }) };
    return [...shown(found, group), rest];
  }

  const commands: Option[] = commandsFor(typed).map((command) => ({
    id: `command-${command.id}`,
    icon: 'chevron-right',
    label: command.title(typed),
    go: () => void command.run(typed),
  }));
  const groups: Group[] = (
    typed
      ? [
          {
            id: 'records',
            label: t('records'),
            options: cut(pages, 'records', t('allRecords', { n: pages.length })),
          },
          {
            id: 'files',
            label: t('files'),
            options: cut(files, 'files', t('allFiles', { n: files.length })),
          },
          { id: 'inside', label: t('inside'), options: insideOptions() },
          { id: 'commands', label: t('commands'), options: commands },
        ]
      : [
          { id: 'recent', label: t('recent'), options: shown(recentItems(v), 'recent') },
          { id: 'commands', label: t('commands'), options: commands },
        ]
  ).filter(({ options }) => options.length > 0);
  const options = groups.flatMap((group) => group.options);
  const at = Math.min(active, options.length - 1);
  const current = options[at];
  const idOf = (option: Option) => `${FIELD_ID}-${option.id}`;

  useLayoutEffect(() => {
    const selected = listRef.current?.querySelector('[aria-selected=true]');
    selected?.scrollIntoView({ block: 'nearest' });
  }, [at]);

  const choose = (option: Option) => {
    if (option.go) p.onChoose(option.go);
    else option.stay?.();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.isComposing || !current) return;
    if (event.key === 'ArrowDown') setActive((at + 1) % options.length);
    else if (event.key === 'ArrowUp') setActive(at === 0 ? options.length - 1 : at - 1);
    else if (event.key === 'Enter') choose(current);
    else return;
    event.preventDefault();
  };

  return (
    <div class={styles.palette}>
      <div class={styles.field}>
        <Icon name="search" />
        <input
          id={FIELD_ID}
          type="text"
          role="combobox"
          class={styles.input}
          // oxlint-disable-next-line jsx-a11y/no-autofocus -- the dialog exists only to type here
          autoFocus={p.focusFirst ?? false}
          autocomplete="off"
          autocapitalize="off"
          spellcheck={false}
          enterkeyhint="search"
          placeholder={t('placeholder')}
          aria-label={t('field')}
          aria-autocomplete="list"
          aria-expanded={options.length > 0}
          aria-controls={`${FIELD_ID}-list`}
          aria-activedescendant={current && idOf(current)}
          value={query}
          onInput={(event) => {
            setActive(0);
            p.onQuery(event.currentTarget.value);
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      <div class={styles.results}>
        {typed && results.length === 0 && (
          <div class={styles.nothing}>
            <p>{t('nothing', { query: typed })}</p>
            <p>{t('nothingHelp')}</p>
          </div>
        )}
        {!typed && groups[0]?.id !== 'recent' && <p class={styles.nothing}>{t('start')}</p>}
        <div ref={listRef} id={`${FIELD_ID}-list`} role="listbox" aria-label={t('title')}>
          {groups.map((group) => (
            <div key={group.id} role="group" aria-labelledby={`${FIELD_ID}-${group.id}-title`}>
              <div id={`${FIELD_ID}-${group.id}-title`} class={styles.group} role="presentation">
                {group.label}
              </div>
              {group.options.map((option) => (
                // The field keeps the focus and has the keys.
                // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus
                <div
                  key={option.id}
                  id={idOf(option)}
                  role="option"
                  aria-selected={option === current}
                  aria-disabled={!option.go && !option.stay}
                  class={styles.option}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(option)}
                >
                  {option.icon === 'busy' ? <Spinner /> : <Icon name={option.icon} />}
                  <span class={styles.text}>
                    <span class={styles.label}>{option.label}</span>
                    {option.detail && <span class={styles.detail}>{option.detail}</span>}
                  </span>
                  {option.badge && <Badge>{option.badge}</Badge>}
                </div>
              ))}
            </div>
          ))}
        </div>
        {!typed && p.hint}
      </div>
      <span class="visually-hidden" role="status">
        {typed && t('results', { n: results.length })}
      </span>
    </div>
  );
}
