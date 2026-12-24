import type { ComponentType } from 'preact';
import type { App } from './app.ts';
import type { IconName } from './ui/Icon.tsx';
import type { ActivityEvent } from './vault/formats.ts';
import type { Page, VaultFile } from './vault/model.ts';
import type { OpenVault } from './vault/open.ts';
import type { FileDest } from './vault/ops/files.ts';

export interface Feature {
  /** Equals the folder name. */
  id: string;
  routes?: RouteDef[];
  nav?: NavEntry[];
  commands?: CommandDef[];
  jobs?: JobDef[];
  panels?: PanelDef[];
  actions?: ActionDef[];
  activity?: Record<string, (e: ActivityEvent, v: OpenVault) => string>;
  /** Runs in every tab after boot. The returned function runs at sign-out. */
  start?: (app: App) => () => void;
}

export function defineFeature(f: Feature): Feature {
  return f;
}

export interface RouteDef {
  path: string;
  title: () => string;
  load: () => Promise<{
    default: ComponentType<{ params: Record<string, string>; query: URLSearchParams }>;
  }>;
  /** Default 'vault'. */
  needs?: 'vault' | 'full' | 'none';
}

export interface NavEntry {
  id: string;
  title: () => string;
  icon: IconName;
  href: string;
  order: number;
  when?: (v: OpenVault) => boolean;
  badge?: (v: OpenVault) => number;
}

export interface CommandDef {
  id: string;
  title: (query: string) => string;
  keywords?: string;
  when?: (query: string) => boolean;
  run: (query: string) => void | Promise<void>;
}

export interface JobDef {
  id: string;
  /** 'change' is 3 s after the last model change. */
  on: ('open' | 'change')[];
  /** Jobs that must finish first. An unknown ID is ignored. */
  after?: string[];
  /** Default 'full'. */
  needs?: 'full' | 'any';
  run: (v: OpenVault, signal: AbortSignal) => Promise<void>;
}

export interface SlotProps {
  'home.tab': { vault: OpenVault };
  'home.card': { vault: OpenVault };
  'page.section': { vault: OpenVault; page: Page };
  'settings.section': { vault: OpenVault | null };
  'add.source': { vault: OpenVault; dest: FileDest; onDone: () => void };
  banner: { vault: OpenVault | null };
}

export type PanelDef = {
  [S in keyof SlotProps]: {
    slot: S;
    id: string;
    order: number;
    title: () => string;
    when?: (p: SlotProps[S]) => boolean;
    /** Shown on a tab, unless it is 0. */
    badge?: (p: SlotProps[S]) => number;
    load: () => Promise<{ default: ComponentType<SlotProps[S]> }>;
  };
}[keyof SlotProps];

export interface ActionTargets {
  page: { vault: OpenVault; page: Page };
  file: { vault: OpenVault; file: VaultFile; page: Page | null };
  account: { vault: OpenVault | null };
}

export type ActionDef = {
  [T in keyof ActionTargets]: {
    target: T;
    id: string;
    order: number;
    title: () => string;
    icon: IconName;
    danger?: true;
    when?: (p: ActionTargets[T]) => boolean;
    run: (p: ActionTargets[T]) => void | Promise<void>;
  };
}[keyof ActionTargets];
