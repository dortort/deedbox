import { render } from 'preact';
import type { VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { formatBytes } from '../app/src/i18n/format.ts';
import { Button } from '../app/src/ui/Button.tsx';
import { Icon } from '../app/src/ui/Icon.tsx';
import { IconButton } from '../app/src/ui/IconButton.tsx';
import type { Capture } from './background.ts';
import { showCount } from './capture.ts';
import type { Outcome } from './capture.ts';
import { t } from './messages.ts';
import { APP_ORIGIN, DOWNLOADS, GMAIL_ORIGIN } from './origins.ts';
import type { QueuedItem } from './protocol.ts';
import { openQueue } from './queue.ts';
import '../app/src/ui/tokens.css';
import styles from './popup.module.css';

interface Notice {
  text: string;
  tone: 'ok' | 'problem';
  /** Offers to allow the second address of Gmail. */
  asks?: true;
}

const queue = openQueue();
const ATTACHMENTS = 'attachments';

async function openApp(path: string): Promise<void> {
  await chrome.tabs.create({ url: `${APP_ORIGIN}/app/#${path}` });
  window.close();
}

async function currentTab(): Promise<chrome.tabs.Tab | undefined> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

const capture = (request: Capture): Promise<Outcome | null> => chrome.runtime.sendMessage(request);

const problem = (text: string): Notice => ({ text, tone: 'problem' });

async function screenshot(): Promise<Notice> {
  const tab = await currentTab();
  const outcome =
    tab && (await capture({ t: 'screenshot', windowId: tab.windowId, title: tab.title ?? '' }));
  return outcome ? { text: t('added', { n: 1 }), tone: 'ok' } : problem(t('noScreenshot'));
}

async function attachments(): Promise<Notice> {
  const tab = await currentTab();
  // Without a click on the icon in this tab, its address is not told either.
  if (tab?.id === undefined || !tab.url?.startsWith(`${GMAIL_ORIGIN}/`)) {
    return problem(t('notGmail'));
  }
  const outcome = await capture({ t: 'attachments', tabId: tab.id });
  if (!outcome) return problem(t('noAttachments'));
  if (outcome.problem === 'none-found') return problem(t('noneFound'));
  if (outcome.problem === 'blocked') return { ...problem(t('blocked')), asks: true };
  if (outcome.missed.length > 0) {
    return problem(t('missed', { names: outcome.missed.join(', ') }));
  }
  const { added: n } = outcome;
  return { text: n > 0 ? t('added', { n }) : t('addedNone'), tone: 'ok' };
}

async function allowAndRetry(): Promise<Notice> {
  // Chrome only asks in answer to a click, so nothing may be awaited before this.
  const isAllowed = await chrome.permissions.request({ origins: [DOWNLOADS] });
  return isAllowed ? attachments() : problem(t('notAllowed'));
}

function Waiting(p: { items: QueuedItem[]; onChange: () => Promise<void> }): VNode {
  const { items, onChange } = p;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const remove = async (id: string) => {
    await queue.remove(id);
    await showCount(queue);
    await onChange();
    // The button that had the focus is gone.
    headingRef.current?.focus();
  };
  return (
    <section class={styles.waiting} aria-labelledby="waiting">
      <h2 id="waiting" ref={headingRef} tabIndex={-1}>
        {t('waiting')}
      </h2>
      {items.length === 0 ? (
        <p class={styles.muted}>{t('nothingWaiting')}</p>
      ) : (
        <>
          <ul>
            {items.map(({ id, name, size }) => (
              <li key={id}>
                <span class={styles.name}>{name}</span>
                <span class={styles.muted}>{formatBytes(size)}</span>
                <IconButton
                  icon="close"
                  label={t('remove', { name })}
                  onClick={() => void remove(id)}
                />
              </li>
            ))}
          </ul>
          <Button variant="primary" icon="inbox" onClick={() => void openApp('/extension')}>
            {t('send', { n: items.length })}
          </Button>
        </>
      )}
    </section>
  );
}

function Popup(): VNode {
  const [items, setItems] = useState<QueuedItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const refresh = async () => setItems(await queue.list());
  useEffect(() => void refresh(), []);

  const start = async (work: () => Promise<Notice>) => {
    setBusy(true);
    setNotice(null);
    try {
      setNotice(await work());
      await refresh();
    } finally {
      setBusy(false);
    }
  };
  return (
    <main class={styles.popup}>
      <h1>
        <img src="/icons/48.png" alt="" width="28" height="28" />
        {t('name')}
      </h1>
      <div>
        <div class={styles.actions}>
          <Button icon="camera" busy={busy} onClick={() => void start(screenshot)}>
            {t('takeScreenshot')}
          </Button>
          <Button id={ATTACHMENTS} icon="file" busy={busy} onClick={() => void start(attachments)}>
            {t('takeAttachments')}
          </Button>
          <Button icon="upload" onClick={() => void openApp('/add')}>
            {t('uploadFiles')}
          </Button>
        </div>
        <div class={`${styles.notice} ${notice ? styles[notice.tone] : ''}`} role="status">
          {busy && <p>{t('working')}</p>}
          {notice && (
            <>
              {notice.tone === 'ok' && <Icon name="check" />}
              <p>{notice.text}</p>
              {notice.asks && (
                <Button
                  variant="primary"
                  onClick={() => {
                    // This button goes with the notice.
                    document.getElementById(ATTACHMENTS)?.focus();
                    void start(allowAndRetry);
                  }}
                >
                  {t('allow')}
                </Button>
              )}
            </>
          )}
        </div>
      </div>
      <Waiting items={items} onChange={refresh} />
    </main>
  );
}

render(<Popup />, document.body);
