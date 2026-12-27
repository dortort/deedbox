import type { Locator, Page } from '@playwright/test';
import type { AppPage } from './app.ts';

/** The section of Settings where people turn on an AI service or a model on their device. */
export class AiSettings {
  readonly section;
  readonly #page: Page;
  readonly #app: AppPage;

  constructor(page: Page, app: AppPage) {
    this.#page = page;
    this.#app = app;
    this.section = page.getByRole('region', { name: 'Reading documents with AI' });
  }

  button(name: string) {
    return this.section.getByRole('button', { name });
  }

  /** Turning a provider on or off loads the page again, which ends the session with Google. */
  async andReload(act: () => Promise<void>): Promise<void> {
    const loaded = this.#page.waitForEvent('load');
    await act();
    await loaded;
    await this.#app.signIn();
  }

  /** Needs no key for a model on the device. `filled` sees the dialog before it is sent. */
  async turnOn(
    service: string,
    key?: string,
    filled?: (dialog: Locator) => Promise<void>,
  ): Promise<void> {
    await this.button(`Set up ${service}`).click();
    const dialog = this.#page.getByRole('dialog', { name: `Turn on ${service}` });
    if (key !== undefined) await dialog.getByLabel('API key').fill(key);
    await filled?.(dialog);
    await this.andReload(() => dialog.getByRole('button', { name: 'Turn on' }).click());
  }
}
