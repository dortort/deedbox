import { readiness } from '@deedbox/registry/readiness.ts';
import type { VNode } from 'preact';
import { useRef } from 'preact/hooks';
import { useApp } from '../../app.ts';
import { formatDate, formatNumber } from '../../i18n/format.ts';
import { registryLabel } from '../../i18n/messages.ts';
import type { AreaResult, ItemResult } from '../../score/compute.ts';
import { answer, answersOf, historyOf, scoreOf } from '../../score/household.ts';
import { attempt } from '../../shell/attempt.ts';
import { Button } from '../../ui/Button.tsx';
import { Card } from '../../ui/Card.tsx';
import { Icon, iconName } from '../../ui/Icon.tsx';
import type { OpenVault } from '../../vault/open.ts';
import { Bar, Gauge, levelTexts } from './Gauge.tsx';
import HistoryChart from './HistoryChart.tsx';
import { Suggestions } from './Suggestions.tsx';
import { t } from './strings.ts';
import styles from './readiness.module.css';

function Question(p: { vault: OpenVault; id: string; text: string }): VNode {
  const { id, text, vault } = p;
  const given = answersOf(vault)[id];
  return (
    <fieldset class={styles.question} disabled={!vault.editable.value}>
      <legend>{registryLabel(text)}</legend>
      <div class={styles.choices}>
        {(['yes', 'no'] as const).map((value) => (
          <label key={value} class={styles.choice}>
            <input
              type="radio"
              name={`readiness-${id}`}
              value={value}
              checked={given === value}
              onChange={() => void attempt(() => answer(vault, id, value))}
            />
            <span>{t(value)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function ItemLine(p: { result: ItemResult }): VNode {
  const { applies, done, item } = p.result;
  const state = !applies
    ? t('areaLeftOut')
    : done === 1
      ? t('done')
      : done > 0
        ? t('partly')
        : t('toDo');
  return (
    <li class={applies ? '' : styles.muted}>
      <span class={done === 1 && applies ? styles.ticked : styles.open}>
        {done === 1 && applies && <Icon name="check" />}
      </span>
      <span>{registryLabel(item.label)}</span>
      <span class={styles.state}>{state}</span>
    </li>
  );
}

function Area(p: { result: AreaResult }): VNode {
  const { area, items, score } = p.result;
  return (
    <li>
      <details class={styles.area}>
        <summary>
          <span class={styles.icon}>
            <Icon name={iconName(area.icon)} />
          </span>
          <span class={styles.areaName}>{registryLabel(area.label)}</span>
          <span class={styles.areaScore}>
            {score === null ? t('areaLeftOut') : formatNumber(score / 100, { style: 'percent' })}
          </span>
          <Bar score={score ?? 0} />
          <Icon name="chevron-down" />
        </summary>
        <ul class={styles.items}>
          {items.map((result) => (
            <ItemLine key={result.item.id} result={result} />
          ))}
        </ul>
      </details>
    </li>
  );
}

function Readiness({ vault }: { vault: OpenVault }): VNode {
  const now = scoreOf(vault);
  const { areas, score, suggestions } = now;
  const answers = answersOf(vault);
  const points = historyOf(vault, now);
  const before = points.at(-2);
  const change = before ? score - before.score : 0;
  const { name, help } = levelTexts(score);
  const questionsRef = useRef<HTMLDivElement>(null);

  const goToQuestions = () => {
    const open = readiness.questions.find(({ id }) => !answers[id]);
    const radio = questionsRef.current?.querySelector<HTMLElement>(
      `[name="readiness-${open?.id}"]`,
    );
    radio?.focus({ preventScroll: true });
    radio?.closest('section')?.scrollIntoView({ block: 'start' });
  };

  return (
    <div class={styles.screen}>
      <header class={styles.heading}>
        <h1>{t('title')}</h1>
        <p class={styles.muted}>{t('intro')}</p>
      </header>
      <Card>
        <div class={styles.top}>
          <Gauge score={score} />
          <div class={styles.topText}>
            <p class={styles.level}>{name}</p>
            <p>{help}</p>
            {before && change !== 0 && (
              <p class={styles.muted}>
                {t(change > 0 ? 'sinceUp' : 'sinceDown', {
                  n: Math.abs(change),
                  date: formatDate(before.date),
                })}
              </p>
            )}
            {readiness.questions.some(({ id }) => !answers[id]) && (
              <Button onClick={goToQuestions}>{t('answerQuestions')}</Button>
            )}
            <p role="status" class="visually-hidden">
              {t('scoreIs', { n: score })}
            </p>
          </div>
        </div>
      </Card>
      <Card title={t('next')}>
        <Suggestions vault={vault} suggestions={suggestions} />
      </Card>
      <div class={styles.columns}>
        <Card title={t('areas')}>
          <div class={styles.panel}>
            <p class={styles.muted}>{t('areasHelp')}</p>
            <ul class={styles.areas}>
              {areas.map((result) => (
                <Area key={result.area.id} result={result} />
              ))}
            </ul>
          </div>
        </Card>
        <Card title={t('questions')}>
          <div ref={questionsRef} class={styles.panel}>
            <p class={styles.muted}>{t('questionsHelp')}</p>
            <div class={styles.questions}>
              {readiness.questions.map(({ id, text }) => (
                <Question key={id} vault={vault} id={id} text={text} />
              ))}
            </div>
          </div>
        </Card>
      </div>
      <Card title={t('history')}>
        {before ? (
          <HistoryChart points={points} />
        ) : (
          <p class={styles.muted}>{t('historyEmpty')}</p>
        )}
      </Card>
      <p class={styles.muted}>{t('privacy')}</p>
    </div>
  );
}

export default function ReadinessScreen(): VNode | null {
  const vault = useApp().vault.value;
  return vault && <Readiness vault={vault} />;
}
