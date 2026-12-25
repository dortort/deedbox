import { expect, it } from 'vitest';
import { seedVault } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import { createJobs } from '../../jobs/runner.ts';
import { accountsOf, billsFolderOf, filesIn, moveBills } from '../../vault/ops/accounts.ts';
import { editPage } from '../../vault/ops/pages.ts';
import feature from './feature.ts';

it('joins the accounts that two devices have made from bills with one number', async () => {
  const w = world();
  const ann = w.person('ann');
  const pages = [{ type: 'contacts.company', title: 'Kent Energy', id: 'kent' }];
  const inbox = [{ name: 'may.pdf' }, { name: 'june.pdf' }];
  const v = await w.open(ann, await seedVault(w.google, ann, { name: 'Rivers', pages, inbox }));
  const bills = [...v.model.files.value.keys()].toSorted();
  for (const from of bills) {
    const account = { name: 'Power', serviceType: '', notes: '', folderId: null, from };
    await editPage(v, 'kent', (e) => {
      e.account(`of-${from}`, account);
      e.accountNumber(`of-${from}`, '99 1234 5678');
    });
    await moveBills(v, 'kent', `of-${from}`, [from]);
  }
  const accounts = () => {
    const page = v.model.pages.value.get('kent');
    return (page ? accountsOf(page) : []).map((account) => {
      const files = filesIn(v, billsFolderOf(v, 'kent', account)?.id ?? '');
      return files.map(({ id }) => id).toSorted();
    });
  };
  expect(accounts()).toHaveLength(2);

  const jobs = createJobs(v, feature.jobs ?? []);
  await jobs.request('inbox-accounts');
  jobs.stop();
  expect(accounts()).toEqual([bills]);
});
