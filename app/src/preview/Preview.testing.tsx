import { signal } from '@preact/signals';
import { render } from 'preact';
import { AppContext } from '../app.ts';
import type { App } from '../app.ts';
import { Preview } from './Preview.tsx';
import type { PreviewProps } from './Preview.tsx';

/** Shows a document in place of the app, for a test of the built site. */
export function show(props: PreviewProps): void {
  const app = { vault: signal(null) } as unknown as App;
  const main = document.createElement('main');
  document.body.replaceChildren(main);
  render(
    <AppContext.Provider value={app}>
      <h1>Document</h1>
      <Preview {...props} />
    </AppContext.Provider>,
    main,
  );
}
