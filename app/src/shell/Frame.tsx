import type { ComponentChildren, VNode } from 'preact';
import { useRef } from 'preact/hooks';
import { useApp } from '../app.ts';
import type { NavEntry, RouteDef } from '../feature.ts';
import { actionsFor, features } from '../features.ts';
import { Avatar } from '../ui/Avatar.tsx';
import { Badge } from '../ui/Badge.tsx';
import { Icon } from '../ui/Icon.tsx';
import { Menu } from '../ui/Menu.tsx';
import type { MenuItem } from '../ui/Menu.tsx';
import type { OpenVault } from '../vault/open.ts';
import { Banners } from './Banners.tsx';
import { confirm } from './dialogs.tsx';
import { householdName, useHouseholds } from './households.ts';
import type { Households } from './households.ts';
import { Mark } from './Plain.tsx';
import { Link, matchRoute, navigate, route } from './router.ts';
import { t } from './strings.ts';
import styles from './Frame.module.css';

/** The bottom bar has room for these. Everything else is under More. */
const BAR = ['home', 'search', 'add', 'ask'];

/** What this person can go to: a partial member has no entry for a screen they cannot open. */
export function navFor(
  vault: OpenVault,
  entries: readonly NavEntry[],
  routes: readonly RouteDef[],
): NavEntry[] {
  return entries
    .filter((entry) => {
      const path = entry.href.split('?')[0] ?? entry.href;
      const fullOnly = matchRoute(routes, path)?.def.needs === 'full';
      return !(fullOnly && vault.role === 'partial') && (entry.when?.(vault) ?? true);
    })
    .toSorted((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));
}

function isCurrent(href: string, path: string): boolean {
  return path === href || (href !== '/' && path.startsWith(`${href}/`));
}

/** Asks first when changes would be lost. */
export async function signOut(households: Households): Promise<void> {
  const n = await households.unsaved();
  if (n > 0) {
    const sure = await confirm({
      title: t('signOutTitle'),
      body: <p>{t('signOutLoses', { n })}</p>,
      confirm: t('signOutAnyway'),
      danger: true,
    });
    if (!sure) return;
  }
  await households.signOut();
  navigate('/', { replace: true });
}

function NavLink(p: { vault: OpenVault; entry: NavEntry; class: string | undefined }): VNode {
  const { entry } = p;
  const count = entry.badge?.(p.vault) ?? 0;
  return (
    <Link
      href={entry.href}
      class={p.class}
      aria-current={isCurrent(entry.href, route.value.path) ? 'page' : undefined}
    >
      <Icon name={entry.icon} />
      <span>{entry.title()}</span>
      {count > 0 && <Badge tone="accent">{count}</Badge>}
    </Link>
  );
}

export function Frame(p: { vault: OpenVault; children: ComponentChildren }): VNode {
  const { vault } = p;
  const households = useHouseholds();
  const state = useApp().auth.state.value;
  const mainRef = useRef<HTMLElement>(null);
  const entries = navFor(
    vault,
    features.flatMap((feature) => feature.nav ?? []),
    features.flatMap((feature) => feature.routes ?? []),
  );
  const barEntries = BAR.flatMap((id) => entries.find((entry) => entry.id === id) ?? []);

  const accountItems: MenuItem[] = [
    ...actionsFor('account', { vault }).map((action) => ({
      id: action.id,
      label: action.title(),
      icon: action.icon,
      danger: action.danger ?? false,
      onSelect: () => action.run({ vault }),
    })),
    {
      id: 'sign-out',
      label: t('signOut'),
      icon: 'sign-out',
      onSelect: () => signOut(households),
    },
  ];
  const moreItems: MenuItem[] = entries
    .filter((entry) => !barEntries.includes(entry))
    .map((entry) => ({
      id: `go-${entry.id}`,
      label: entry.title(),
      icon: entry.icon,
      count: entry.badge?.(vault) ?? 0,
      onSelect: () => navigate(entry.href),
    }));
  const account = state.status === 'signed-out' ? null : state.account;

  return (
    <div class={styles.frame}>
      <a
        href="#main"
        class={styles.skip}
        onClick={(event) => {
          // The part after # is the address of a screen, so the jump is made by hand.
          event.preventDefault();
          mainRef.current?.focus();
        }}
      >
        {t('skip')}
      </a>
      <header class={styles.rail}>
        <div class={styles.household}>
          <Mark />
          <span>{householdName(vault)}</span>
        </div>
        {entries.length > 0 && (
          <nav aria-label={t('mainNavigation')} class={styles.nav}>
            {entries.map((entry) => (
              <NavLink key={entry.id} vault={vault} entry={entry} class={styles.link} />
            ))}
          </nav>
        )}
        {account && (
          <Menu
            label={t('account', { name: account.name })}
            class={styles.account ?? ''}
            items={accountItems}
          >
            <Avatar name={account.name} />
            <span class={styles.who}>
              <span>{account.name}</span>
              <span class={styles.email}>{account.email}</span>
            </span>
          </Menu>
        )}
      </header>
      <main ref={mainRef} id="main" tabIndex={-1} class={styles.main}>
        <Banners />
        {p.children}
      </main>
      <nav aria-label={t('mainNavigation')} class={styles.bar}>
        {barEntries.map((entry) => (
          <NavLink key={entry.id} vault={vault} entry={entry} class={styles.barItem} />
        ))}
        <Menu
          label={t('more')}
          class={styles.barItem ?? ''}
          items={[...moreItems, ...accountItems]}
        >
          <Icon name="more" />
          <span>{t('more')}</span>
        </Menu>
      </nav>
    </div>
  );
}
