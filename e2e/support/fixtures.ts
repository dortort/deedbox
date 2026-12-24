import { test as base } from '@playwright/test';
import type { BrowserContext, Page } from '@playwright/test';
import type { SeedRole, VaultSpec } from '@deedbox/app/test/seed.ts';
import type { VaultRef } from '@deedbox/app/src/vault/open.ts';
import type { FakeGoogle, FakeUser } from '@deedbox/fake-google';

export interface AppPage {
  open(): Promise<void>;
  signIn(): Promise<void>;
  goto(path: string): Promise<void>;
  axe(): Promise<void>;
}

export interface Person {
  user: FakeUser;
  context: BrowserContext;
  page: Page;
  app: AppPage;
}

export interface Fixtures {
  google: FakeGoogle;
  person(email: string): Promise<Person>;
  seed(person: Person, spec: VaultSpec, o?: { as?: SeedRole }): Promise<VaultRef>;
  advance(ms: number): Promise<void>;
  app: AppPage;
  chapter(title: string, body: () => Promise<void>): Promise<void>;
}

const notImplemented = () => {
  throw new Error('not implemented');
};

export const test = base.extend<Fixtures>({
  google: notImplemented,
  person: notImplemented,
  seed: notImplemented,
  advance: notImplemented,
  app: notImplemented,
  chapter: notImplemented,
});

export { expect } from '@playwright/test';
