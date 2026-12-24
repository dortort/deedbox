import type { MarkedToken, Token } from 'marked';
import { h } from 'preact';
import type { ComponentChild, VNode } from 'preact';
import { useMemo } from 'preact/hooks';
import {
  known,
  plainText,
  safeLink,
  taskMark,
  tokensOf,
  withoutGaps,
  withoutLinks,
} from './tokens.ts';
import styles from './Markdown.module.css';

function node(token: MarkedToken, key: number): ComponentChild {
  switch (token.type) {
    case 'strong':
      return <strong key={key}>{all(token.tokens)}</strong>;
    case 'em':
      return <em key={key}>{all(token.tokens)}</em>;
    case 'del':
      return <del key={key}>{all(token.tokens)}</del>;
    case 'codespan':
      return <code key={key}>{token.text}</code>;
    case 'br':
      return <br key={key} />;
    case 'link': {
      const href = safeLink(token.href);
      const text = all(token.tokens);
      if (href === null) return <span key={key}>{text}</span>;
      return (
        <a key={key} href={href} target="_blank" rel="noreferrer">
          {text}
        </a>
      );
    }
    // Loading a picture would tell its server who reads the document.
    case 'image':
      return plainText(token);
    case 'checkbox':
      return taskMark(token.checked);
    case 'text':
      return token.tokens ? all(token.tokens) : plainText(token);
    case 'escape':
      return token.text;
    case 'html':
      return token.block ? <p key={key}>{token.text}</p> : token.text;
    case 'heading':
      // The screen around it has the only first heading.
      return h(`h${Math.min(token.depth + 1, 6)}`, { key }, all(token.tokens));
    case 'paragraph':
      return <p key={key}>{all(token.tokens)}</p>;
    case 'blockquote':
      return <blockquote key={key}>{all(token.tokens)}</blockquote>;
    case 'code':
      return (
        <pre key={key}>
          <code>{token.text}</code>
        </pre>
      );
    case 'hr':
      return <hr key={key} />;
    case 'list': {
      const items = token.items.map((item, i) => (
        <li key={i} class={item.task ? styles.task : undefined}>
          {all(item.tokens)}
        </li>
      ));
      if (!token.ordered) return <ul key={key}>{items}</ul>;
      return (
        <ol key={key} start={Number(token.start)}>
          {items}
        </ol>
      );
    }
    case 'table':
      return (
        <div key={key} class={styles.table}>
          <table>
            <thead>
              <tr>
                {token.header.map((cell, i) => (
                  <th key={i}>{all(cell.tokens)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {token.rows.map((row, i) => (
                <tr key={i}>
                  {row.map((cell, j) => (
                    <td key={j}>{all(cell.tokens)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'def':
    case 'list_item':
    case 'space':
      return null;
  }
}

function all(tokens: readonly Token[]): ComponentChild[] {
  return known(tokens).map(node);
}

/** Never makes HTML: whatever looks like a tag is shown as it was written. */
export function Markdown(p: { text: string; links?: false }): VNode {
  const { links, text } = p;
  const nodes = useMemo(() => {
    const tokens = withoutGaps(tokensOf(text));
    return all(links === false ? withoutLinks(tokens) : tokens);
  }, [text, links]);
  return <div class={styles.document}>{nodes}</div>;
}
