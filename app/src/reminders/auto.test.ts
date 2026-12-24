import { pageType, registry } from '@deedbox/registry';
import type { PageType } from '@deedbox/registry';
import { describe, expect, it } from 'vitest';
import { autoReminders } from './auto.ts';

const rules = registry.categories.flatMap(({ types }) =>
  types.flatMap((type) =>
    type.reminders.map((rule) => ({ name: `${type.id} ${rule.id}`, type, rule })),
  ),
);

const typeOf = (id: string) => pageType(id) as PageType;

describe('autoReminders', () => {
  it.each(rules)('$name follows its date', ({ type, rule }) => {
    expect(autoReminders(type, { [rule.field]: '2027-05-01' })).toContainEqual({
      ruleId: rule.id,
      title: rule.title,
      due: '2027-05-01',
      notify: rule.notify,
      repeat: rule.repeat,
    });
  });

  it.each(rules)('$name gives nothing without its date', ({ type }) => {
    expect(autoReminders(type, {})).toEqual([]);
  });

  it('gives one per date that is known', () => {
    const fields = { inspectionDue: '2027-02-01', serviceDue: null, warrantyExpires: '2029-01-31' };
    expect(autoReminders(typeOf('property.vehicle'), fields).map(({ ruleId }) => ruleId)).toEqual([
      'inspection',
      'warranty-end',
    ]);
  });

  it.each(['1 May', '2027-02-30', '', 20270501])(
    'leaves out %o, which is no date',
    (renewalDate) => {
      expect(autoReminders(typeOf('insurance.home'), { renewalDate })).toEqual([]);
    },
  );
});
