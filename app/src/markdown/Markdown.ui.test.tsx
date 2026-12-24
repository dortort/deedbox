import { expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { expectAccessible, mount } from '../../test/ui.tsx';
import { Markdown } from './Markdown.tsx';

const show = (text: string) => mount(<Markdown text={text} />);

it('shows what the marks mean', async () => {
  const root = show(
    [
      '# Dear Lola',
      'You were **always** *brave* &amp; ~~never~~ late.\nSee `this`.',
      '1. one\n   - inner\n2. two',
      '- [x] done',
      '> Said once',
      '---',
      '| Name | Age |\n|---|---|\n| Sam | 9 |',
      '```\nx < y\n```',
    ].join('\n\n'),
  );
  // The screen around it has the first heading.
  await expect.element(page.getByRole('heading', { level: 2 })).toHaveTextContent('Dear Lola');
  expect(root.querySelector('p')?.textContent).toBe('You were always brave & never late.See this.');
  const tags = ['strong', 'em', 'del', 'br', 'code', 'ol ul', 'blockquote', 'hr', 'pre'];
  expect(tags.filter((tag) => !root.querySelector(tag))).toEqual([]);
  await expect.element(page.getByRole('cell', { name: 'Sam' })).toBeVisible();
  await expect.element(page.getByText('[x] done')).toBeVisible();
  await expectAccessible();
});

it('starts a list at its own number', () => {
  expect(show('4. four').querySelector('ol')?.start).toBe(4);
});

it('makes no element out of a tag', () => {
  const root = show('<img src=x onerror=alert(1)> and <b>bold</b>\n\n<script>alert(1)</script>');
  expect(root.querySelector('img, b, script')).toBeNull();
  expect(root.textContent).toContain('<img src=x onerror=alert(1)> and <b>bold</b>');
  expect(root.textContent).toContain('<script>alert(1)</script>');
});

it('links only to safe addresses, and loads no picture', async () => {
  const root = show(
    '[site](https://example.com/) [trap](javascript:alert(1)) ![pet](https://x.org/p)',
  );
  expect(Array.from(root.querySelectorAll('a'), ({ href }) => href)).toEqual([
    'https://example.com/',
  ]);
  await expect.element(page.getByRole('link')).toHaveAttribute('rel', 'noreferrer');
  expect(root.textContent).toBe('site trap pet');
  expect(root.querySelector('img')).toBeNull();
});

it('can show the words of links without leading anywhere', () => {
  const text =
    '- [site](https://example.com/?q=secret) or https://example.org\n\n| [x](tel:1) |\n|-|';
  const root = mount(<Markdown text={text} links={false} />);
  expect(root.querySelector('a')).toBeNull();
  expect(root.textContent).toBe('site or https://example.orgx');
});

it('leaves out no level of heading, whichever marks were chosen', () => {
  const root = show('### A\n\n###### B\n\n#### C\n\n## D\n\n### E');
  const levels = Array.from(
    root.querySelectorAll('h1, h2, h3, h4, h5, h6'),
    (heading) => heading.tagName,
  );
  expect(levels).toEqual(['H2', 'H3', 'H3', 'H2', 'H3']);
});
