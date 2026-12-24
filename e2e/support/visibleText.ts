import type { Page } from '@playwright/test';

/** Everything on the page that a person can read or hear, the title of the document included. */
export function visibleText(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found = new Set([document.title]);
    for (const element of document.body.querySelectorAll('*')) {
      if (!element.checkVisibility() || element.closest('[aria-hidden="true"]')) continue;
      for (const name of ['aria-label', 'aria-description', 'title', 'placeholder', 'alt']) {
        found.add(element.getAttribute(name) ?? '');
      }
      // The value of a tick box is only for forms.
      if (element instanceof HTMLInputElement && !/checkbox|radio/.test(element.type)) {
        found.add(element.value);
      }
      for (const child of element.childNodes) {
        if (child instanceof Text) found.add(child.data);
      }
    }
    return [...found];
  });
}

/** What remains of these texts outside the brackets of the pseudo-locale, if it has a letter. */
export function unbracketed(texts: readonly string[], names: readonly string[]): string[] {
  const outside = (text: string): string => {
    const less = text.replace(/\[[^[\]]*\]/g, '');
    return less === text ? text : outside(less);
  };
  return texts.filter((text) => /\p{L}/u.test(outside(text)) && !names.includes(text.trim()));
}
