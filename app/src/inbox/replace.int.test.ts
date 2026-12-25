import { expect, it, vi } from 'vitest';
import { seedVault } from '../../test/seed.ts';
import { world } from '../../test/world.ts';
import { wouldLose } from '../core/unsaved.ts';
import { extractionOf, stateOf } from './extraction.ts';
import { replaceScan } from './replace.ts';

it('puts another scan in the place of one, and has it read again', async () => {
  const w = world();
  const sam = w.person('sam');
  const ref = await seedVault(w.google, sam, {
    name: 'Rivers',
    pages: [
      {
        type: 'insurance.vehicle',
        title: 'Volvo V60',
        id: 'volvo',
        fields: { insurer: 'Aviva' },
        files: [{ name: 'policy.pdf', docType: 'insurance.policy' }],
      },
    ],
  });
  const v = await w.open(sam, ref);
  const [file] = v.model.files.value.values();
  if (!file) throw new Error('nothing was seeded');
  const onProgress = vi.fn();
  const scan = new File(['a sharper picture'], 'IMG_1.jpg', { type: 'image/jpeg' });
  const replacing = replaceScan(v, file, scan, onProgress);
  // A page that closes halfway would leave the new scan unread.
  expect(wouldLose.value).toBe(true);
  await replacing;
  expect(wouldLose.value).toBe(false);

  const after = v.model.files.value.get(file.id);
  expect(after).toMatchObject({
    pageId: 'volvo',
    entry: { docType: 'insurance.policy' },
    item: { name: 'policy.jpg', mimeType: 'image/jpeg' },
  });
  expect(await (await v.app.drive.content(file.id)).text()).toBe('a sharper picture');
  expect(v.model.pages.value.get('volvo')?.doc.fields['insurer']?.v).toBe('Aviva');
  expect(stateOf(v, extractionOf(v, file.id))).toBe('waiting');
});
