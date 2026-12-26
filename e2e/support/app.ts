import { AxeBuilder } from '@axe-core/playwright';
import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { FakeUser } from '@deedbox/fake-google';

export interface GoogleAnswer {
  as?: string;
  untick?: string;
  cancel?: true;
}

export class AppPage {
  readonly heading: Locator;
  readonly #page: Page;
  readonly #user: FakeUser;
  readonly #origin: string;
  readonly #isFilmed: boolean;

  constructor(page: Page, user: FakeUser, origin: string, isFilmed = false) {
    this.#page = page;
    this.#user = user;
    this.#origin = origin;
    this.#isFilmed = isFilmed;
    this.heading = page.locator('main h1');
  }

  async open(path = '/'): Promise<void> {
    await this.#page.goto(`${this.#origin}/app/#${path}`);
    await expect(this.heading).toBeVisible();
  }

  async goto(path: string): Promise<void> {
    await this.#page.evaluate((hash) => {
      location.hash = hash;
    }, path);
    await expect(this.heading).toBeFocused();
  }

  async signIn(answer: GoogleAnswer = {}): Promise<void> {
    const button = this.#page
      .getByRole('main')
      .getByRole('button', { name: /^(Continue with Google|Reconnect)$/ });
    await this.google(button, answer);
  }

  async google(button: Locator, answer: GoogleAnswer = {}): Promise<void> {
    const opening = this.#page.waitForEvent('popup');
    await button.click();
    await this.answer(await opening, answer);
  }

  async answer(popup: Page, { as, untick, cancel }: GoogleAnswer = {}): Promise<void> {
    const closed = new Promise<void>((resolve) => {
      if (popup.isClosed()) resolve();
      else popup.once('close', () => resolve());
    });
    const account = popup.getByRole('button', { name: as ?? this.#user.email });
    const decision = popup.getByRole('button', { name: cancel ? 'Cancel' : 'Continue' });
    const isOpen = () => !popup.isClosed();
    // Google leaves out the pages that have nothing to ask.
    while (isOpen()) {
      const asked = account
        .or(decision)
        .waitFor()
        .catch(() => closed);
      await Promise.race([closed, asked]);
      if (!isOpen()) return;
      const next = popup.waitForEvent('framenavigated').catch(() => {});
      if (await account.isVisible()) {
        await account.click();
      } else {
        if (untick) await popup.getByRole('checkbox', { name: untick }).uncheck();
        await decision.click();
      }
      await Promise.race([closed, next]);
    }
  }

  /** Small screens keep the account menu under More. */
  async openMenu(): Promise<Locator> {
    const button = this.#page.getByRole('button', { name: this.#user.email }).or(this.#more());
    await button.filter({ visible: true }).click();
    const menu = this.#page.getByRole('menu').filter({ visible: true });
    await expect(menu).toBeVisible();
    return menu;
  }

  #more(): Locator {
    return this.#page.getByRole('button', { name: 'More', exact: true });
  }

  /** Until Drive has everything, the app asks before it signs out. */
  async signOut(): Promise<void> {
    const asks = this.#page.getByRole('dialog', { name: 'Sign out with unsaved changes?' });
    const signedOut = this.#page.getByRole('button', { name: 'Continue with Google' });
    await expect(async () => {
      const menu = await this.openMenu();
      await menu.getByRole('menuitem', { name: 'Sign out' }).click();
      await expect(asks.or(signedOut)).toBeVisible();
      if (await asks.isVisible()) await asks.getByRole('button', { name: 'Cancel' }).click();
      await expect(signedOut).toBeVisible({ timeout: 100 });
    }).toPass();
  }

  async axe(): Promise<void> {
    // It would make the picture flicker between the themes, and the usual run checks it.
    if (this.#isFilmed) return;
    for (const colorScheme of ['dark', 'light'] as const) {
      // Colours halfway through a transition would fail the contrast check.
      await this.#page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      // The other mode loads axe again for frames of other origins, which no checked screen has.
      const { violations } = await new AxeBuilder({ page: this.#page }).setLegacyMode().analyze();
      const found = violations.map(
        ({ id, nodes }) => `${colorScheme}: ${id}: ${nodes.map((n) => n.html).join('\n')}`,
      );
      expect(found).toEqual([]);
    }
  }
}
