import type { VNode } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { diffDays } from '../../core/dates.ts';
import { formatDate, formatNumber } from '../../i18n/format.ts';
import type { Snapshot } from '../../score/household.ts';
import { t } from './strings.ts';
import styles from './readiness.module.css';

type Point = Pick<Snapshot, 'date' | 'score'>;

const HEIGHT = 170;
const EDGE = { top: 24, right: 40, bottom: 26, left: 34 };
const TICKS = [0, 50, 100];

/** With one of today last. A score stays as it was until the next one, so the line goes in steps. */
export default function HistoryChart(p: { points: Point[] }): VNode {
  const { points } = p;
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(560);
  const [at, setAt] = useState<number | null>(null);

  // Drawn in its real size, because the text of a scaled picture would shrink on a phone.
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const observer = new ResizeObserver(() => setWidth(box.clientWidth));
    setWidth(box.clientWidth);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  const [first] = points;
  const last = points.at(-1);
  if (!first || !last) return <></>;
  const span = Math.max(diffDays(first.date, last.date), 1);
  const right = width - EDGE.right;
  const base = HEIGHT - EDGE.bottom;
  const x = ({ date }: Point) =>
    EDGE.left + ((right - EDGE.left) * diffDays(first.date, date)) / span;
  const y = (score: number) => base - ((base - EDGE.top) * score) / 100;
  const line = points
    .map((point, i) =>
      i === 0 ? `M${x(point)} ${y(point.score)}` : `H${x(point)}V${y(point.score)}`,
    )
    .join('');
  const marked = at === null ? undefined : points[at];

  const nearest = (event: PointerEvent) => {
    const left = event.clientX - (boxRef.current?.getBoundingClientRect().left ?? 0);
    const far = points.map((point) => Math.abs(x(point) - left));
    setAt(far.indexOf(Math.min(...far)));
  };
  const nameOf = (point: Point) => (point === last ? t('today') : formatDate(point.date));

  return (
    <div class={styles.history}>
      <div
        ref={boxRef}
        class={styles.chart}
        onPointerMove={nearest}
        onPointerDown={nearest}
        onPointerLeave={() => setAt(null)}
      >
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label={t('chart', {
            first: first.score,
            start: formatDate(first.date),
            last: last.score,
          })}
        >
          {TICKS.map((tick) => (
            <g key={tick}>
              <line class={styles.grid} x1={EDGE.left} x2={right} y1={y(tick)} y2={y(tick)} />
              <text class={styles.tick} x={EDGE.left - 8} y={y(tick)} dy="0.35em" text-anchor="end">
                {formatNumber(tick)}
              </text>
            </g>
          ))}
          <text class={styles.tick} x={EDGE.left} y={HEIGHT - 6}>
            {formatDate(first.date)}
          </text>
          <text class={styles.tick} x={right} y={HEIGHT - 6} text-anchor="end">
            {t('today')}
          </text>
          <path class={styles.areaFill} d={`${line}V${base}H${EDGE.left}Z`} />
          {marked && (
            <line class={styles.cross} x1={x(marked)} x2={x(marked)} y1={EDGE.top} y2={base} />
          )}
          <path class={styles.line} d={line} />
          {[marked, last].map(
            (point, i) =>
              point && (
                <circle key={i} class={styles.dot} cx={x(point)} cy={y(point.score)} r="5" />
              ),
          )}
          {!marked && (
            <text class={styles.end} x={right + 12} y={y(last.score)} dy="0.35em">
              {formatNumber(last.score)}
            </text>
          )}
        </svg>
        {marked && (
          <p
            class={styles.tip}
            aria-hidden="true"
            style={{ left: `${Math.min(Math.max(x(marked), 56), width - 56)}px` }}
          >
            <strong>{formatNumber(marked.score)}</strong> {nameOf(marked)}
          </p>
        )}
      </div>
      <details class={styles.fold}>
        <summary>{t('table')}</summary>
        <table class={styles.table}>
          <thead>
            <tr>
              <th scope="col">{t('day')}</th>
              <th scope="col">{t('score')}</th>
            </tr>
          </thead>
          <tbody>
            {points.toReversed().map((point) => (
              <tr key={point.date}>
                <th scope="row">{nameOf(point)}</th>
                <td>{formatNumber(point.score)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
