import type { VNode } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import type { AiErrorKind } from '../../ai/types.ts';
import { activeProvider } from '../../ai/types.ts';
import { useApp } from '../../app.ts';
import { chatsOf } from '../../ask/chat.ts';
import type { Chat, KeptTurn } from '../../ask/chat.ts';
import type { Call } from '../../ask/tools.ts';
import { Crumb } from '../../shell/Crumb.tsx';
import { Link, navigate } from '../../shell/router.ts';
import { Banner } from '../../ui/Banner.tsx';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { EmptyState } from '../../ui/EmptyState.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { Spinner } from '../../ui/Spinner.tsx';
import { StickyFooter } from '../../ui/StickyFooter.tsx';
import type { OpenVault } from '../../vault/open.ts';
import { Answer } from './Answer.tsx';
import { ChatMenu } from './ChatMenu.tsx';
import { Composer } from './Composer.tsx';
import { WithProvider } from './Provider.tsx';
import { answer, askIn, runs, stop } from './sessions.ts';
import { t } from './strings.ts';
import { useChats } from './useChats.ts';
import styles from './ask.module.css';

const FAILURES = {
  key: 'aiKey',
  'browser-blocked': 'aiBlocked',
  refused: 'aiRefused',
  'too-long': 'aiTooLong',
  rate: 'aiRate',
  offline: 'aiOffline',
  'bad-output': 'aiBadOutput',
  unknown: 'failed',
} as const satisfies Record<AiErrorKind | 'unknown', string>;

export default function ChatScreen(p: { params: Record<string, string> }): VNode {
  const vault = useApp().vault.value;
  return vault ? <Loaded vault={vault} id={p.params.chatId ?? ''} /> : <h1>{t('chat')}</h1>;
}

function Loaded(p: { vault: OpenVault; id: string }): VNode {
  const { id, vault } = p;
  const { again, state } = useChats(vault);
  const chat = chatsOf(vault.app, vault.id).find((one) => one.id === id);
  if (chat) return <Conversation vault={vault} chat={chat} />;
  return (
    <div class={styles.screen}>
      <h1>{t('chat')}</h1>
      {state === 'loading' && (
        <p role="status" class={styles.line}>
          <Spinner /> {t('loading')}
        </p>
      )}
      {state === 'loaded' && (
        <EmptyState
          icon="ask"
          action={
            <Link href="/ask" class={buttonClass()}>
              {t('allChats')}
            </Link>
          }
        >
          <p>{t('notHere')}</p>
        </EmptyState>
      )}
      {state === 'failed' && (
        <Banner tone="warn" action={<Button onClick={again}>{t('tryAgain')}</Button>}>
          {t('chatsFailed')}
        </Banner>
      )}
    </div>
  );
}

function Conversation(p: { vault: OpenVault; chat: Chat }): VNode {
  const { chat, vault } = p;
  const run = runs.value.get(chat.id);
  const last = chat.turns.at(-1);
  const isOpen = last?.role === 'user';
  const lastRef = useRef<HTMLLIElement>(null);
  const seenRef = useRef(chat.turns.length);
  useEffect(() => {
    if (chat.turns.length <= seenRef.current) return;
    seenRef.current = chat.turns.length;
    // The question at the top, so that a long answer can be read from its beginning.
    lastRef.current?.scrollIntoView({ block: 'start' });
  }, [chat.turns.length]);
  const lastQuestion = chat.turns.findLast(({ role }) => role === 'user')?.key;

  return (
    <div class={styles.screen}>
      <header class={styles.header}>
        <Crumb href="/ask" icon="ask">
          {t('allChats')}
        </Crumb>
        <div class={styles.title}>
          <h1>{chat.title}</h1>
          <ChatMenu vault={vault} chat={chat} onRemoved={() => navigate('/ask')} />
        </div>
      </header>
      <div class={styles.turns} role="log" aria-label={t('chat')}>
        <ol>
          {chat.turns.map((turn) => (
            <li
              key={turn.key}
              ref={turn.key === lastQuestion ? lastRef : null}
              class={turn.role === 'user' ? styles.question : styles.answer}
            >
              {turn.role === 'user' ? (
                <Question vault={vault} turn={turn} />
              ) : (
                <Answer vault={vault} chatId={chat.id} turn={turn} />
              )}
            </li>
          ))}
          {run?.status === 'working' && (
            <li class={styles.answer}>
              <Steps vault={vault} calls={run.calls} />
            </li>
          )}
        </ol>
      </div>
      {isOpen && run?.status !== 'working' && (
        <Banner
          tone={run ? 'danger' : 'accent'}
          action={
            activeProvider.value && (
              <Button onClick={() => void answer(vault, chat.id)}>{t('tryAgain')}</Button>
            )
          }
        >
          {run ? t(FAILURES[run.why]) : t('noAnswer')}
        </Banner>
      )}
      <WithProvider>
        {(ai) => (
          <StickyFooter>
            <Composer
              vault={vault}
              ai={ai}
              isFollowUp
              onAsk={(question) => askIn(vault, chat, question)}
              onStop={run?.status === 'working' ? () => void stop(chat.id) : undefined}
            />
          </StickyFooter>
        )}
      </WithProvider>
    </div>
  );
}

function Question(p: { vault: OpenVault; turn: KeptTurn }): VNode {
  const { turn, vault } = p;
  return (
    <>
      <h2 class="visually-hidden">{t('you')}</h2>
      <p>{turn.text}</p>
      {turn.files.map((id) => {
        const file = vault.model.files.value.get(id);
        return (
          <p key={id} class={styles.line}>
            <Icon name="file" />
            {file ? <Link href={`/f/${id}`}>{file.item.name}</Link> : t('sourceGone')}
          </p>
        );
      })}
    </>
  );
}

function stepText({ model }: OpenVault, { argument, tool }: Call): string {
  switch (tool) {
    case 'search':
      return t('stepSearch', { query: argument });
    case 'get_page':
      return t('stepOpen', { name: model.pages.value.get(argument)?.title ?? t('something') });
    case 'read_file':
      return t('stepRead', { name: model.files.value.get(argument)?.item.name ?? t('something') });
    case 'list_gaps':
      return t('stepGaps');
  }
}

function Steps(p: { vault: OpenVault; calls: readonly Call[] }): VNode {
  return (
    <div class={styles.steps}>
      <p class={styles.line}>
        <Spinner /> {t('working')}
      </p>
      {p.calls.length > 0 && (
        <ul>
          {p.calls.map((call, i) => (
            <li key={i}>{stepText(p.vault, call)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
