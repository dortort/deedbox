import type { VNode } from 'preact';
import { useId, useState } from 'preact/hooks';
import { useApp } from '../../app.ts';
import type { Probe, ProbeQuestion } from '../../checks/probe.ts';
import { answerText, outcomeText } from '../../checks/report.ts';
import type { Answer, Checks, Row } from '../../checks/runner.ts';
import { t } from '../../checks/strings.ts';
import { formatInstant } from '../../i18n/format.ts';
import { explainSignIn } from '../../shell/google.ts';
import { toast } from '../../shell/toasts.tsx';
import { Badge } from '../../ui/Badge.tsx';
import type { Tone } from '../../ui/Badge.tsx';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { Card } from '../../ui/Card.tsx';
import { Select } from '../../ui/Select.tsx';
import { TextInput } from '../../ui/TextInput.tsx';
import { copy } from '../../shell/clipboard.ts';
import styles from './Checks.module.css';

const TONES: Record<NonNullable<Row['outcome']>, Tone> = {
  confirmed: 'ok',
  refused: 'warn',
  waiting: 'accent',
  failed: 'danger',
};

const HOURS = Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, '0')}:00`);

function Question(p: {
  question: ProbeQuestion;
  given: Answer | undefined;
  onAnswer: (answer: Answer) => void;
}): VNode {
  const { question, given, onAnswer } = p;
  const id = useId();
  const [hour, setHour] = useState<string | null>(null);
  if (given) {
    return (
      <p>
        {question.text()} <strong>{answerText(given)}</strong>
      </p>
    );
  }
  return (
    <div role="group" aria-labelledby={id} class={styles.question}>
      <p id={id}>{question.text()}</p>
      {question.hour && hour !== null ? (
        <div class={styles.hour}>
          <Select
            label={question.hour()}
            required
            value={hour}
            options={HOURS.map((value) => ({ value, label: value }))}
            onChange={setHour}
          />
          <Button disabled={hour === ''} onClick={() => onAnswer({ yes: true, hour })}>
            {t('saveAnswer')}
          </Button>
        </div>
      ) : (
        <div class={styles.actions}>
          <Button onClick={() => (question.hour ? setHour('') : onAnswer({ yes: true }))}>
            {t('yes')}
          </Button>
          <Button onClick={() => onAnswer({ yes: false })}>{t('no')}</Button>
        </div>
      )}
    </div>
  );
}

function Onward(p: { link: string }): VNode {
  const { link } = p;
  if (!link.startsWith('#')) {
    return (
      <a class={buttonClass()} href={link} target="_blank" rel="noreferrer">
        {t('openLink')}
      </a>
    );
  }
  const address = new URL(link, location.href).href;
  return (
    <Button icon="link" onClick={() => void copy(address, { done: t('linkCopied') })}>
      {t('copyLink')}
    </Button>
  );
}

function Result(p: { probe: Probe; row: Row; onAnswer: (id: string, answer: Answer) => void }) {
  const { probe, row, onAnswer } = p;
  const questions = probe.questions ?? [];
  const isAsking = row.outcome === 'waiting' && questions.length > 0;
  return (
    <div class={styles.result}>
      <p>{row.detail}</p>
      {row.link !== null && <Onward link={row.link} />}
      {(isAsking || Object.keys(row.answers).length > 0) &&
        questions.map((question) => (
          <Question
            key={`${question.id} ${row.at}`}
            question={question}
            given={row.answers[question.id]}
            onAnswer={(answer) => onAnswer(question.id, answer)}
          />
        ))}
      {isAsking && <p class={styles.muted}>{t('answersKept')}</p>}
      {row.data !== null && (
        <details>
          <summary>{t('rawAnswer')}</summary>
          <pre>{JSON.stringify(row.data, null, 2)}</pre>
        </details>
      )}
      <p class={styles.muted}>{formatInstant(row.at)}</p>
    </div>
  );
}

function sayNotCleaned(error: unknown): void {
  console.warn(error);
  toast(t('cleanUpFailed'));
}

export function ProbeRow(p: { probe: Probe; checks: Checks }): VNode {
  const { probe, checks } = p;
  const { id, needs = {} } = probe;
  const { auth } = useApp();
  const [input, setInput] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const row = checks.state.value.rows[id];
  const isBusy = checks.busy.value.has(id);
  const outcome = row?.outcome ?? null;

  const run = () => {
    // A run that goes on from an earlier one does not need the address again.
    if (needs.input && !row?.state && !/^\S+@\S+$/.test(input.trim())) {
      setProblem(t('inputNeeded'));
      return;
    }
    setProblem(null);
    if (needs.calendar && !auth.hasScope('calendar')) setAsking(true);
    else void checks.run(id, input.trim());
  };
  const allow = () => {
    setProblem(null);
    // Straight from the click, or the browser blocks Google's window.
    auth.requestScope('calendar').then(
      () => {
        setAsking(false);
        return checks.run(id);
      },
      (error: unknown) => setProblem(explainSignIn(error)),
    );
  };
  return (
    <Card
      title={probe.title()}
      actions={outcome && <Badge tone={TONES[outcome]}>{outcomeText(outcome)}</Badge>}
    >
      <div class={styles.about}>
        <p>{probe.about()}</p>
        <p class={styles.muted}>{t('decision', { number: probe.decision })}</p>
      </div>
      {needs.input && (
        <TextInput
          type="email"
          label={needs.input()}
          value={input}
          onChange={setInput}
          error={problem}
          autocomplete="off"
        />
      )}
      {row && outcome && (
        <Result
          probe={probe}
          row={row}
          onAnswer={(question, answer) =>
            void checks.answer(id, question, answer).catch(sayNotCleaned)
          }
        />
      )}
      {asking && <p>{t('calendarAsk')}</p>}
      {problem && !needs.input && <p role="alert">{problem}</p>}
      <div class={styles.actions}>
        {asking ? (
          <Button variant="primary" onClick={allow}>
            {t('calendarContinue')}
          </Button>
        ) : (
          <Button busy={isBusy} onClick={run}>
            {outcome ? t('runAgain') : t('run')}
          </Button>
        )}
        {row?.left && !isBusy && (
          <Button
            variant="quiet"
            icon="trash"
            onClick={() => void checks.cleanUp(id).catch(sayNotCleaned)}
          >
            {t('cleanUp')}
          </Button>
        )}
      </div>
    </Card>
  );
}
