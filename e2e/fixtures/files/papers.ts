import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { samplePdf } from '@deedbox/app/src/preview/testing.ts';

export const passport = samplePdf([
  { title: 'Passport of Sam Rivers', lines: ['Copy of the photo page', 'Expires 14 June 2031'] },
]);

const schedule = samplePdf([
  {
    title: 'Home insurance schedule',
    lines: [
      'Policyholder: Sam Rivers',
      'Property: 14 Mill Lane, Ashford',
      'Policy number: HX-20481',
      'Period of cover: 1 April 2027 to 31 March 2028',
      '',
      'Buildings: 420,000 GBP',
      'Contents: 65,000 GBP',
      'Yearly premium: 318.40 GBP',
    ],
  },
  {
    title: 'What is covered',
    lines: [
      'Fire, storm, flood and escape of water',
      'Theft from the home and the shed',
      'Accidental damage to glass and sanitary ware',
      '',
      'Excess for each claim: 250 GBP',
      'Excess for escape of water: 500 GBP',
    ],
  },
]);

const service = samplePdf([
  { title: 'Boiler service record', lines: ['14 Mill Lane, Ashford', 'Serviced 9 February 2027'] },
]);

const quote = samplePdf([
  { title: 'Quote for the roof', lines: ['Replace 40 slates and the lead flashing', '1,150 GBP'] },
]);

/** A folder as it lies on a desk, with one paper the household has already. */
export function writePapers(directory: string): string {
  const folder = join(directory, 'House papers');
  const repairs = join(folder, 'Repairs');
  mkdirSync(repairs, { recursive: true });
  writeFileSync(join(folder, 'Home insurance schedule.pdf'), schedule);
  writeFileSync(join(folder, 'Passport copy.pdf'), passport);
  writeFileSync(join(repairs, 'Boiler service.pdf'), service);
  writeFileSync(join(repairs, 'Roof quote.pdf'), quote);
  return folder;
}

/** Drags files or folders from the disk over the middle of the page. `drop` lets go of them. */
export async function drag(page: Page, paths: string[]): Promise<{ drop: () => Promise<void> }> {
  const devtools = await page.context().newCDPSession(page);
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const data = { items: [], files: paths, dragOperationsMask: 1 };
  const send = (type: 'dragEnter' | 'dragOver' | 'drop') =>
    devtools.send('Input.dispatchDragEvent', { type, x: width / 2, y: height / 2, data });
  await send('dragEnter');
  await send('dragOver');
  // A real drag repeats this for as long as it is over the page.
  const repeat = setInterval(() => void send('dragOver').catch(() => {}), 200);
  return {
    async drop() {
      clearInterval(repeat);
      await send('drop');
      await devtools.detach();
    },
  };
}
