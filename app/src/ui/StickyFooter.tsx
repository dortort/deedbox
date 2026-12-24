import type { ComponentChildren, VNode } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import styles from './StickyFooter.module.css';

const HEIGHT = '--footer-height';

/** Buttons that stay within reach under a long list. Messages of the app make room for it. */
export function StickyFooter(p: { children: ComponentChildren }): VNode {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const footer = ref.current;
    if (!footer) return;
    const { style } = document.documentElement;
    const measure = () => style.setProperty(HEIGHT, `${footer.offsetHeight}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(footer);
    return () => {
      observer.disconnect();
      style.removeProperty(HEIGHT);
    };
  }, []);
  return (
    <div ref={ref} class={styles.footer}>
      {p.children}
    </div>
  );
}
