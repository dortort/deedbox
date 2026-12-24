import type { App } from '../app.ts';
import type { Probe, ProbeResult } from '../checks/probe.ts';
import { t } from '../checks/strings.ts';
import type { Suggestion } from '../pipeline/types.ts';
import type { FieldValue } from '../vault/formats.ts';
import type { OpenVault } from '../vault/open.ts';
import { isOnDevice, providers } from './active.ts';
import { suggestWithModel } from './extract.ts';
import { samples } from './samples/index.ts';
import type { Sample } from './samples/index.ts';
import { activeProvider, AiError } from './types.ts';
import type { AiProvider } from './types.ts';

/** With fewer fields right than this, filling in by hand is less work than checking. */
const GOOD = 0.8;

type Score = {
  sample: string;
  right: number;
  total: number;
  typeRight: boolean;
  seconds: number;
  error?: string;
};

/** Capitals and spaces differ between documents and careful readers alike. */
const plain = (value: FieldValue | null | undefined) =>
  JSON.stringify(value ?? null)
    .replaceAll(/\s/g, '')
    .toLowerCase();

const guess = ({ candidates }: Sample): Suggestion => ({
  tier: 'local',
  docType: null,
  pageType: null,
  types: candidates.map((id) => ({ id, score: 0.5 })),
  pageId: null,
  pages: [],
  title: null,
  summary: null,
  keywords: [],
  fields: [],
  reminders: [],
  connections: [],
  institution: null,
});

async function score(
  app: App,
  v: OpenVault,
  ai: AiProvider,
  sample: Sample,
  signal: AbortSignal,
): Promise<Score> {
  const expected = Object.entries(sample.fields);
  const text = {
    pages: sample.pages.map((page, i) => ({ n: i + 1, text: page, from: 'text' as const })),
    truncated: false,
  };
  const startedAt = app.clock.now();
  const result = { sample: sample.id, right: 0, total: expected.length, typeRight: false };
  const seconds = () => Math.round((app.clock.now() - startedAt) / 100) / 10;
  try {
    const { fields, pageType } = await suggestWithModel(ai, v, text, guess(sample), signal);
    const read = new Map(fields.map(({ key, value }) => [key, plain(value)]));
    const right = expected.filter(([key, value]) => read.get(key) === plain(value)).length;
    return { ...result, right, typeRight: pageType === sample.type, seconds: seconds() };
  } catch (error) {
    if (!(error instanceof AiError)) throw error;
    return { ...result, seconds: seconds(), error: error.kind };
  }
}

/** The provider that is on, and every model that this device has already. */
async function tiers(): Promise<AiProvider[]> {
  const active = activeProvider.peek();
  const found = active ? [active] : [];
  for (const def of providers) {
    if (!isOnDevice(def) || def.id === active?.id || (await def.state()) !== 'ready') continue;
    found.push(await def.create({ key: '', model: def.defaultModel }));
  }
  return found;
}

const sum = (scores: Score[], of: (score: Score) => number) =>
  scores.reduce((total, one) => total + of(one), 0);

const extraction: Probe = {
  id: 'extraction',
  decision: '0008',
  title: () => t('extractionTitle'),
  about: () => t('extractionAbout'),
  // It costs money with a service that bills, so it never runs with all the others.
  needs: { vault: true, person: true },
  async run({ app, vault, signal }): Promise<ProbeResult> {
    const found = await tiers();
    if (!vault || found.length === 0) return { outcome: 'failed', detail: t('extractionNone') };
    const data: Record<string, Score[]> = {};
    for (const ai of found) {
      const scores: Score[] = [];
      for (const sample of samples) scores.push(await score(app, vault, ai, sample, signal));
      data[ai.id] = scores;
    }
    const isGood = (scores: Score[]) =>
      sum(scores, ({ right }) => right) >= GOOD * sum(scores, ({ total }) => total);
    return {
      outcome: Object.values(data).every(isGood) ? 'confirmed' : 'refused',
      detail: Object.entries(data)
        .map(([id, scores]) =>
          t('extractionTier', {
            id,
            right: sum(scores, ({ right }) => right),
            total: sum(scores, ({ total }) => total),
            types: scores.filter(({ typeRight }) => typeRight).length,
            samples: scores.length,
            seconds: Math.round((sum(scores, ({ seconds }) => seconds) / scores.length) * 10) / 10,
          }),
        )
        .join(' '),
      data,
    };
  },
};

export default [extraction];
