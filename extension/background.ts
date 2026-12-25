import { answer } from './answer.ts';
import { showCount, takeAttachments, takeScreenshot } from './capture.ts';
import type { Outcome } from './capture.ts';
import type { Reply } from './protocol.ts';
import { openQueue } from './queue.ts';

/** From the popup. The work is done here, because the popup closes as soon as it loses the focus. */
export type Capture =
  { t: 'screenshot'; windowId: number; title: string } | { t: 'attachments'; tabId: number };

const queue = openQueue();

async function capture(request: Capture): Promise<Outcome | null> {
  try {
    return request.t === 'screenshot'
      ? await takeScreenshot(queue, request)
      : await takeAttachments(queue, request.tabId);
  } catch (error) {
    console.warn(error);
    return null;
  } finally {
    await showCount(queue);
  }
}

async function reply(message: unknown, origin: string | undefined): Promise<Reply | null> {
  try {
    return await answer(message, origin, queue);
  } catch (error) {
    console.warn(error);
    return null;
  } finally {
    await showCount(queue);
  }
}

chrome.runtime.onMessage.addListener((request: Capture, _sender, respond) => {
  void capture(request).then(respond);
  return true;
});

chrome.runtime.onMessageExternal.addListener((message: unknown, { origin }, respond) => {
  void reply(message, origin).then(respond);
  return true;
});

// The browser forgets the number when it closes.
chrome.runtime.onStartup.addListener(() => void showCount(queue));
