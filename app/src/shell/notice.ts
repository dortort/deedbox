import styles from './Plain.module.css';

/** A page for when the app itself cannot run, so it is built without it. */
export function showNotice(
  root: Element,
  o: { title?: string; text: string; action: HTMLElement },
): void {
  const main = document.createElement('main');
  main.className = styles.main ?? '';
  const title = document.createElement('h1');
  title.textContent = o.title ?? 'Deedbox';
  const text = document.createElement('p');
  text.textContent = o.text;
  const action = document.createElement('p');
  action.append(o.action);
  main.append(title, text, action);
  root.replaceChildren(main);
}
