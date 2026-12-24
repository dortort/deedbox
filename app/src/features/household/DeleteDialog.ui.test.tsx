import { expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { expectAccessible, mount } from '../../../test/ui.tsx';
import type { Households } from '../../shell/households.ts';
import { filesVault } from '../../vault/ops/files.testing.ts';
import DeleteDialog from './DeleteDialog.tsx';

it.each([true, false])(
  'tells of emails that go on, if the calendar is on: %s',
  async (calendar) => {
    const { v } = filesVault({ pages: [], files: [] });
    Object.assign(v.app, { config: { ...v.app.config, calendar } });
    mount(<DeleteDialog vault={v} households={{} as Households} close={() => {}} />);
    await expect.element(page.getByText(/goes to the trash of Google Drive/)).toBeVisible();
    const said = page.getByText(/Google Calendar goes on sending them emails/);
    expect(said.elements()).toHaveLength(calendar ? 1 : 0);
    await expectAccessible();
  },
);
