import type { VNode } from 'preact';
import { useEffect } from 'preact/hooks';
import type { AiProvider } from '../../ai/types.ts';
import { useApp } from '../../app.ts';
import { chatsOf } from '../../ask/chat.ts';
import { formatRelative } from '../../i18n/format.ts';
import { attempt } from '../../shell/attempt.ts';
import { Link, navigate } from '../../shell/router.ts';
import { Banner } from '../../ui/Banner.tsx';
import { Button } from '../../ui/Button.tsx';
import { Card } from '../../ui/Card.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { Spinner } from '../../ui/Spinner.tsx';
import type { OpenVault } from '../../vault/open.ts';
import { ChatMenu } from './ChatMenu.tsx';
import { Composer } from './Composer.tsx';
import { WithProvider } from './Provider.tsx';
import { pendingQuestion } from './question.ts';
import { askIn } from './sessions.ts';
import { t } from './strings.ts';
import { suggestions } from './suggest.ts';
import { useChats } from './useChats.ts';
import styles from './ask.module.css';

export default function NewChat(): VNode {
  const { vault } = useApp();
  return (
    <div class={styles.screen}>
      <h1>{t('title')}</h1>
      <p class={styles.muted}>{t('intro')}</p>
      {vault.value && (
        <>
          <WithProvider>{(ai) => <Start vault={vault.value as OpenVault} ai={ai} />}</WithProvider>
          <Earlier vault={vault.value} />
        </>
      )}
    </div>
  );
}

async function open(vault: OpenVault, text: string, files: string[] = []): Promise<void> {
  navigate(`/ask/${await askIn(vault, null, { text, files })}`);
}

function Start(p: { vault: OpenVault; ai: AiProvider }): VNode {
  const { ai, vault } = p;
  const pending = pendingQuestion.value;
  useEffect(() => {
    if (pending === null) return;
    pendingQuestion.value = null;
    void attempt(() => open(vault, pending), t('notSaved'));
  }, [pending, vault]);
  const questions = suggestions(vault);
  return (
    <>
      <Card>
        <Composer vault={vault} ai={ai} onAsk={({ files, text }) => open(vault, text, files)} />
      </Card>
      {questions.length > 0 && (
        <section class={styles.group}>
          <h2>{t('suggestions')}</h2>
          <ul class={styles.suggestions}>
            {questions.map((question) => (
              <li key={question}>
                <button
                  type="button"
                  class={styles.suggestion}
                  onClick={() => void attempt(() => open(vault, question), t('notSaved'))}
                >
                  <span>{question}</span>
                  <Icon name="chevron-right" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function Earlier(p: { vault: OpenVault }): VNode | null {
  const { vault } = p;
  const { again, state } = useChats(vault);
  const chats = chatsOf(vault.app, vault.id);
  if (state === 'failed') {
    return (
      <Banner tone="warn" action={<Button onClick={again}>{t('tryAgain')}</Button>}>
        {t('chatsFailed')}
      </Banner>
    );
  }
  if (chats.length === 0) {
    if (state === 'loaded') return null;
    return (
      <p role="status" class={styles.line}>
        <Spinner /> {t('loading')}
      </p>
    );
  }
  return (
    <section class={styles.group}>
      <h2>{t('earlier')}</h2>
      <ul class={styles.chats}>
        {chats.map((chat) => (
          <li key={chat.id}>
            <Link href={`/ask/${chat.id}`}>
              <span>{chat.title}</span>
              <small>
                {formatRelative(new Date(chat.askedAt).toISOString(), vault.app.clock.now())}
              </small>
            </Link>
            <ChatMenu vault={vault} chat={chat} />
          </li>
        ))}
      </ul>
    </section>
  );
}
