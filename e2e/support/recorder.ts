import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Page, TestInfo } from '@playwright/test';

interface Chapter {
  title: string;
  /** Seconds into the videos. */
  at: number;
  images: { name: string; file: string }[];
}

const CARD_MS = 2000;

const fileName = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/**
 * What one flow leaves for the report: a video per person, pictures, and an index of both. A spec
 * holds one flow, because its path names the directory.
 */
export class Recorder {
  readonly #dir: string;
  readonly #title: string;
  readonly #chapters: Chapter[] = [];
  readonly #videos: { person: string; file: string; page: Page }[] = [];
  #startedAt = 0;
  #images = 0;

  constructor(info: TestInfo) {
    const spec = relative(info.project.testDir, info.file).replace(/\.spec\.ts$/, '');
    this.#dir = join(info.config.rootDir, '../../report', spec);
    this.#title = info.title.replace(/ @\w+/g, '');
    rmSync(this.#dir, { recursive: true, force: true });
    mkdirSync(this.#dir, { recursive: true });
  }

  async film(page: Page, person: string): Promise<void> {
    const same = this.#videos.filter((video) => video.person === person).length;
    const file = `${fileName(person)}${same > 0 ? `-${same + 1}` : ''}.webm`;
    const size = page.viewportSize();
    await page.screencast.start({ path: join(this.#dir, file), ...(size && { size }) });
    await page.screencast.showActions({
      style: {
        highlight: 'outline: 2px solid #1f6feb; outline-offset: 2px',
        title: 'display: none',
      },
    });
    this.#startedAt ||= performance.now();
    this.#videos.push({ person, file, page });
  }

  async chapter(title: string, page: Page, body: () => Promise<void>): Promise<void> {
    const at = Math.round((performance.now() - this.#startedAt) / 100) / 10;
    this.#chapters.push({ title, at, images: [] });
    await page.screencast.showChapter(title, { duration: CARD_MS });
    await body();
    await this.picture(title, page);
  }

  async picture(name: string, page: Page): Promise<void> {
    this.#images += 1;
    const file = `${String(this.#images).padStart(2, '0')}-${fileName(name)}.png`;
    await page.screenshot({ path: join(this.#dir, file), animations: 'disabled' });
    this.#chapters.at(-1)?.images.push({ name, file });
  }

  async finish(): Promise<void> {
    await Promise.all(this.#videos.map(({ page }) => page.screencast.stop()));
    const videos = this.#videos.map(({ person, file }) => ({ person, file }));
    const index = { title: this.#title, videos, chapters: this.#chapters };
    writeFileSync(join(this.#dir, 'flow.json'), `${JSON.stringify(index, null, 2)}\n`);
  }
}
