import type { Suggestion } from '../pipeline/types.ts';
import type { Decision } from './plan.ts';

/** A suggestion in which only what matters to a test is said. */
export const suggestion = (said: Partial<Suggestion> = {}): Suggestion => ({
  tier: 'local',
  docType: null,
  pageType: null,
  types: [],
  pageId: null,
  pages: [],
  title: null,
  summary: null,
  keywords: [],
  fields: [],
  reminders: [],
  connections: [],
  institution: null,
  ...said,
});

export const decision = (said: Partial<Decision> & Pick<Decision, 'place'>): Decision => ({
  name: 'scan.pdf',
  docType: null,
  summary: null,
  keywords: [],
  fields: [],
  reminders: [],
  connections: [],
  account: null,
  service: null,
  company: null,
  leave: null,
  ...said,
});

export const field = (
  key: string,
  value: Suggestion['fields'][number]['value'],
  rest: Partial<Suggestion['fields'][number]> = {},
): Suggestion['fields'][number] => ({
  key,
  value,
  from: 'validator',
  page: 1,
  quote: 'as printed',
  ...rest,
});
