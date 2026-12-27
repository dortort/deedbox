import { execFile } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { chromium } from '@playwright/test';
import type { Browser, Locator, Page, TestInfo } from '@playwright/test';

/** The guide that shows each flow, by the path of its spec. */
const GUIDES: Record<string, string> = {
  'accounts/bills': 'accounts',
  'activity/activity': 'activity',
  'ask/ask': 'ask',
  'export/export': 'export',
  'extension/capture': 'browser-extension',
  'files/upload': 'files',
  'foundation/first-run': 'getting-started',
  'gmail/import': 'gmail-import',
  'home/search': 'search',
  'households/switch': 'households-and-shared-drives',
  'inbox/file-a-document': 'inbox',
  'intake/drive-import': 'scanners',
  'intake/share-target': 'adding-from-your-phone',
  'legacy/legacy': 'legacy-access',
  'letters/letter': 'letters',
  'offline/offline': 'install-and-offline',
  'people/family': 'family-and-contacts',
  'readiness/readiness': 'readiness',
  'records/record-life': 'records',
  'reminders/calendar': 'calendar-reminders',
  'reminders/reminders': 'reminders',
  'scan/scan': 'scanning',
  'security/app-lock': 'app-lock',
  'security/locked-fields': 'locked-fields',
  'settings/household': 'your-account',
  'sharing/join': 'joining-a-household',
  'sharing/links': 'share-links',
  'sharing/members': 'sharing-with-family',
  'summary/summary': 'family-summary',
};

const FFMPEG = process.env['FFMPEG'] ?? 'ffmpeg';
const VIDEO = { width: 1280, height: 800 };
// The light background of the app, around a screen that is smaller than the video.
const BACKGROUND = '#f7f1e5';
const FPS = 15;
const PICTURE_QUALITY = 0.85;
const HOLD_MS = 1500;
// CSS pixels of empty space below the content that a crop keeps, and the least that it cuts.
const MARGIN = 16;
const EMPTY = 48;
const CHAPTER_MS = 4000;
const ACTIONS = {
  style: { highlight: 'outline: 2px solid #1f6feb; outline-offset: 2px', title: 'display: none' },
};
const run = promisify(execFile);

interface Size {
  width: number;
  height: number;
}

interface Video {
  page: Page;
  file: string;
  at: number;
  /** The part of the frame that shows the window, as fractions. */
  crop?: { x: number; y: number; width: number; height: number };
  stopped?: true;
}

interface Span {
  from: number;
  until: number;
}

/** The part of a span that a cut leaves, split where the cut falls inside it. */
function without(span: Span, cuts: readonly Span[]): Span[] {
  return cuts.reduce<Span[]>(
    (left, cut) =>
      left.flatMap(({ from, until }) =>
        [
          { from, until: Math.min(until, cut.from) },
          { from: Math.max(from, cut.until), until },
        ].filter((part) => part.until - part.from > 0.05),
      ),
    [span],
  );
}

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

async function webp(browser: Browser, png: Buffer, size?: Size): Promise<Buffer> {
  const page = await browser.newPage();
  try {
    const encoded = await page.evaluate(
      async ({ data, quality, target, fill }) => {
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const { width, height } = target ?? bitmap;
        const canvas = new OffscreenCanvas(width, height);
        const context = canvas.getContext('2d');
        if (!context) throw new Error('no canvas to draw on');
        const scale = Math.min(width / bitmap.width, height / bitmap.height);
        const [w, h] = [bitmap.width * scale, bitmap.height * scale];
        context.fillStyle = fill;
        context.fillRect(0, 0, width, height);
        context.imageSmoothingQuality = 'high';
        context.drawImage(bitmap, (width - w) / 2, (height - h) / 2, w, h);
        const blob = await canvas.convertToBlob({ type: 'image/webp', quality });
        const url = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.addEventListener('load', () => resolve(reader.result as string));
          reader.readAsDataURL(blob);
        });
        return url.slice(url.indexOf(',') + 1);
      },
      { data: png.toString('base64'), quality: PICTURE_QUALITY, target: size, fill: BACKGROUND },
    );
    return Buffer.from(encoded, 'base64');
  } finally {
    await page.close();
  }
}

/** Where what an element shows ends, by layout so both themes agree; a box that fills it does not count. */
async function contentEnd(element: Locator | undefined): Promise<number> {
  if (!element) return Infinity;
  const end = await element.evaluate((root) => {
    const area = root.getBoundingClientRect();
    let last = area.top;
    for (const one of root.querySelectorAll('*')) {
      const box = one.getBoundingClientRect();
      const style = getComputedStyle(one);
      if (box.width === 0 || box.height === 0 || style.visibility === 'hidden') continue;
      const shown =
        /^(img|svg|canvas|input|textarea|select|button|video)$/i.test(one.tagName) ||
        [...one.childNodes].some((node) => node.nodeType === 3 && node.textContent?.trim()) ||
        (box.height < area.height * 0.9 &&
          ((style.borderBottomStyle !== 'none' && style.borderBottomWidth !== '0px') ||
            style.backgroundColor !== 'rgba(0, 0, 0, 0)'));
      if (shown) last = Math.max(last, box.bottom);
    }
    return { last, bottom: area.bottom };
  });
  // Only a large empty space is cut, not the padding at the foot of a card or a dialog.
  return end.bottom - end.last > EMPTY ? end.last + MARGIN : Infinity;
}

/** The light run films and takes the light pictures; the dark run takes the dark ones. */
export class DocsRecorder {
  readonly #info: TestInfo;
  readonly #dir: string;
  readonly #flow: string;
  readonly #theme: 'light' | 'dark';
  readonly #chapters: { title: string; at: number; page: Page }[] = [];
  readonly #videos: Video[] = [];
  readonly #cuts: Span[] = [];
  #poster: Buffer | undefined;
  #encoder: Promise<Browser> | undefined;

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
    const size = page.viewportSize() ?? VIDEO;
    const at = seconds();
    await page.screencast.start({ path: file, size });
    await page.screencast.showActions(ACTIONS);
    this.#videos.push({ page, file, at });
  }

  async #end(video: Video): Promise<void> {
    await video.page.screencast.stop();
    video.stopped = true;
  }

  /** A window smaller than its film, as the popup of the extension, leaves grey around it. */
  async #window(video: Video): Promise<void> {
    const { stdout } = await run(
      FFMPEG,
      ['-loglevel', 'error', '-sseof', '-0.5', '-i', video.file, '-frames:v', '1'].concat([
        '-f',
        'image2pipe',
        '-c:v',
        'png',
        '-',
      ]),
      { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 },
    );
    const page = await (await this.#browser(video.page)).newPage();
    try {
      const box = await page.evaluate(async (data) => {
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = canvas.getContext('2d');
        if (!context) throw new Error('no canvas to draw on');
        context.drawImage(bitmap, 0, 0);
        const {
          data: pixels,
          width,
          height,
        } = context.getImageData(0, 0, bitmap.width, bitmap.height);
        const grey = (at: number) =>
          [0, 1, 2].every((c) => Math.abs((pixels[at + c] ?? 0) - 128) < 6);
        let [right, bottom] = [0, 0];
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            if (!grey((y * width + x) * 4))
              [right, bottom] = [Math.max(right, x + 1), Math.max(bottom, y + 1)];
          }
        }
        return { width: right / width, height: bottom / height };
      }, stdout.toString('base64'));
      if (box.width < 0.98 || box.height < 0.98) video.crop = { x: 0, y: 0, ...box };
    } finally {
      await page.close();
    }
  }

  async chapter(title: string, page: Page, body: () => Promise<void>): Promise<void> {
    const at = seconds();
    this.#chapters.push({ title, at, page });
    await body();
    if (this.#theme === 'light') {
      // Node's timer, because a chapter can close its page, as the popup of the extension does.
      await sleep(Math.max(HOLD_MS, CHAPTER_MS - (seconds() - at) * 1000));
    }
  }

  /** Ends the film of a page that is about to close, which would lose it. */
  async stop(page: Page): Promise<void> {
    const video = this.#videos.find((one) => one.page === page);
    if (video && !video.stopped) await this.#end(video);
  }

  /** Leaves what `body` does out of the video, such as ticking every file in Google's picker. */
  async cut<T>(body: () => Promise<T>): Promise<T> {
    const from = seconds();
    try {
      return await body();
    } finally {
      this.#cuts.push({ from, until: seconds() });
    }
  }

  async picture(name: string, page: Page, o: { docs?: string; of?: Locator } = {}): Promise<void> {
    if (!o.docs) return;
    const dismiss = page.getByRole('status').getByRole('button', { name: 'Dismiss', exact: true });
    // Not a click: a dialog can stand in front of the toasts.
    for (let left = 10; left > 0 && (await dismiss.count()) > 0; left--) {
      await dismiss.first().dispatchEvent('click');
    }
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
      // The window itself, which for a popup of the extension is smaller than the viewport of the test.
      const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
      const popup = size.width < (page.viewportSize()?.width ?? size.width);
      // Whole pixels inside the box, so no row of the page around it shows.
      const [x, y] = [Math.ceil(Math.max(0, box?.x ?? 0)), Math.ceil(Math.max(0, box?.y ?? 0))];
      const bottom = Math.min(size.height, box ? box.y + box.height : 0, await contentEnd(o.of));
      const clip = box && {
        x,
        y,
        width: Math.floor(Math.min(size.width, box.x + box.width)) - x,
        height: Math.floor(bottom) - y,
      };
      const png = await page.screenshot({ animations: 'disabled', ...(clip && { clip }) });
      if (filmed && this.#chapters.length > 0 && !this.#poster) {
        this.#poster = clip && !popup ? await page.screenshot({ animations: 'disabled' }) : png;
      }
      const file = join(this.#dir, `${o.docs}-${this.#theme}.webp`);
      writeFileSync(file, await webp(await this.#browser(page), png));
    } finally {
      if (filmed) await page.screencast.showActions(ACTIONS);
    }
  }

  async finish(): Promise<void> {
    if (this.#theme === 'dark') {
      await this.#close();
      return;
    }
    const end = seconds();
    const open = this.#videos.filter(({ page, stopped }) => !stopped && !page.isClosed());
    await Promise.all(open.map((video) => this.#end(video)));
    const [first] = this.#chapters;
    if (!first) {
      await this.#close();
      return;
    }
    // Encoding takes longer than the flow allows for itself.
    this.#info.setTimeout(this.#info.timeout + 180_000);
    const segments = this.#chapters
      .map((chapter, i) => ({ ...chapter, until: this.#chapters[i + 1]?.at ?? end }))
      .reduce<{ page: Page; from: number; until: number }[]>((all, { page, at, until }) => {
        const last = all.at(-1);
        if (last?.page === page) last.until = until;
        else all.push({ page, from: at, until });
        return all;
      }, [])
      .flatMap(({ page, ...span }) => without(span, this.#cuts).map((part) => ({ page, ...part })));
    for (const video of this.#videos) await this.#window(video);
    const placed = segments.map(({ page, from, until }) => {
      const video = this.#videos.find((one) => one.page === page);
      if (!video) throw new Error('a chapter happens on a page that is not filmed');
      return { ...video, start: from - video.at, length: until - from };
    });
    const inputs = placed.flatMap(({ file, start }) => [
      '-ss',
      Math.max(0, start).toFixed(3),
      '-i',
      file,
    ]);
    const { width, height } = VIDEO;
    // A small screen, such as a popup, grows a little but not to the size of the video.
    const fit = `scale=w=min(${width}\\,iw*2):h=min(${height}\\,ih*2):force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=0x${BACKGROUND.slice(1)},setsar=1`;
    // A screen filmed later than its chapter began, or closed before it ended, holds its frame.
    const fitted = placed
      .map(
        ({ start, length, crop }, i) =>
          `[${i}:v]tpad=start_mode=clone:start_duration=${Math.max(0, -start).toFixed(3)}:stop_mode=clone:stop=-1,trim=duration=${length.toFixed(3)},setpts=PTS-STARTPTS,${crop ? `crop=iw*${crop.width}:ih*${crop.height}:iw*${crop.x}:ih*${crop.y},` : ''}${fit}[s${i}]`,
      )
      .join(';');
    const joined = segments.map((_, i) => `[s${i}]`).join('');
    const mp4 = join(this.#dir, `${this.#flow}.mp4`);
    await run(FFMPEG, [
      '-loglevel',
      'error',
      '-y',
      ...inputs,
      '-filter_complex',
      `${fitted};${joined}concat=n=${segments.length}:v=1:a=0,fps=${FPS},format=yuv420p[v]`,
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
    const shown = (time: number) =>
      without({ from: first.at, until: time }, this.#cuts).reduce(
        (sum, { from, until }) => sum + until - from,
        0,
      );
    const cues = this.#chapters.map(({ title, at }, i) => {
      const until = this.#chapters[i + 1]?.at ?? end;
      return `${i + 1}\n${timestamp(shown(at))} --> ${timestamp(shown(until))}\n${title}\n`;
    });
    writeFileSync(join(this.#dir, `${this.#flow}.vtt`), `WEBVTT\n\n${cues.join('\n')}`);
    if (!this.#poster) throw new Error(`${this.#flow} takes no named picture for its poster`);
    const poster = await webp(await this.#browser(this.#videos[0]?.page), this.#poster, VIDEO);
    writeFileSync(join(this.#dir, `${this.#flow}.webp`), poster);
    await this.#close();
  }

  /** A persistent context, as for the extension, has no browser of its own to draw in. */
  async #browser(page: Page | undefined): Promise<Browser> {
    const own = page?.context().browser();
    if (own) return own;
    this.#encoder ??= chromium.launch();
    return this.#encoder;
  }

  async #close(): Promise<void> {
    await (await this.#encoder)?.close();
    this.#encoder = undefined;
  }
}
