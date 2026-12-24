import { expect, test } from '../../support/fixtures.ts';

test('a module without a screen runs as the build makes it, also after a vault was seeded', async ({
  app,
  inPage,
  me,
  seed,
}) => {
  await seed(me, { name: 'Rivers household' });
  await app.open();
  const pdf =
    await inPage<typeof import('@deedbox/app/src/preview/pdf.ts')>('app/src/preview/pdf.ts');
  // As development code it would look for the worker of pdf.js where only a development server has it.
  const problem = await pdf.evaluate(({ loadPdf }) =>
    loadPdf(new Blob(['no PDF'])).then(
      () => 'none',
      (error: { problem: string }) => error.problem,
    ),
  );
  expect(problem).toBe('broken');
});
