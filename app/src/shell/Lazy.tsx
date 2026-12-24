import type { ComponentChildren, ComponentType, VNode } from 'preact';
import { useEffect, useErrorBoundary, useState } from 'preact/hooks';
import { Button } from '../ui/Button.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { Spinner } from '../ui/Spinner.tsx';
import { t } from './strings.ts';

type Load<P> = () => Promise<{ default: ComponentType<P> }>;

function Broken(p: { title: string; children: ComponentChildren }): VNode {
  return (
    <EmptyState
      icon="warning"
      title={p.title}
      action={<Button onClick={() => location.reload()}>{t('reload')}</Button>}
    >
      <p>{p.children}</p>
    </EmptyState>
  );
}

function Guarded(p: { children: ComponentChildren }): VNode {
  const [error] = useErrorBoundary((cause) => console.error(cause));
  if (error) return <Broken title={t('screenFailed')}>{t('screenFailedHelp')}</Broken>;
  return <>{p.children}</>;
}

/** Shows a component from its own chunk. One that fails takes down only its own place on the screen. */
export function Lazy<P extends object>(p: {
  load: Load<P>;
  props: P;
  /** Shown while loading. */
  fallback?: ComponentChildren;
  /** Shown after the component, or after what stands in for it when it fails. */
  after?: ComponentChildren;
}): VNode {
  const { load } = p;
  const [state, setState] = useState<{ load: Load<P>; component: ComponentType<P> | null }>();
  useEffect(() => {
    let current = true;
    load().then(
      ({ default: component }) => current && setState({ load, component }),
      (error: unknown) => {
        console.warn(error);
        if (current) setState({ load, component: null });
      },
    );
    return () => {
      current = false;
    };
  }, [load]);

  if (state?.load !== load) return <>{p.fallback ?? <Spinner label={t('loading')} />}</>;
  const Component = state.component;
  return (
    <>
      {Component ? (
        <Guarded>
          <Component {...p.props} />
        </Guarded>
      ) : (
        <Broken title={t('loadFailed')}>{t('loadFailedHelp')}</Broken>
      )}
      {p.after}
    </>
  );
}
