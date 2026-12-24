import { signal } from '@preact/signals';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { memoryVault } from '../../../test/memoryVault.ts';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import { AppContext } from '../../app.ts';
import { answersOf, scoreOf } from '../../score/household.ts';
import { startRouter } from '../../shell/router.ts';
import { ToastHost } from '../../shell/toasts.tsx';
import type { OpenVault } from '../../vault/open.ts';
import { createPage } from '../../vault/ops/pages.ts';
import HistoryChart from './HistoryChart.tsx';
import HomeCard from './HomeCard.tsx';
import ReadinessScreen from './ReadinessScreen.tsx';

let v: Awaited<ReturnType<typeof memoryVault>>;
let stopRouter = () => {};

beforeEach(async () => {
  v = await memoryVault();
  stopRouter = startRouter([]);
});
afterEach(() => {
  stopRouter();
  history.replaceState(null, '', '#/');
});

const show = (vault: OpenVault = v) =>
  mount(
    <AppContext.Provider value={{ ...v.app, vault: signal(vault) }}>
      <ReadinessScreen />
      <ToastHost />
    </AppContext.Provider>,
  );
const next = page.getByRole('region', { name: 'What to do next' });
const titles = () =>
  next
    .getByRole('heading', { level: 3 })
    .elements()
    .map((one) => one.textContent);

it('shows the score, what to do and every area', async () => {
  await createPage(v, { type: 'family.person', title: 'Sam Rivers' });
  show();
  await expect.element(page.getByText('Just started')).toBeVisible();
  expect(titles()).toHaveLength(5);
  await userEvent.click(next.getByRole('button', { name: /^Show all/ }));
  expect(titles()).toHaveLength(scoreOf(v).suggestions.length);
  const area = page.getByRole('region', { name: 'Areas' }).getByText('People and identity');
  await userEvent.click(area);
  await expect.element(page.getByText('Records for you and your family')).toBeVisible();
  await expectAccessible();
});

it('takes answers by keyboard, and says the new score', async () => {
  show();
  await userEvent.click(page.getByRole('button', { name: 'Answer the questions' }));
  const partner = page.getByRole('group', { name: /married/ });
  await expect.element(partner.getByRole('radio', { name: 'Yes' })).toHaveFocus();
  await userEvent.keyboard(' ');
  await expect.poll(() => answersOf(v)).toEqual({ partner: 'yes' });
  await userEvent.keyboard('{ArrowRight}');
  await expect.poll(() => answersOf(v)).toEqual({ partner: 'no' });
  await userEvent.click(page.getByRole('button', { name: 'Answer the questions' }));
  await expect
    .element(page.getByRole('group', { name: /depend on you/ }).getByRole('radio', { name: 'Yes' }))
    .toHaveFocus();
  await userEvent.click(page.getByRole('group', { name: /2-Step/ }).getByText('Yes'));
  await expect
    .element(page.getByText(`Readiness score: ${scoreOf(v).score} of 100`))
    .toBeInTheDocument();
  expect(scoreOf(v).score).toBeGreaterThan(0);
});

it('hides a suggestion, keeps the focus nearby, and shows it again', async () => {
  show();
  await expect.poll(titles).toHaveLength(5);
  const [first, second] = titles();
  await userEvent.click(next.getByRole('button', { name: `Hide: ${first}` }));
  await expect.poll(() => titles()[0]).toBe(second);
  expect(document.activeElement?.contains(next.getByRole('list').element())).toBe(true);
  expect(document.activeElement).not.toBe(document.body);
  await expectAccessible();
  await userEvent.click(next.getByText('1 hidden suggestion'));
  await userEvent.click(next.getByRole('button', { name: `Show again: ${first}` }));
  await expect.poll(() => titles()[0]).toBe(first);
});

it('can only be read while the household cannot be changed', async () => {
  show({ ...v, editable: signal(false) });
  await expect.element(page.getByRole('radio').first()).toBeDisabled();
  expect(next.getByRole('button', { name: /^(Hide|Add)/ }).elements()).toEqual([]);
});

describe('the card on Home', () => {
  it('names the next thing to do and leads to the screen', async () => {
    mount(<HomeCard vault={v} />);
    await expect.element(page.getByText(/^Next: /)).toBeVisible();
    await expect
      .element(page.getByRole('link', { name: 'See what to do next' }))
      .toHaveAttribute('href', '#/readiness');
    await expectAccessible();
  });
});

describe('the history', () => {
  const points = [
    { date: '2027-01-01', score: 10 },
    { date: '2027-01-11', score: 60 },
    { date: '2027-01-21', score: 42 },
  ];

  it('is a picture with a name, and a table that says the same', async () => {
    mount(<HistoryChart points={points} />);
    await expect
      .element(page.getByRole('img', { name: 'From 10 on Jan 1, 2027 to 42 today' }))
      .toBeVisible();
    await userEvent.click(page.getByText('Show as a table'));
    const rows = page.getByRole('row').elements();
    expect(rows.map((row) => row.textContent)).toEqual([
      'DayScore',
      'Today42',
      'Jan 11, 202760',
      'Jan 1, 202710',
    ]);
    await expectAccessible();
  });

  it('tells the score of the day under the pointer', async () => {
    mount(<HistoryChart points={points} />);
    const chart = page.getByRole('img');
    const { height, width } = chart.element().getBoundingClientRect();
    await userEvent.hover(chart, { position: { x: width / 2 + 5, y: height / 2 } });
    await expect.element(page.getByText('60 Jan 11, 2027')).toBeVisible();
    await userEvent.unhover(chart);
    await expect.element(page.getByText('60 Jan 11, 2027')).not.toBeInTheDocument();
  });
});
