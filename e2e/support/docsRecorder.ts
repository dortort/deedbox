import { execFile } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { promisify } from 'node:util';
import type { Browser, Locator, Page, TestInfo } from '@playwright/test';

/** The guide that shows each flow, by the path of its spec. */
const GUIDES: Record<string, string> = {
  'ask/ask': 'ask',
  'export/export': 'export',
  'files/upload': 'files',
  'foundation/first-run': 'getting-started',
  'home/search': 'search',
  'inbox/file-a-document': 'inbox',
  'readiness/readiness': 'readiness',
  'records/record-life': 'records',
  'reminders/calendar': 'calendar-reminders',
  'scan/scan': 'scanning',
  'security/app-lock': 'app-lock',
  'sharing/links': 'share-links',
  'sharing/members': 'sharing-with-family',
  'summary/summary': 'family-summary',
};

const FFMPEG = process.env['FFMPEG'] ?? 'ffmpeg';
const FPS = 15;
const PICTURE_QUALITY = 0.85;
const HOLD_MS = 1500;
const CHAPTER_MS = 4000;
const ACTIONS = {
  style: { highlight: 'outline: 2px solid #1f6feb; outline-offset: 2px', title: 'display: none' },
};
const run = promisify(execFile);

const fileName = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const seconds = () => performance.now() / 1000;

const pad = (value: number, size = 2) => String(value).padStart(size, '0');

function timestamp(at: number): string {
  const ms = Math.max(0, Math.round(at * 1000));
  const [h, m, s] = [
    Math.floor(ms / 3_600_000),
    Math.floor(ms / 60_000) % 60,
    Math.floor(ms / 1000) % 60,
  ];
  return `${pad(h)}:${pad(m)}:${pad(s)}.${pad(ms % 1000, 3)}`;
}

async function webp(browser: Browser, png: Buffer): Promise<Buffer> {
  const page = await browser.newPage();
  try {
    const encoded = await page.evaluate(
      async ({ data, quality }) => {
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
        const blob = await canvas.convertToBlob({ type: 'image/webp', quality });
        const url = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.addEventListener('load', () => resolve(reader.result as string));
          reader.readAsDataURL(blob);
        });
        return url.slice(url.indexOf(',') + 1);
      },
      { data: png.toString('base64'), quality: PICTURE_QUALITY },
    );
    return Buffer.from(encoded, 'base64');
  } finally {
    await page.close();
  }
}

/** The light run films and takes the light pictures; the dark run takes the dark ones. */
export class DocsRecorder {
  readonly #info: TestInfo;
  readonly #dir: string;
  readonly #flow: string;
  readonly #theme: 'light' | 'dark';
  readonly #chapters: { title: string; at: number; page: Page }[] = [];
  readonly #videos: { page: Page; file: string; at: number }[] = [];
  #posterAt: number | undefined;

  constructor(info: TestInfo) {
    const spec = relative(info.project.testDir, info.file).replace(/\.spec\.ts$/, '');
    const guide = GUIDES[spec];
    if (!guide) throw new Error(`no guide shows ${spec}`);
    this.#info = info;
    this.#dir = join(info.config.rootDir, '../../site/content/media', guide);
    this.#flow = fileName(info.title.replace(/ @\w+/g, ''));
    this.#theme = info.project.use.colorScheme === 'dark' ? 'dark' : 'light';
    mkdirSync(this.#dir, { recursive: true });
    const own = this.#theme === 'dark' ? /-dark\.webp$/ : /-light\.webp$|^[^.]+\.(mp4|vtt)$/;
    for (const file of readdirSync(this.#dir)) {
      const poster = this.#theme === 'light' && file === `${this.#flow}.webp`;
      if (own.test(file) || poster) rmSync(join(this.#dir, file));
    }
  }

  async film(page: Page, person: string): Promise<void> {
    if (this.#theme === 'dark') return;
    const file = this.#info.outputPath(`${fileName(person)}-${this.#videos.length + 1}.webm`);
    const size = page.viewportSize();
    const at = seconds();
    await page.screencast.start({ path: file, ...(size && { size }) });
    await page.screencast.showActions(ACTIONS);
    this.#videos.push({ page, file, at });
  }

  async chapter(title: string, page: Page, body: () => Promise<void>): Promise<void> {
    const at = seconds();
    this.#chapters.push({ title, at, page });
    await body();
    if (this.#theme === 'light') {
      await page.waitForTimeout(Math.max(HOLD_MS, CHAPTER_MS - (seconds() - at) * 1000));
    }
  }

  async picture(name: string, page: Page, o: { docs?: string; of?: Locator } = {}): Promise<void> {
    if (!o.docs) return;
    const filmed = this.#videos.some((video) => video.page === page);
    if (filmed) await page.screencast.hideActions();
    try {
      await o.of?.scrollIntoViewIfNeeded();
      // A dialog that is still opening would be measured smaller than it ends up.
      await o.of?.evaluate((element) =>
        Promise.all(
          element
            .getAnimations({ subtree: true })
            .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
            .map((animation) => animation.finished),
        ),
      );
      const box = await o.of?.boundingBox();
      const size = page.viewportSize();
      const [x, y] = [Math.max(0, box?.x ?? 0), Math.max(0, box?.y ?? 0)];
      const clip = box &&
        size && {
          x,
          y,
          width: Math.min(size.width, box.x + box.width) - x,
          height: Math.min(size.height, box.y + box.height) - y,
        };
      const png = await page.screenshot({ animations: 'disabled', ...(clip && { clip }) });
      if (filmed && this.#chapters.length > 0) this.#posterAt ??= seconds();
      const file = join(this.#dir, `${o.docs}-${this.#theme}.webp`);
      writeFileSync(file, await webp(this.#browser(page), png));
    } finally {
      if (filmed) await page.screencast.showActions(ACTIONS);
    }
  }

  async finish(): Promise<void> {
    if (this.#theme === 'dark') return;
    const end = seconds();
    await Promise.all(this.#videos.map(({ page }) => page.screencast.stop()));
    const [first] = this.#chapters;
    if (!first) throw new Error(`${this.#flow} has no chapters`);
    // Encoding takes longer than the flow allows for itself.
    this.#info.setTimeout(this.#info.timeout + 180_000);
    const segments = this.#chapters
      .map((chapter, i) => ({ ...chapter, until: this.#chapters[i + 1]?.at ?? end }))
      .reduce<{ page: Page; from: number; until: number }[]>((all, { page, at, until }) => {
        const last = all.at(-1);
        if (last?.page === page) last.until = until;
        else all.push({ page, from: at, until });
        return all;
      }, []);
    const inputs = segments.flatMap(({ page, from, until }) => {
      const video = this.#videos.find((one) => one.page === page);
      if (!video) throw new Error('a chapter happens on a page that is not filmed');
      const at = (time: number) => (time - video.at).toFixed(3);
      return ['-ss', at(from), '-to', at(until), '-i', video.file];
    });
    const joined = segments.map((_, i) => `[${i}:v]`).join('');
    const mp4 = join(this.#dir, `${this.#flow}.mp4`);
    await run(FFMPEG, [
      '-loglevel',
      'error',
      '-y',
      ...inputs,
      '-filter_complex',
      `${joined}concat=n=${segments.length}:v=1:a=0,fps=${FPS},scale=1280:-2:flags=lanczos,format=yuv420p[v]`,
      '-map',
      '[v]',
      '-an',
      '-c:v',
      'libx264',
      '-preset',
      'slow',
      '-crf',
      '28',
      '-tune',
      'stillimage',
      '-movflags',
      '+faststart',
      '-map_metadata',
      '-1',
      mp4,
    ]);
    const cues = this.#chapters.map(({ title, at }, i) => {
      const until = this.#chapters[i + 1]?.at ?? end;
      return `${i + 1}\n${timestamp(at - first.at)} --> ${timestamp(until - first.at)}\n${title}\n`;
    });
    writeFileSync(join(this.#dir, `${this.#flow}.vtt`), `WEBVTT\n\n${cues.join('\n')}`);
    const posterAt = (this.#posterAt ?? this.#chapters[1]?.at ?? end) - first.at;
    const { stdout } = await run(
      FFMPEG,
      [
        '-loglevel',
        'error',
        '-ss',
        posterAt.toFixed(3),
        '-i',
        mp4,
        '-frames:v',
        '1',
        '-f',
        'image2pipe',
        '-c:v',
        'png',
        '-',
      ],
      { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 },
    );
    const poster = await webp(this.#browser(this.#videos[0]?.page), stdout);
    writeFileSync(join(this.#dir, `${this.#flow}.webp`), poster);
  }

  #browser(page: Page | undefined): Browser {
    const browser = page?.context().browser();
    if (!browser) throw new Error('no browser to encode pictures with');
    return browser;
  }
}
