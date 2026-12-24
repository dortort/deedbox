import { describe, expect, it } from 'vitest';
import type { Probe } from './probe.ts';
import { report } from './report.ts';
import { outcomeOf, setRow, settle } from './runner.ts';
import type { ChecksState } from './runner.ts';

const probe = (o: Partial<Probe> = {}): Probe => ({
  id: 'mail',
  decision: '0004',
  title: () => 'Mail',
  about: () => '',
  run: async () => ({ outcome: 'waiting', detail: '' }),
  questions: [
    { id: 'a', text: () => 'Did A arrive?' },
    { id: 'b', text: () => 'Did B arrive?', hour: () => 'When?' },
  ],
  ...o,
});

describe('the outcome of the answers', () => {
  it.each([
    [{}, 'waiting'],
    [{ a: { yes: true } }, 'waiting'],
    [{ a: { yes: false } }, 'waiting'],
    [{ a: { yes: true }, b: { yes: true, hour: '07:00' } }, 'confirmed'],
    [{ a: { yes: true }, b: { yes: false } }, 'refused'],
  ])('%j is %s', (answers, outcome) => {
    expect(outcomeOf(probe(), answers)).toBe(outcome);
  });
});

it('keeps a result without personal data, but with a link that works', () => {
  const link = '#/checks?shared=1AbCdEfGhIjKlMnOpQrStUv';
  expect(
    settle({ outcome: 'refused', detail: 'Ann said no', data: ['ann@example.com'], link }, ['Ann']),
  ).toEqual({ outcome: 'refused', detail: '[removed] said no', data: ['[address]'], link });
});

it('reports what ran, by decision, without personal data', () => {
  const state: ChecksState = { folderId: 'folder', rows: {} };
  const at = '2027-01-01T06:00:00.000Z';
  setRow(state, 'mail', {
    outcome: 'confirmed',
    detail: 'Both came for Sam',
    at,
    answers: { a: { yes: true }, b: { yes: true, hour: '00:00' } },
    link: 'https://drive.google.com/x',
    state: { calendarId: 'secret' },
  });
  setRow(state, 'drives', { outcome: 'failed', detail: 'Stopped', data: { to: 'sam@x.org' }, at });
  setRow(state, 'running', {});
  const probes = [
    probe({ id: 'running', decision: '0001' }),
    probe({ id: 'mail' }),
    probe({ id: 'drives', decision: '0002', questions: [] }),
    probe({ id: 'never' }),
  ];
  expect(
    report(probes, state, { version: '1.0.0', browser: 'Firefox 150', at, personal: ['Sam'] }),
  ).toBe(
    [
      'Deedbox platform checks, version 1.0.0',
      at,
      '',
      `0002 drives: Could not run (${at})`,
      '  Stopped',
      '  {"to":"[address]"}',
      '',
      `0004 mail: Works (${at})`,
      '  Both came for [removed]',
      '  Did A arrive? Yes',
      '  Did B arrive? Yes, at 00:00',
      '',
      'Firefox 150',
    ].join('\n'),
  );
});
