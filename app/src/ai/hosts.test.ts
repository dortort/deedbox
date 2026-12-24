import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { aiHosts } from './hosts.ts';
import anthropic from './providers/anthropic.ts';
import openai from './providers/openai.ts';

it('lists the host of every cloud provider and no other', () => {
  const cloud = [...anthropic, ...openai].map(({ id }) => id);
  expect(Object.keys(aiHosts).toSorted()).toEqual([...cloud, 'webgpu'].toSorted());
  for (const host of Object.values(aiHosts).flat()) expect(host).toMatch(/^https:\/\/[*a-z.]+$/);
});

it('is explained on the privacy page', () => {
  const text = readFileSync(new URL('../../../site/privacy/ai.md', import.meta.url), 'utf8');
  for (const host of Object.values(aiHosts).flat()) expect(text).toContain(`\`${host}\``);
});
