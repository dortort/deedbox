import { safeFileName } from '../app/src/core/fileName.ts';
import { fetchAttachment, findInPage, isSignInPage, parseAttachments } from './gmail.ts';
import type { Attachment, Fetched } from './gmail.ts';
import { t } from './messages.ts';
import { DOWNLOADS } from './origins.ts';
import { decodeChunk } from './protocol.ts';
import type { Queue } from './queue.ts';

export interface Outcome {
  added: number;
  /** Names of attachments that could not be fetched. */
  missed: string[];
  /** 'blocked' when the person can help by allowing the second address of Gmail. */
  problem?: 'none-found' | 'blocked';
}

const TITLE_LENGTH = 80;
/** What is left of an emoji that was cut in two. */
const HALF = /\p{Cs}/u;

const two = (n: number) => String(n).padStart(2, '0');

/** Says what and when, because pages of one site often share a title. */
export function screenshotName(title: string, at: Date): string {
  const day = [at.getFullYear(), two(at.getMonth() + 1), two(at.getDate())].join('-');
  const page = safeFileName(title.slice(0, TITLE_LENGTH).replace(HALF, ''), t('screenshot'));
  return `${page} ${day} ${two(at.getHours())}.${two(at.getMinutes())}.png`;
}

function toBlob(data: string, type: string): Blob {
  return new Blob([decodeChunk(data)], { type });
}

export async function takeScreenshot(
  queue: Queue,
  tab: { windowId: number; title: string },
): Promise<Outcome> {
  const url = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
  const blob = toBlob(url.slice(url.indexOf(',') + 1), 'image/png');
  await queue.add({ name: screenshotName(tab.title, new Date()), blob });
  return { added: 1, missed: [] };
}

/** Fetches with the person's own sign-in to Gmail, as a click on the attachment would. */
export async function takeAttachments(queue: Queue, tabId: number): Promise<Outcome> {
  const target = { tabId };
  const [seen] = await chrome.scripting.executeScript({ target, func: findInPage });
  const found = parseAttachments(seen?.result ?? []);
  if (found.length === 0) return { added: 0, missed: [], problem: 'none-found' };
  const isAllowed = await chrome.permissions.contains({ origins: [DOWNLOADS] });

  const fetchOne = async ({ url }: Attachment): Promise<Fetched> => {
    const args: [string] = [url];
    const [answer] = await chrome.scripting.executeScript({ target, func: fetchAttachment, args });
    const fetched = answer?.result ?? { problem: 'failed' };
    const isBlocked = 'problem' in fetched && fetched.problem === 'blocked';
    return isBlocked && isAllowed ? fetchAttachment(url) : fetched;
  };

  const outcome: Outcome = { added: 0, missed: [] };
  for (const attachment of found) {
    const { name, type, url } = attachment;
    if (await queue.has(url)) continue;
    const fetched = await fetchOne(attachment);
    if ('data' in fetched && !isSignInPage(fetched.type, attachment)) {
      await queue.add({ name, blob: toBlob(fetched.data, type), url });
      outcome.added += 1;
      continue;
    }
    outcome.missed.push(name);
    if ('problem' in fetched && fetched.problem === 'blocked' && !isAllowed) {
      outcome.problem = 'blocked';
    }
  }
  return outcome;
}

/** On the icon, so that nothing waits unnoticed. */
export async function showCount(queue: Queue): Promise<void> {
  const { length } = await queue.list();
  await chrome.action.setBadgeText({ text: length > 0 ? String(length) : '' });
}
