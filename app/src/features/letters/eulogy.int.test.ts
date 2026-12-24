import { beforeAll, describe, expect, it, vi } from 'vitest';
import { seedVault } from '../../../test/seed.ts';
import { world } from '../../../test/world.ts';
import type { AiProvider } from '../../ai/types.ts';
import type { OpenVault } from '../../vault/open.ts';
import {
  draftEulogy,
  factsFor,
  outlineEulogy,
  serviceFacts,
  subjectNamed,
  subjects,
} from './eulogy.ts';
import type { Brief } from './eulogy.ts';

let v: OpenVault;
beforeAll(async () => {
  const w = world();
  const ann = w.person('ann');
  const pages = [
    {
      type: 'family.person',
      title: 'Lola',
      id: 'lola',
      fields: {
        legalName: 'Dolores Rivers',
        relationship: 'Grandmother',
        birthDate: '1931-05-04',
        birthPlace: 'Vigo',
        jobTitle: 'Teacher',
        phone: '+34 600 000 000',
        nationalId: '12345678Z',
        passportNumber: 'XY123456',
        medications: 'Aspirin',
      },
    },
    { type: 'family.person', title: 'Sam', id: 'sam', fields: { relationship: 'Son' } },
    { type: 'family.person', title: 'Kim', id: 'kim' },
    { type: 'family.pet', title: 'Rex', id: 'rex' },
    {
      type: 'family.marriage',
      title: 'Wedding',
      id: 'wed',
      fields: { spouses: ['Dolores Rivers', 'Joe'], marriageDate: '1955-06-01' },
    },
    {
      type: 'family.marriage',
      title: 'Another',
      id: 'other',
      fields: { spouses: ['Sam', 'Kim'] },
    },
    {
      type: 'resources.eulogy',
      title: 'Eulogy',
      id: 'eulogy',
      fields: { about: 'Lola', servicePlace: 'St Mary' },
    },
  ];
  v = await w.open(ann, await seedVault(w.google, ann, { name: 'Rivers', pages }));
});

const page = (id: string) => {
  const found = v.model.pages.value.get(id);
  if (!found) throw new Error('no page');
  return found;
};

it('finds whom it is about by either name', () => {
  expect(subjects(v).map(({ title }) => title)).toEqual(['Kim', 'Lola', 'Rex', 'Sam']);
  expect(subjectNamed(v, ' lola ')?.id).toBe('lola');
  expect(subjectNamed(v, 'Dolores Rivers')?.id).toBe('lola');
  expect(subjectNamed(v, '')).toBeNull();
  expect(subjectNamed(v, 'Nobody')).toBeNull();
});

it('offers what fits a eulogy, and nothing sensitive', () => {
  const facts = factsFor(v, page('lola'));
  expect(facts.map(({ id, isOwn }) => [id, isOwn])).toEqual([
    ['legalName', true],
    ['birthDate', true],
    ['birthPlace', true],
    ['jobTitle', true],
    ['wed', true],
    ['kim', false],
    ['rex', false],
    ['sam', false],
  ]);
  const text = JSON.stringify(facts);
  for (const secret of ['12345678Z', 'XY123456', '600', 'Aspirin'])
    expect(text).not.toContain(secret);
  expect(facts.find(({ id }) => id === 'wed')?.value).toMatch(/Dolores Rivers.*Joe.*1955/);
  expect(facts.find(({ id }) => id === 'sam')?.value).toBe('Sam (Son)');
  expect(serviceFacts(page('eulogy')).map(({ value }) => value)).toEqual(['St Mary']);
});

const brief = (o: Partial<Brief> = {}): Brief => ({
  name: 'Lola',
  speaker: 'Sam',
  bond: '',
  tone: 'light',
  length: 'short',
  answers: { nature: 'Kind\nand loud', story: '', loved: '', taught: '', missed: '' },
  facts: factsFor(v, page('lola')).filter(({ id }) => ['birthPlace', 'rex'].includes(id)),
  ...o,
});

describe('a draft', () => {
  const provider = (answer: unknown, maxInputChars = 10_000) => {
    const generateStructured = vi.fn<AiProvider['generateStructured']>(async () => answer);
    return { id: 'anthropic', maxInputChars, generateStructured } satisfies AiProvider;
  };
  const draft = (by: AiProvider, o: Partial<Brief> = {}) =>
    draftEulogy(by, brief(o), new AbortController().signal);

  it('is made from the answers and the chosen facts only', async () => {
    const by = provider({ text: ' She sang. ' });
    expect(await draft(by)).toBe('She sang.');
    const [request] = by.generateStructured.mock.calls[0] ?? [];
    const sent = JSON.parse(request?.messages[0]?.content ?? '') as object;
    expect(sent).toEqual({
      about: 'Lola',
      speaker: 'Sam',
      tone: 'light, with gentle humour',
      lengthInWords: 250,
      answers: { whatTheyWereLike: 'Kind\nand loud' },
      facts: ['Place of birth: Vigo'],
      family: ['Pet: Rex'],
    });
  });

  it.each([null, {}, { text: 1 }, { text: ' ' }, { text: 'a', more: 'b' }])(
    'does not take %j for one',
    async (answer) => {
      await expect(draft(provider(answer))).rejects.toMatchObject({ kind: 'bad-output' });
    },
  );

  it('is not asked for with more than the provider can read', async () => {
    const by = provider({ text: 'x' }, 2000);
    await expect(draft(by, { bond: 'x'.repeat(2000) })).rejects.toMatchObject({ kind: 'too-long' });
    expect(by.generateStructured).not.toHaveBeenCalled();
  });

  it('is dropped when it comes after somebody has left', async () => {
    const abort = new AbortController();
    const by = provider({ text: 'x' });
    by.generateStructured.mockImplementation(async () => {
      abort.abort();
      return { text: 'x' };
    });
    await expect(draftEulogy(by, brief(), abort.signal)).rejects.toThrow(/abort/i);
  });
});

it('an outline has a place for everything, with what is known', () => {
  const outline = outlineEulogy(brief({ bond: 'her grandson' }));
  expect(outline).toMatch(/^# Remembering Lola\n\n## Opening\n/);
  expect(outline).toContain('- I am Sam.\n- How I knew Lola: her grandson.');
  expect(outline).toContain('- Place of birth: Vigo\n- Pet: Rex');
  expect(outline).toContain('- Kind\n- and loud');
  expect(outline.match(/^## /gm)).toHaveLength(7);
  const bare = outlineEulogy(brief({ speaker: '', facts: [] }));
  expect(bare).not.toContain('I am');
});
