import { afterEach, beforeEach, expect, it } from 'vitest';
import { seedVault } from '../../test/seed.ts';
import type { VaultSpec } from '../../test/seed.ts';
import { world } from '../../test/world.ts';
import type { DocText } from '../pipeline/types.ts';
import { createPage } from '../vault/ops/pages.ts';
import { embedder } from './embed.ts';
import { sharedWords } from './embed.testing.ts';
import { newCompany } from './institutions.ts';
import { suggestLocal } from './local.ts';
import { slotFor } from './records.ts';

const HOUSEHOLD: VaultSpec = {
  name: 'Rivers family',
  pages: [
    {
      type: 'insurance.home',
      title: 'Mill Lane',
      fields: { insurer: 'Aviva', policyNumber: 'HM-4471902' },
    },
    { type: 'insurance.travel', title: 'Travel', fields: { insurer: 'Aviva' } },
  ],
};

const RENEWAL: DocText = {
  truncated: false,
  pages: [
    {
      n: 1,
      from: 'ocr',
      text: 'Aviva\nRenewal notice\nHome insurance policy HM 4471 902\nRenewal date: 1 May 2028',
    },
  ],
};

beforeEach(() => {
  embedder.value = sharedWords();
});
afterEach(() => {
  embedder.value = null;
});

async function household() {
  const w = world();
  const sam = w.person('sam');
  return w.open(sam, await seedVault(w.google, sam, HOUSEHOLD));
}

it('points a renewal at the policy that exists, and at its slot', async () => {
  const v = await household();
  const policy = [...v.model.pages.value.values()].find(({ title }) => title === 'Mill Lane');
  const found = await suggestLocal(v, RENEWAL, 'scan.pdf');
  expect(found).toMatchObject({
    docType: 'insurance.renewal',
    pageType: 'insurance.home',
    pageId: policy?.id,
    reminders: [{ ruleId: 'renewal', due: '2028-05-01' }],
  });
  expect(slotFor(found.pageType ?? '', found.docType ?? '')).toBe('policy');
});

it('proposes a company for an institution once', async () => {
  const v = await household();
  const first = await suggestLocal(v, RENEWAL, 'scan.pdf');
  expect(first.institution).toBe('Aviva');

  const company = newCompany(first.institution ?? '');
  if (!company) throw new Error('the directory has no such name');
  const companyId = await createPage(v, company);
  const second = await suggestLocal(v, RENEWAL, 'scan.pdf');
  expect(second.institution).toBeNull();
  expect(second.connections).toEqual([companyId]);
});

const bill = (text: string): DocText => ({
  truncated: false,
  pages: [{ n: 1, from: 'text', text }],
});
const POWER = `Your electricity bill
Bill date 12 May 2027
Account number 99 1234 5678
Amount due 48.20`;

it('reads from a bill what service it is for, and the number of the account', async () => {
  const v = await household();
  const found = await suggestLocal(v, bill(`Octopus Energy\n${POWER}`), 'scan.pdf');
  // No home is named, and the company is.
  expect(found).toMatchObject({
    docType: 'property.utility-bill',
    pageType: 'contacts.company',
    institution: 'Octopus Energy',
  });
  expect(found.fields).toEqual([
    expect.objectContaining({ key: 'serviceType', value: 'Electricity', quote: 'electricity' }),
    expect.objectContaining({ key: 'accountNumber', value: '99 1234 5678', sensitive: true }),
  ]);
  const other = await suggestLocal(v, RENEWAL, 'scan.pdf');
  expect(other.fields.map(({ key }) => key)).not.toContain('serviceType');
});

it('reads the account also when a bill is taken for one of a home', async () => {
  const v = await household();
  const address = { lines: ['4 Mill Lane'], city: '', region: '', postcode: '', country: '' };
  const type = 'property.real-estate';
  const home = await createPage(v, { type, title: 'Home', fields: { address } });
  const found = await suggestLocal(v, bill(`4 Mill Lane\n${POWER}`), 'scan.pdf');
  expect(found).toMatchObject({ pageType: type, pageId: home });
  expect(found.fields.map(({ key }) => key)).toEqual(['serviceType', 'accountNumber']);
});
