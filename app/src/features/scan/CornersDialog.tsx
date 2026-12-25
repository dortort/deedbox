import type { VNode } from 'preact';
import { useEffect, useId, useMemo, useRef, useState } from 'preact/hooks';
import type { ScanPage } from '../../scan/draft.ts';
import { moveCorner, WHOLE } from '../../scan/geometry.ts';
import type { Point, Quad } from '../../scan/geometry.ts';
import { Button } from '../../ui/Button.tsx';
import { FormDialog } from '../../ui/FormDialog.tsx';
import { t } from './strings.ts';
import styles from './scan.module.css';

type Corner = 0 | 1 | 2 | 3;

/** A corner that somebody is moving, and the size at which the photo is on show. */
interface Held {
  corner: Corner;
  width: number;
  height: number;
}

const CORNERS = [0, 1, 2, 3] as const;
/** As shares of the photo. */
const STEP = 0.004;
const LARGE_STEP = 0.04;
const ZOOM = 3;
const LENS = 112;

const MOVES: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

const nameOf = (corner: Corner) =>
  [t('cornerTopLeft'), t('cornerTopRight'), t('cornerBottomRight'), t('cornerBottomLeft')][corner];

const percent = (share: number) => Math.round(share * 100);

export default function CornersDialog(p: {
  page: ScanPage;
  n: number;
  close: (corners: Quad | null) => void;
}): VNode {
  const { page, n, close } = p;
  const [quad, setQuad] = useState(page.quad);
  const url = useMemo(() => URL.createObjectURL(page.photo), [page.photo]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return (
    <FormDialog
      title={t('cornersTitle', { n })}
      size="large"
      submit={t('done')}
      failed={t('cornersFailed')}
      onSubmit={async () => close(quad)}
      onClose={() => close(null)}
    >
      <Corners url={url} alt={t('photoOfPage', { n })} quad={quad} onChange={setQuad} />
      <div>
        <Button onClick={() => setQuad(WHOLE)}>{t('useWhole')}</Button>
      </div>
    </FormDialog>
  );
}

function Corners(p: {
  url: string;
  alt: string;
  quad: Quad;
  onChange: (change: (quad: Quad) => Quad) => void;
}): VNode {
  const { quad, onChange } = p;
  const helpId = useId();
  const frameRef = useRef<HTMLDivElement>(null);
  /** From where the pointer took hold of a corner to the corner, in points of the screen. */
  const gripRef = useRef<Point | null>(null);
  const [held, setHeld] = useState<Held | null>(null);
  const hold = (corner: Corner) => {
    const { clientWidth: width = 0, clientHeight: height = 0 } = frameRef.current ?? {};
    setHeld({ corner, width, height });
  };
  const move = (corner: Corner, to: (from: Point) => Point) =>
    onChange((before) => moveCorner(before, corner, to(before[corner])));

  const onKeyDown = (event: KeyboardEvent, corner: Corner) => {
    const by = MOVES[event.key];
    if (!by) return;
    event.preventDefault();
    hold(corner);
    const step = event.shiftKey ? LARGE_STEP : STEP;
    move(corner, ({ x, y }) => ({ x: x + by.x * step, y: y + by.y * step }));
  };
  const onPointerMove = (event: PointerEvent, corner: Corner) => {
    const box = frameRef.current?.getBoundingClientRect();
    const grip = gripRef.current;
    if (!box || !grip) return;
    move(corner, () => ({
      x: (event.clientX + grip.x - box.left) / box.width,
      y: (event.clientY + grip.y - box.top) / box.height,
    }));
  };
  const letGo = () => {
    gripRef.current = null;
    setHeld(null);
  };

  return (
    <>
      <p id={helpId} class={styles.muted}>
        {t('cornersHelp')}
      </p>
      <div class={styles.stage}>
        <div ref={frameRef} class={styles.photo}>
          <img src={p.url} alt={p.alt} draggable={false} />
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <path
              class={styles.outside}
              fill-rule="evenodd"
              d={`M0 0H100V100H0ZM${quad.map(({ x, y }) => `${x * 100} ${y * 100}`).join('L')}Z`}
            />
            <polygon
              class={styles.outline}
              points={quad.map(({ x, y }) => `${x * 100},${y * 100}`).join(' ')}
            />
          </svg>
          {CORNERS.map((corner) => {
            const { x, y } = quad[corner];
            return (
              <button
                key={corner}
                type="button"
                role="slider"
                class={styles.corner}
                style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
                aria-label={nameOf(corner)}
                aria-describedby={helpId}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent(x)}
                aria-valuetext={t('cornerAt', { x: percent(x), y: percent(y) })}
                onKeyDown={(event) => onKeyDown(event, corner)}
                onFocus={(event) => {
                  if (event.currentTarget.matches(':focus-visible')) hold(corner);
                }}
                onBlur={() => setHeld(null)}
                onPointerDown={(event) => {
                  if (event.button !== 0) return;
                  const box = event.currentTarget.getBoundingClientRect();
                  gripRef.current = {
                    x: box.left + box.width / 2 - event.clientX,
                    y: box.top + box.height / 2 - event.clientY,
                  };
                  event.currentTarget.setPointerCapture(event.pointerId);
                  hold(corner);
                }}
                onPointerMove={(event) => onPointerMove(event, corner)}
                onPointerUp={letGo}
                onPointerCancel={letGo}
              />
            );
          })}
          {held && <Lens url={p.url} at={quad[held.corner]} {...held} />}
        </div>
      </div>
    </>
  );
}

/** Shows what lies under the finger, on the other side of the photo. */
function Lens(p: Held & { url: string; at: Point }): VNode {
  const { at } = p;
  const [width, height] = [p.width * ZOOM, p.height * ZOOM];
  return (
    <div
      class={`${styles.lens} ${at.x < 0.5 ? styles.lensRight : ''}`}
      aria-hidden="true"
      style={{
        width: `${LENS}px`,
        height: `${LENS}px`,
        backgroundImage: `url(${p.url})`,
        backgroundSize: `${width}px ${height}px`,
        backgroundPosition: `${LENS / 2 - at.x * width}px ${LENS / 2 - at.y * height}px`,
      }}
    />
  );
}
