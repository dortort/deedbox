import type { VNode } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { useApp } from '../../app.ts';
import type { PanelDef } from '../../feature.ts';
import { panelsFor } from '../../features.ts';
import { registryLabel } from '../../i18n/messages.ts';
import { householdName } from '../../shell/households.ts';
import { Lazy } from '../../shell/Lazy.tsx';
import { Link, navigate } from '../../shell/router.ts';
import { focusHeading } from '../../shell/Screen.tsx';
import { buttonClass } from '../../ui/Button.tsx';
import { Card } from '../../ui/Card.tsx';
import { EmptyState } from '../../ui/EmptyState.tsx';
import { Icon, iconName } from '../../ui/Icon.tsx';
import { Tabs } from '../../ui/Tabs.tsx';
import type { VaultFile } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { GettingStarted } from './GettingStarted.tsx';
import { singleFiles, tilesOf } from './overview.ts';
import { t } from './strings.ts';
import styles from './HomeScreen.module.css';

function Categories(p: { vault: OpenVault }): VNode | null {
  const tiles = tilesOf(p.vault);
  if (tiles.length === 0) return null;
  return (
    <section class={styles.categories} aria-label={t('categories')}>
      <ul class={styles.tiles}>
        {tiles.map(({ category, count }) => (
          <li key={category.id}>
            <Link href={`/c/${category.id}`} class={styles.tile}>
              <span class={styles.icon}>
                <Icon name={iconName(category.icon)} />
              </span>
              <span class={styles.name}>{registryLabel(category.label)}</span>
              <span class={styles.count}>{count > 0 ? t('count', { n: count }) : t('empty')}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function SingleFiles(p: { files: VaultFile[] }): VNode {
  return (
    <section class={styles.files} aria-labelledby="single-files">
      <h2 id="single-files">{t('singleFiles')}</h2>
      <ul class={styles.tiles}>
        {p.files.map(({ id, item }) => (
          <li key={id}>
            <Link href={`/f/${encodeURIComponent(id)}`} class={styles.tile}>
              <span class={styles.icon}>
                <Icon name="file" />
              </span>
              <span class={styles.fileName}>{item.name}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What somebody who is no full member can open, which may be no more than one file. */
function Shared(p: { vault: OpenVault }): VNode {
  const { vault } = p;
  const files = singleFiles(vault);
  return (
    <>
      <Categories vault={vault} />
      {files.length > 0 && <SingleFiles files={files} />}
      {files.length === 0 && tilesOf(vault).length === 0 && (
        <EmptyState icon="lock">
          <p>{t('nothingShared')}</p>
        </EmptyState>
      )}
    </>
  );
}

type HomePanel = Extract<PanelDef, { slot: 'home.card' }>;

/** A card can go away because of a button in it. The focus then goes on to the card after it. */
function HomeCard(p: { card: HomePanel; vault: OpenVault }): VNode {
  const { card, vault } = p;
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const own = ref.current;
    return () => {
      if (!own?.contains(document.activeElement)) return;
      focusHeading(own.nextElementSibling?.querySelector('h2') ?? document.querySelector('h1'));
    };
  }, []);
  return (
    <div ref={ref} class={styles.card}>
      <Card title={card.title()}>
        <Lazy load={card.load} props={{ vault }} />
      </Card>
    </div>
  );
}

/** The chosen tab is in the address, so that Back returns to it. */
function HouseholdTabs(p: { vault: OpenVault; chosen: string | null }): VNode | null {
  const { vault } = p;
  const panels = panelsFor('home.tab', { vault });
  const panel = panels.find(({ id }) => id === p.chosen) ?? panels[0];
  if (!panel) return null;
  return (
    <Tabs
      label={t('tabs')}
      tabs={panels.map(({ id, title, badge }) => ({
        id,
        label: title(),
        count: badge?.({ vault }) ?? 0,
      }))}
      selected={panel.id}
      onSelect={(id) => navigate(`/?tab=${encodeURIComponent(id)}`, { replace: true })}
    >
      <Lazy key={panel.id} load={panel.load} props={{ vault }} />
    </Tabs>
  );
}

export default function HomeScreen(p: { query: URLSearchParams }): VNode | null {
  const vault = useApp().vault.value;
  if (!vault) return null;
  const cards = panelsFor('home.card', { vault });
  const isPartial = vault.role === 'partial';
  const folder = isPartial ? undefined : vault.model.item(vault.id)?.webViewLink;
  return (
    <div class={styles.home}>
      <header class={styles.header}>
        <h1>{householdName(vault)}</h1>
        {folder && (
          <a href={folder} target="_blank" rel="noopener" class={buttonClass('quiet')}>
            <Icon name="external" />
            {t('openInDrive')}
          </a>
        )}
      </header>
      <GettingStarted vault={vault} />
      {cards.length > 0 && (
        <div class={styles.cards}>
          {cards.map((card) => (
            <HomeCard key={card.id} card={card} vault={vault} />
          ))}
        </div>
      )}
      {isPartial ? (
        <Shared vault={vault} />
      ) : (
        <>
          <Categories vault={vault} />
          <HouseholdTabs vault={vault} chosen={p.query.get('tab')} />
        </>
      )}
    </div>
  );
}
